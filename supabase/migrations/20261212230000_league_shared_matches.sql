-- A booking or referee request belongs to the match itself, whatever its origin.
alter table public.bookings drop constraint bookings_match_challenge_id_fkey;
alter table public.referee_hires drop constraint referee_hires_match_challenge_id_fkey;
alter table public.bookings rename column match_challenge_id to match_id;
alter table public.referee_hires rename column match_challenge_id to match_id;
update public.bookings b set match_id = m.id from public.matches m where m.shared_challenge_id = b.match_id;
update public.referee_hires h set match_id = m.id from public.matches m where m.shared_challenge_id = h.match_id;
alter table public.bookings add constraint bookings_match_id_fkey foreign key (match_id) references public.matches(id);
alter table public.referee_hires add constraint referee_hires_match_id_fkey foreign key (match_id) references public.matches(id);
alter table public.matches add column league_confirmed_location text;

-- Keep old challenge URLs and named RPC arguments working alongside match URLs.
create function public.resolve_shared_match(_key uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.matches m
  where (m.shared_challenge_id is not null or m.league_competition_id is not null)
    and (m.id = _key or m.shared_challenge_id = _key)
  order by (m.id = _key) desc limit 1
$$;

create function public.can_coordinate_shared_match(game public.matches) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_team_member(auth.uid(), game.home_team_id) or exists (
    select 1 from public.league_competitions l where l.id = game.league_competition_id and l.organizer_user_id = auth.uid()
  )
$$;
revoke execute on function public.resolve_shared_match(uuid), public.can_coordinate_shared_match(public.matches)
  from public, anon, authenticated;

create or replace function public.cleanup_expired_pending_bookings() returns integer
language plpgsql security definer set search_path = '' as $$
declare removed integer;
begin
  delete from public.bookings where match_id is null and status = 'pending' and created_at < now() -
    case when sub_field_id is null then interval '5 minutes' else interval '31 minutes' end;
  get diagnostics removed = row_count;
  return removed;
end $$;

drop function public.reserve_shared_match(uuid, uuid, integer);
create function public.reserve_shared_match(_challenge uuid, _field uuid, _duration integer, _starts_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; booking uuid;
begin
  select * into game from public.matches where id = public.resolve_shared_match(_challenge) for update;
  if not found or not public.can_coordinate_shared_match(game) then
    raise exception 'Sua conta não pode reservar para esta partida.' using errcode = '42501';
  end if;
  if game.status <> 'scheduled' or (game.scheduled_at is null or game.scheduled_at <= now()) then raise exception 'Partida indisponível para reserva.'; end if;
  if _starts_at is not null and game.scheduled_at is distinct from _starts_at then
    raise exception 'O horário mudou. Consulte a agenda novamente.';
  end if;
  if exists (select 1 from public.bookings where match_id = game.id and
    (status = 'confirmed' or (status = 'pending' and created_at > now() - interval '31 minutes'))) then
    raise exception 'Já existe uma reserva ativa para esta partida.';
  end if;
  perform 1 from public.sub_fields where id = _field and price_per_hour > 0;
  if not found then raise exception 'Campo indisponível.'; end if;
  booking := public.reserve_sub_field_slot(_field, game.scheduled_at, _duration, game.home_team_id);
  update public.bookings set match_id = game.id, message = 'Reserva de teste sem cobrança' where id = booking;
end $$;

create or replace function public.respond_shared_booking(_challenge uuid, _booking uuid, _confirm boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; booking public.bookings; company uuid;
begin
  select * into game from public.matches where id = public.resolve_shared_match(_challenge) for update;
  select b.* into booking from public.bookings b where b.id = _booking and b.match_id = game.id;
  select v.owner_user_id into company from public.sub_fields f join public.venues v on v.id = f.venue_id where f.id = booking.sub_field_id;
  if auth.uid() is null or booking.id is null or _confirm is null or not (
    company is not distinct from auth.uid() or (not _confirm and public.can_coordinate_shared_match(game))
  ) then raise exception 'Sem permissão para alterar esta reserva.' using errcode = '42501'; end if;
  if game.status <> 'scheduled' or (game.scheduled_at is null or game.scheduled_at <= now()) or booking.status not in ('pending', 'confirmed')
    or (booking.status = 'pending' and booking.created_at <= now() - interval '31 minutes')
    or (_confirm and booking.status <> 'pending') then raise exception 'A reserva já foi atualizada ou expirou.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(booking.sub_field_id::text, 0));
  if _confirm and (booking.created_at <= clock_timestamp() - interval '31 minutes' or game.scheduled_at <= clock_timestamp()) then
    raise exception 'A reserva expirou.';
  end if;
  update public.bookings set status = case when _confirm then 'confirmed' else 'cancelled' end where id = booking.id;
  if game.league_competition_id is not null then
    update public.matches set league_confirmed_location = (
      select v.name || ' · ' || f.name from public.sub_fields f join public.venues v on v.id = f.venue_id
      where _confirm and f.id = booking.sub_field_id
    ) where id = game.id;
  end if;
  if not _confirm then
    update public.referee_hires set status = 'cancelled' where match_id = game.id and status in ('pending', 'confirmed');
  end if;
end $$;

create or replace function public.request_shared_referee(_challenge uuid, _referee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; official public.referees; local_start timestamp; home_name text;
begin
  select * into game from public.matches where id = public.resolve_shared_match(_challenge) for update;
  if not found or not public.can_coordinate_shared_match(game) then
    raise exception 'Sua conta não pode solicitar arbitragem para esta partida.' using errcode = '42501';
  end if;
  if game.status <> 'scheduled' or (game.scheduled_at is null or game.scheduled_at <= now())
    or not exists (select 1 from public.bookings where match_id = game.id and status = 'confirmed' and sub_field_id is not null)
    then raise exception 'Confirme o campo antes de solicitar arbitragem.'; end if;
  if exists (select 1 from public.referee_hires where match_id = game.id and status in ('pending', 'confirmed'))
    then raise exception 'Já existe uma solicitação ativa.'; end if;
  local_start := game.scheduled_at at time zone 'America/Sao_Paulo';
  select * into official from public.referees r where r.referee_id = _referee and r.active
    and (coalesce(cardinality(r.available_days), 0) = 0 or to_char(local_start,'YYYY-MM-DD') = any(r.available_days)
      or (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from local_start)::int + 1] = any(r.available_days))
    and (coalesce(cardinality(r.available_times), 0) = 0 or to_char(local_start,'HH24:MI') = any(r.available_times));
  if not found then raise exception 'O árbitro não está disponível para este horário.'; end if;
  select name into home_name from public.teams where id = game.home_team_id;
  insert into public.referee_hires(match_id, referee_id, referee_name, requester_user_id, requester_profile_type,
    requester_name, hire_date, hire_time, price)
    values (game.id, official.referee_id::text, official.display_name, auth.uid(), 'team', home_name,
      local_start::date, to_char(local_start,'HH24:MI'), official.price_per_game);
end $$;

create or replace function public.respond_shared_referee(_challenge uuid, _hire uuid, _accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; request public.referee_hires; duration integer;
begin
  select * into game from public.matches where id = public.resolve_shared_match(_challenge) for update;
  select * into request from public.referee_hires where id = _hire and match_id = game.id;
  if auth.uid() is null or request.referee_id is distinct from auth.uid()::text or _accept is null then
    raise exception 'Somente o árbitro convidado pode responder.' using errcode = '42501';
  end if;
  if request.status <> 'pending' or game.status <> 'scheduled' or (game.scheduled_at is null or game.scheduled_at <= now()) then
    raise exception 'Solicitação indisponível para resposta.';
  end if;
  if _accept then
    perform pg_advisory_xact_lock(hashtextextended('referee:' || request.referee_id, 0));
    select duration_minutes into duration from public.bookings
      where match_id = game.id and status = 'confirmed' and sub_field_id is not null;
    if duration is null or exists (
      select 1 from public.referee_hires h join public.matches m on m.id = h.match_id
      join public.bookings b on b.match_id = m.id and b.status = 'confirmed'
      where h.referee_id = request.referee_id and h.status = 'confirmed'
        and m.scheduled_at < game.scheduled_at + make_interval(mins => duration)
        and m.scheduled_at + make_interval(mins => b.duration_minutes) > game.scheduled_at
    ) then raise exception 'O campo ou o árbitro não está disponível para este horário.'; end if;
  end if;
  update public.referee_hires set status = case when _accept then 'confirmed' else 'cancelled' end where id = _hire;
end $$;

drop function public.shared_match_details(uuid);
create function public.shared_match_details(_challenge uuid)
returns table(home_name text, away_name text, city text, scheduled_at timestamptz, proposed_location text,
  booking_id uuid, booking_status text, field_name text, venue_name text, address text, duration_minutes integer,
  hire_id uuid, hire_status text, referee_name text, referee_price numeric,
  can_coordinate boolean, can_manage_booking boolean, can_reply_as_referee boolean,
  league_id uuid, league_name text, league_round integer)
language sql stable security definer set search_path = '' as $$
  select home.name, away.name, coalesce(v.city, home.city), m.scheduled_at, m.location,
    b.id, case when b.status = 'pending' and (b.created_at <= now() - interval '31 minutes' or m.scheduled_at <= now()) then 'expired' else b.status end,
    f.name, v.name, v.address, b.duration_minutes, h.id, h.status, h.referee_name, h.price,
    m.status = 'scheduled' and coalesce(m.scheduled_at > now(), false) and public.can_coordinate_shared_match(m),
    m.status = 'scheduled' and coalesce(m.scheduled_at > now(), false) and coalesce(v.owner_user_id = auth.uid(), false),
    m.status = 'scheduled' and coalesce(m.scheduled_at > now(), false) and coalesce(h.referee_id = auth.uid()::text, false),
    l.id, l.name, m.league_round
  from public.matches m join public.teams home on home.id = m.home_team_id join public.teams away on away.id = m.away_team_id
  left join public.league_competitions l on l.id = m.league_competition_id
  left join lateral (select * from public.bookings where match_id = m.id order by created_at desc, id desc limit 1) b on true
  left join public.sub_fields f on f.id = b.sub_field_id
  left join public.venues v on v.id = f.venue_id
  left join lateral (select * from public.referee_hires where match_id = m.id order by created_at desc, id desc limit 1) h on true
  where m.id = public.resolve_shared_match(_challenge) and auth.uid() is not null and (
    public.can_coordinate_shared_match(m) or public.is_team_member(auth.uid(), m.away_team_id)
    or v.owner_user_id = auth.uid() or h.referee_id = auth.uid()::text
  )
$$;

revoke execute on function public.reserve_shared_match(uuid, uuid, integer, timestamptz), public.shared_match_details(uuid) from public, anon;
grant execute on function public.reserve_shared_match(uuid, uuid, integer, timestamptz), public.shared_match_details(uuid) to authenticated;

create or replace function public.schedule_league_match(_league uuid, _match uuid, _kickoff timestamp, _location text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  league public.league_competitions;
  game public.matches;
  kickoff timestamptz := _kickoff at time zone 'America/Sao_Paulo';
  planned_location text := nullif(trim(_location), '');
begin
  league := public.lock_league_for_organizer(_league);
  if _kickoff is null or _kickoff::date < league.starts_on then
    raise exception 'Informe um horário a partir da data de início da liga.';
  end if;
  if planned_location is not null and char_length(planned_location) not between 2 and 160 then
    raise exception 'Informe um local previsto entre 2 e 160 caracteres.';
  end if;
  select * into game from public.matches where id = _match and league_competition_id = _league and status = 'scheduled' for update;
  if not found then raise exception 'Partida indisponível para agendamento.'; end if;
  if (kickoff is distinct from game.scheduled_at or planned_location is distinct from game.location) and exists (
    select 1 from public.bookings where match_id = game.id
      and (status = 'confirmed' or (status = 'pending' and created_at > now() - interval '31 minutes' and game.scheduled_at > now()))
  ) then raise exception 'Cancele a reserva na página da partida antes de mudar o horário ou o local.'; end if;
  if exists (select 1 from public.matches m where m.league_competition_id = _league and m.id <> _match
    and m.scheduled_at = kickoff and (m.home_team_id in (game.home_team_id, game.away_team_id)
      or m.away_team_id in (game.home_team_id, game.away_team_id))) then
    raise exception 'Um dos times já tem jogo neste horário.';
  end if;
  update public.matches set scheduled_at = kickoff, location = planned_location where id = game.id;
end $$;
