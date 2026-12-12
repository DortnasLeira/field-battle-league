create table public.league_report_events (
  match_id uuid not null references public.league_match_reports(match_id) on delete cascade,
  ordinal integer not null,
  team_id uuid not null,
  player_profile_id uuid not null,
  player_name text not null,
  kind text not null check (kind in ('goal','own_goal','yellow','red')),
  minute integer not null check (minute between 1 and 999),
  primary key (match_id, ordinal)
);
create index league_report_events_player on public.league_report_events(player_profile_id);
alter table public.league_report_events enable row level security;
revoke all on public.league_report_events from public, anon, authenticated;

drop function public.submit_league_report(uuid, integer, integer, text);
drop function public.league_report_details(uuid);

create function public.submit_league_report(_match uuid, _home integer, _away integer, _notes text, _events jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  game public.matches;
  organizer uuid;
  official record;
  event_count integer;
  home_goals integer;
  away_goals integer;
begin
  select * into game from public.matches where id = _match and league_competition_id is not null for update;
  select * into official from public.league_report_assignment(_match);
  if auth.uid() is null or official.referee_id is distinct from auth.uid()::text then
    raise exception 'Somente o árbitro confirmado pode enviar a súmula.' using errcode = '42501';
  end if;
  select organizer_user_id into organizer from public.league_competitions where id = game.league_competition_id;
  if organizer = auth.uid() then
    raise exception 'A súmula precisa ser enviada por um árbitro distinto do organizador.' using errcode = '42501';
  end if;
  if game.status <> 'scheduled' or official.available_at is null or official.available_at > now() then
    raise exception 'A súmula fica disponível após o horário previsto de término da partida.';
  end if;
  if _home is null or _away is null or _home not between 0 and 99 or _away not between 0 and 99
    or char_length(trim(_notes)) > 2000 then
    raise exception 'Informe um placar de 0 a 99 gols por time e observações de até 2.000 caracteres.';
  end if;
  if jsonb_typeof(_events) is distinct from 'array' then raise exception 'Informe a lista de gols e cartões.'; end if;
  if jsonb_array_length(_events) > 400 then raise exception 'Limite de 400 ocorrências por súmula.'; end if;
  insert into public.league_match_reports(match_id, referee_user_id, home_score, away_score, notes)
    values (_match, auth.uid(), _home, _away, nullif(trim(_notes), ''))
  on conflict (match_id) do update set revision = gen_random_uuid(), referee_user_id = excluded.referee_user_id,
    home_score = excluded.home_score, away_score = excluded.away_score, notes = excluded.notes, status = 'pending',
    submitted_at = now(), reviewed_at = null, reviewed_by = null, review_note = null
    where league_match_reports.status = 'returned';
  if not found then raise exception 'A súmula já foi enviada para validação.'; end if;
  delete from public.league_report_events where match_id = _match;
  insert into public.league_report_events(match_id, ordinal, team_id, player_profile_id, player_name, kind, minute)
  select _match, e.ordinal, input.team_id, input.player_id, p.name, input.kind, input.minute
  from jsonb_array_elements(_events) with ordinality as e(value, ordinal)
  cross join lateral jsonb_to_record(e.value) as input(team_id uuid, player_id uuid, kind text, minute integer)
  join public.team_roster r on r.team_id = input.team_id and r.player_profile_id = input.player_id
  join public.user_profiles p on p.id = r.player_profile_id and p.type = 'player'
  where input.team_id in (game.home_team_id, game.away_team_id)
    and input.kind in ('goal','own_goal','yellow','red') and input.minute between 1 and 999;
  get diagnostics event_count = row_count;
  if event_count <> jsonb_array_length(_events) then
    raise exception 'Selecione jogadores dos elencos da partida e informe minutos válidos.';
  end if;
  select count(*) filter (where (kind = 'goal' and team_id = game.home_team_id) or (kind = 'own_goal' and team_id = game.away_team_id)),
    count(*) filter (where (kind = 'goal' and team_id = game.away_team_id) or (kind = 'own_goal' and team_id = game.home_team_id))
    into home_goals, away_goals from public.league_report_events where match_id = _match;
  if home_goals <> _home or away_goals <> _away then
    raise exception 'Os gols registrados precisam corresponder ao placar de cada time.';
  end if;
end $$;

create or replace function public.review_league_report(_match uuid, _revision uuid, _approve boolean, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  game public.matches;
  report public.league_match_reports;
  organizers_account uuid;
  reason text := nullif(trim(_reason), '');
begin
  select * into game from public.matches where id = _match and league_competition_id is not null for update;
  select organizer_user_id into organizers_account from public.league_competitions where id = game.league_competition_id;
  if auth.uid() is null or organizers_account is distinct from auth.uid() then
    raise exception 'Somente o organizador pode validar a súmula.' using errcode = '42501';
  end if;
  if _approve is null or (not _approve and (reason is null or char_length(reason) > 500)) then
    raise exception 'Informe o motivo da devolução em até 500 caracteres.';
  end if;
  select * into report from public.league_match_reports where match_id = _match;
  if report.status is distinct from 'pending' or report.revision is distinct from _revision or game.status <> 'scheduled' then
    raise exception 'A súmula mudou. Recarregue a página antes de validar.';
  end if;
  if report.referee_user_id = auth.uid() then raise exception 'O árbitro não pode validar a própria súmula.' using errcode = '42501'; end if;
  if _approve and report.home_score + report.away_score <> (
    select count(*) from public.league_report_events where match_id = _match and kind in ('goal','own_goal')
  ) then
    raise exception 'Devolva a súmula ao árbitro para que ele complete os gols do placar.';
  end if;
  update public.league_match_reports
    set status = case when _approve then 'validated' else 'returned' end,
      reviewed_at = now(), reviewed_by = auth.uid(), review_note = case when not _approve then reason end
    where match_id = _match;
  if _approve then
    update public.matches set home_score = report.home_score, away_score = report.away_score, status = 'completed',
      played_at = game.scheduled_at, reported_by = report.referee_user_id where id = _match;
  end if;
end $$;

create function public.league_report_details(_match uuid)
returns table(league_id uuid, league_name text, league_round integer, home_name text, away_name text,
  scheduled_at timestamptz, location text, referee_name text, available_at timestamptz,
  report_status text, revision uuid, home_score integer, away_score integer, notes text, review_note text,
  can_submit boolean, can_review boolean, home_id uuid, away_id uuid,
  events jsonb, roster jsonb)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, m.league_round, home.name, away.name, m.scheduled_at,
    coalesce(m.league_confirmed_location, m.location), a.referee_name, a.available_at,
    coalesce(r.status, case when m.status = 'completed' then 'legacy' else 'waiting' end), r.revision,
    case when m.status = 'completed' then m.home_score when access.can_edit then r.home_score end,
    case when m.status = 'completed' then m.away_score when access.can_edit then r.away_score end,
    case when access.can_edit then r.notes end, case when access.can_edit then r.review_note end,
    m.status = 'scheduled' and coalesce(a.referee_id = auth.uid()::text and a.available_at <= now(), false)
      and l.organizer_user_id <> auth.uid() and (r.status is null or r.status = 'returned'),
    m.status = 'scheduled' and l.organizer_user_id = auth.uid() and coalesce(r.status = 'pending' and r.referee_user_id <> auth.uid(), false),
    m.home_team_id, m.away_team_id,
    case when access.can_edit or r.status = 'validated' then coalesce((
      select jsonb_agg(jsonb_build_object('team_id', e.team_id, 'player_id', e.player_profile_id,
        'player_name', e.player_name, 'kind', e.kind, 'minute', e.minute) order by e.minute, e.ordinal)
      from public.league_report_events e where e.match_id = m.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    case when a.referee_id = auth.uid()::text then coalesce((
      select jsonb_agg(jsonb_build_object('team_id', rr.team_id, 'player_id', rr.player_profile_id,
        'player_name', p.name) order by p.name, p.id)
      from public.team_roster rr join public.user_profiles p on p.id = rr.player_profile_id and p.type = 'player'
      where rr.team_id in (m.home_team_id, m.away_team_id)
    ), '[]'::jsonb) else '[]'::jsonb end
  from public.matches m join public.league_competitions l on l.id = m.league_competition_id
  join public.teams home on home.id = m.home_team_id join public.teams away on away.id = m.away_team_id
  left join lateral public.league_report_assignment(m.id) a on true
  left join public.league_match_reports r on r.match_id = m.id
  cross join lateral (select l.organizer_user_id = auth.uid() or a.referee_id = auth.uid()::text as can_edit) access
  where m.id = _match and auth.uid() is not null and (access.can_edit
    or public.is_team_member(auth.uid(), m.home_team_id) or public.is_team_member(auth.uid(), m.away_team_id)
    or exists (select 1 from public.bookings b join public.sub_fields f on f.id = b.sub_field_id
      join public.venues v on v.id = f.venue_id
      where b.match_id = m.id and b.status = 'confirmed' and v.owner_user_id = auth.uid()))
$$;

-- Aggregate validated events directly so retries never duplicate player statistics.
create function public.league_player_stats(_profile uuid default null, _league uuid default null)
returns table(player_id uuid, name text, goals integer, own_goals integer, yellows integer, reds integer)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, count(*) filter (where e.kind = 'goal')::integer,
    count(*) filter (where e.kind = 'own_goal')::integer,
    count(*) filter (where e.kind = 'yellow')::integer,
    count(*) filter (where e.kind = 'red')::integer
  from public.league_report_events e
  join public.league_match_reports r on r.match_id = e.match_id and r.status = 'validated'
  join public.matches m on m.id = e.match_id and m.status = 'completed'
  join public.user_profiles p on p.id = e.player_profile_id and p.type = 'player'
  where auth.uid() is not null and (_profile is null or p.id = _profile)
    and (_league is null or m.league_competition_id = _league)
  group by p.id, p.name
  order by count(*) filter (where e.kind = 'goal') desc, p.name, p.id
  limit 100
$$;

revoke execute on function public.submit_league_report(uuid, integer, integer, text, jsonb),
  public.league_report_details(uuid), public.league_player_stats(uuid, uuid) from public, anon;
grant execute on function public.submit_league_report(uuid, integer, integer, text, jsonb),
  public.league_report_details(uuid), public.league_player_stats(uuid, uuid) to authenticated;
