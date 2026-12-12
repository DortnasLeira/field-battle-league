create table public.league_competitions (
  id uuid primary key default gen_random_uuid(),
  organizer_user_id uuid not null,
  name text not null check (char_length(name) between 2 and 100),
  region text not null check (char_length(region) between 2 and 100),
  season text not null check (char_length(season) between 1 and 24),
  starts_on date not null,
  fixtures_generated_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.league_competitions enable row level security;
grant select on public.league_competitions to authenticated;
create policy leagues_read on public.league_competitions for select to authenticated using (true);

create table public.league_entries (
  league_id uuid not null references public.league_competitions(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_by uuid not null,
  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (league_id, team_id)
);
alter table public.league_entries enable row level security;
grant select on public.league_entries to authenticated;
create policy league_entries_read on public.league_entries for select to authenticated using (
  status = 'approved' or public.is_team_member((select auth.uid()), team_id) or exists (
    select 1 from public.league_competitions l where l.id = league_entries.league_id and l.organizer_user_id = (select auth.uid())
  )
);

-- Use the same match records as team history and the general ranking.
alter table public.matches
  add column league_competition_id uuid,
  add column league_round integer,
  add constraint league_match_shape check (
    (league_competition_id is null and league_round is null) or
    (league_competition_id is not null and league_round is not null and league_round > 0
      and home_team_id is not null and away_team_id is not null and home_team_id <> away_team_id
      and shared_challenge_id is null)
  ),
  add constraint league_match_home_entry foreign key (league_competition_id, home_team_id) references public.league_entries(league_id, team_id),
  add constraint league_match_away_entry foreign key (league_competition_id, away_team_id) references public.league_entries(league_id, team_id);
create unique index league_match_pair on public.matches
  (league_competition_id, least(home_team_id, away_team_id), greatest(home_team_id, away_team_id))
  where league_competition_id is not null;
create index league_matches_round on public.matches(league_competition_id, league_round) where league_competition_id is not null;

alter policy block_business_matches_select on public.matches
  using (league_competition_id is not null or public.is_sportist_session());
create policy league_match_insert on public.matches as restrictive for insert to authenticated with check (league_competition_id is null);
create policy league_match_update on public.matches as restrictive for update to authenticated using (league_competition_id is null) with check (league_competition_id is null);
create policy league_match_delete on public.matches as restrictive for delete to authenticated using (league_competition_id is null);

create function public.create_league(_name text, _region text, _season text, _starts_on date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  if auth.uid() is null or not (
    exists (select 1 from public.team_members where user_id = auth.uid())
    or exists (select 1 from public.user_profiles where user_id = auth.uid() and type = 'field')
  ) then raise exception 'Somente a gestão de um time ou um perfil de campo pode organizar uma liga.' using errcode = '42501'; end if;
  if coalesce(char_length(trim(_name)), 0) not between 2 and 100
    or coalesce(char_length(trim(_region)), 0) not between 2 and 100
    or coalesce(char_length(trim(_season)), 0) not between 1 and 24 or _starts_on is null then
    raise exception 'Preencha nome, região, temporada e data de início.';
  end if;
  insert into public.league_competitions(name, region, season, starts_on, organizer_user_id)
    values (trim(_name), trim(_region), trim(_season), _starts_on, auth.uid()) returning id into result;
  return result;
end $$;

-- Every write locks the same league row so approvals and table generation cannot race.
create function public.lock_league_for_organizer(_id uuid) returns public.league_competitions
language plpgsql security definer set search_path = '' as $$
declare league public.league_competitions;
begin
  select * into league from public.league_competitions where id = _id and organizer_user_id = auth.uid() for update;
  if not found then raise exception 'Somente o organizador pode alterar esta liga.' using errcode = '42501'; end if;
  return league;
end $$;
revoke execute on function public.lock_league_for_organizer(uuid) from public, anon, authenticated;

create function public.enter_league(_league uuid, _team uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare league public.league_competitions;
begin
  if not public.is_team_member(auth.uid(), _team) then
    raise exception 'Somente a gestão pode inscrever este time.' using errcode = '42501';
  end if;
  select * into league from public.league_competitions where id = _league for update;
  if not found or league.fixtures_generated_at is not null then raise exception 'Inscrições encerradas.'; end if;
  insert into public.league_entries(league_id, team_id, submitted_by) values (_league, _team, auth.uid())
    on conflict (league_id, team_id) do nothing;
  if not found then raise exception 'Este time já enviou uma inscrição.' using errcode = '23505'; end if;
end $$;

create function public.decide_league_entry(_league uuid, _team uuid, _approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare league public.league_competitions;
begin
  league := public.lock_league_for_organizer(_league);
  if league.fixtures_generated_at is not null or _approve is null then raise exception 'Inscrição indisponível para avaliação.'; end if;
  if _approve and (select count(*) from public.league_entries where league_id = _league and status = 'approved') >= 32 then
    raise exception 'O limite da liga é de 32 times.';
  end if;
  update public.league_entries set status = case when _approve then 'approved' else 'rejected' end, decided_at = now()
    where league_id = _league and team_id = _team and status = 'pending';
  if not found then raise exception 'A inscrição já foi avaliada.'; end if;
end $$;

create function public.generate_league_fixtures(_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  league public.league_competitions;
  rotation uuid[];
  size integer;
  round_no integer;
  slot integer;
  team_a uuid;
  team_b uuid;
begin
  league := public.lock_league_for_organizer(_league);
  if league.fixtures_generated_at is not null then raise exception 'A tabela já foi gerada.'; end if;
  if exists (select 1 from public.league_entries where league_id = _league and status = 'pending') then
    raise exception 'Avalie todas as inscrições pendentes antes de gerar a tabela.';
  end if;
  select array_agg(team_id order by team_id) into rotation from public.league_entries where league_id = _league and status = 'approved';
  if coalesce(cardinality(rotation), 0) < 2 then raise exception 'Aprove ao menos dois times.'; end if;
  if cardinality(rotation) % 2 = 1 then rotation := array_append(rotation, null); end if;
  size := cardinality(rotation);
  for round_no in 1..size - 1 loop
    for slot in 1..size / 2 loop
      team_a := rotation[slot];
      team_b := rotation[size + 1 - slot];
      if team_a is not null and team_b is not null then
        insert into public.matches(league_competition_id, league_round, home_team_id, away_team_id)
          values (_league, round_no,
            case when (round_no + slot) % 2 = 0 then team_a else team_b end,
            case when (round_no + slot) % 2 = 0 then team_b else team_a end);
      end if;
    end loop;
    -- Fix the first team, rotate the other positions and use a null slot for a bye.
    rotation := array[rotation[1], rotation[size]] || rotation[2:size - 1];
  end loop;
  update public.league_competitions set fixtures_generated_at = now() where id = _league;
end $$;

create function public.schedule_league_match(_league uuid, _match uuid, _kickoff timestamp, _location text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  league public.league_competitions;
  game public.matches;
  kickoff timestamptz := _kickoff at time zone 'America/Sao_Paulo';
begin
  league := public.lock_league_for_organizer(_league);
  if _kickoff is null or _kickoff::date < league.starts_on or coalesce(char_length(trim(_location)), 0) not between 2 and 160 then
    raise exception 'Informe local e horário a partir da data de início da liga.';
  end if;
  select * into game from public.matches where id = _match and league_competition_id = _league and status = 'scheduled';
  if not found then raise exception 'Partida indisponível para agendamento.'; end if;
  if exists (select 1 from public.matches m where m.league_competition_id = _league and m.id <> _match
    and m.scheduled_at = kickoff and (m.home_team_id in (game.home_team_id, game.away_team_id)
      or m.away_team_id in (game.home_team_id, game.away_team_id))) then
    raise exception 'Um dos times já tem jogo neste horário.';
  end if;
  update public.matches set scheduled_at = kickoff, location = trim(_location) where id = game.id;
end $$;

create function public.record_league_result(_league uuid, _match uuid, _home integer, _away integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_league_for_organizer(_league);
  if _home is null or _away is null or _home not between 0 and 99 or _away not between 0 and 99 then
    raise exception 'Informe um placar válido entre 0 e 99 gols por time.';
  end if;
  update public.matches set home_score = _home, away_score = _away, status = 'completed',
    played_at = coalesce(played_at, scheduled_at), reported_by = auth.uid()
    where id = _match and league_competition_id = _league and scheduled_at <= now() and status in ('scheduled', 'completed');
  if not found then raise exception 'Agende a partida e aguarde seu horário para registrar o resultado.'; end if;
end $$;

revoke execute on function public.create_league(text, text, text, date), public.enter_league(uuid, uuid),
  public.decide_league_entry(uuid, uuid, boolean), public.generate_league_fixtures(uuid),
  public.schedule_league_match(uuid, uuid, timestamp, text), public.record_league_result(uuid, uuid, integer, integer)
  from public, anon;
grant execute on function public.create_league(text, text, text, date), public.enter_league(uuid, uuid),
  public.decide_league_entry(uuid, uuid, boolean), public.generate_league_fixtures(uuid),
  public.schedule_league_match(uuid, uuid, timestamp, text), public.record_league_result(uuid, uuid, integer, integer)
  to authenticated;
