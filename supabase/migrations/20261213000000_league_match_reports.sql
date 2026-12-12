create table public.league_match_reports (
  match_id uuid primary key references public.matches(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  referee_user_id uuid not null,
  home_score integer not null check (home_score between 0 and 99),
  away_score integer not null check (away_score between 0 and 99),
  notes text check (char_length(notes) <= 2000),
  status text not null default 'pending' check (status in ('pending','returned','validated')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  review_note text check (char_length(review_note) <= 500)
);
alter table public.league_match_reports enable row level security;
revoke all on public.league_match_reports from public, anon, authenticated;

-- Existing completed matches keep their official results. New results require a validated report.
drop function public.record_league_result(uuid, uuid, integer, integer);

create function public.league_report_assignment(_match uuid)
returns table(referee_id text, referee_name text, available_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select h.referee_id, h.referee_name, m.scheduled_at + make_interval(mins => b.duration_minutes)
  from public.matches m
  join public.referee_hires h on h.match_id = m.id and h.status = 'confirmed'
  join public.bookings b on b.match_id = m.id and b.status = 'confirmed' and b.scheduled_at = m.scheduled_at
  where m.id = _match and m.league_competition_id is not null
  order by h.created_at desc, h.id desc, b.created_at desc, b.id desc limit 1
$$;
revoke execute on function public.league_report_assignment(uuid) from public, anon, authenticated;

create function public.submit_league_report(_match uuid, _home integer, _away integer, _notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  game public.matches;
  organizer uuid;
  official record;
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
  insert into public.league_match_reports(match_id, referee_user_id, home_score, away_score, notes)
    values (_match, auth.uid(), _home, _away, nullif(trim(_notes), ''))
  on conflict (match_id) do update set revision = gen_random_uuid(), referee_user_id = excluded.referee_user_id,
    home_score = excluded.home_score, away_score = excluded.away_score, notes = excluded.notes, status = 'pending',
    submitted_at = now(), reviewed_at = null, reviewed_by = null, review_note = null
    where league_match_reports.status = 'returned';
  if not found then raise exception 'A súmula já foi enviada para validação.'; end if;
end $$;

create function public.review_league_report(_match uuid, _revision uuid, _approve boolean, _reason text) returns void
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
  can_submit boolean, can_review boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, m.league_round, home.name, away.name, m.scheduled_at,
    coalesce(m.league_confirmed_location, m.location), a.referee_name, a.available_at,
    coalesce(r.status, case when m.status = 'completed' then 'legacy' else 'waiting' end), r.revision,
    case when m.status = 'completed' then m.home_score when access.can_edit then r.home_score end,
    case when m.status = 'completed' then m.away_score when access.can_edit then r.away_score end,
    case when access.can_edit then r.notes end, case when access.can_edit then r.review_note end,
    m.status = 'scheduled' and coalesce(a.referee_id = auth.uid()::text and a.available_at <= now(), false)
      and l.organizer_user_id <> auth.uid() and (r.status is null or r.status = 'returned'),
    m.status = 'scheduled' and l.organizer_user_id = auth.uid() and coalesce(r.status = 'pending' and r.referee_user_id <> auth.uid(), false)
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

revoke execute on function public.submit_league_report(uuid, integer, integer, text),
  public.review_league_report(uuid, uuid, boolean, text), public.league_report_details(uuid) from public, anon;
grant execute on function public.submit_league_report(uuid, integer, integer, text),
  public.review_league_report(uuid, uuid, boolean, text), public.league_report_details(uuid) to authenticated;
