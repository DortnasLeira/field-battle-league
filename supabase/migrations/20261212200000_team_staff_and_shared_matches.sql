-- Vice is a distinct staff title with the existing administrator's operational access.
alter table public.team_members add column is_vice boolean not null default false
  check (not is_vice or role = 'admin');
create unique index team_members_one_vice on public.team_members(team_id) where is_vice;

-- Earlier grants were revoked even though authenticated policies use these helpers.
-- Restore execution for policy evaluation while limiting lookups to the caller's account.
create or replace function public.is_team_member(_user_id uuid, _team_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select _user_id is not distinct from auth.uid() and exists (
    select 1 from public.team_members where user_id = _user_id and team_id = _team_id
  )
$$;
create or replace function public.is_team_owner(_user_id uuid, _team_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select _user_id is not distinct from auth.uid() and exists (
    select 1 from public.team_members where user_id = _user_id and team_id = _team_id and role = 'owner'
  )
$$;
revoke execute on function public.is_team_member(uuid, uuid), public.is_team_owner(uuid, uuid) from public, anon;
grant execute on function public.is_team_member(uuid, uuid), public.is_team_owner(uuid, uuid) to authenticated;

create or replace function public.enforce_admin_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.role = 'admin' and not new.is_vice and (
    select count(*) from public.team_members
    where team_id = new.team_id and role = 'admin' and not is_vice and id <> new.id
  ) >= 5 then raise exception 'O time já possui cinco ADMs.'; end if;
  return new;
end $$;

-- Staff changes go through owner-checked operations that lock the same team row.
drop policy "Dono gerencia membros - insert" on public.team_members;
drop policy "Dono gerencia membros - update" on public.team_members;
drop policy "Dono gerencia membros - delete" on public.team_members;

create function public.team_staff(_team uuid)
returns table(user_id uuid, name text, role text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(p.name, 'Conta sem perfil'),
    case when m.is_vice then 'vice' else m.role::text end
  from public.team_members m
  left join lateral (select u.name from public.user_profiles u where u.user_id = m.user_id order by u.id limit 1) p on true
  where m.team_id = _team and public.is_team_member(auth.uid(), _team)
  order by (m.role = 'owner') desc, m.is_vice desc, p.name
$$;

create function public.search_team_staff(_team uuid, _name text)
returns table(user_id uuid, name text, city text)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.name, p.city from (
    select distinct on (u.user_id) u.user_id, u.name, u.city
    from public.user_profiles u
    where public.is_team_owner(auth.uid(), _team) and u.user_id <> auth.uid()
      and length(trim(_name)) between 2 and 80
      and strpos(lower(u.name), lower(trim(_name))) > 0
    order by u.user_id, u.name
  ) p order by p.name, p.user_id limit 10
$$;

create function public.set_team_staff(_team uuid, _user uuid, _role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.teams where id = _team for update;
  if not public.is_team_owner(auth.uid(), _team) or _user is null or _user = auth.uid() then
    raise exception 'Somente o dono pode alterar os cargos de outras contas.' using errcode = '42501';
  end if;
  if _role = 'remove' then
    delete from public.team_members where team_id = _team and user_id = _user and role = 'admin';
  elsif _role in ('vice', 'admin') and exists (select 1 from public.user_profiles where user_id = _user) then
    if _role = 'vice' and exists (select 1 from public.team_members where team_id = _team and is_vice and user_id <> _user) then
      raise exception 'Altere o cargo do vice atual antes de nomear outro.';
    end if;
    -- UPDATE first avoids applying the INSERT trigger to a retry on an existing ADM.
    update public.team_members set is_vice = (_role = 'vice') where team_id = _team and user_id = _user;
    if not found then
      insert into public.team_members(team_id, user_id, role, is_vice) values (_team, _user, 'admin', _role = 'vice');
    end if;
  else
    raise exception 'Cargo ou conta indisponível.';
  end if;
end $$;

create function public.transfer_team_ownership(_team uuid, _user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.teams where id = _team for update;
  if not public.is_team_owner(auth.uid(), _team) or _user is null or _user = auth.uid() then
    raise exception 'Somente o dono pode transferir a gestão.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.team_members where team_id = _team and user_id = _user) then
    raise exception 'Adicione a conta à gestão do time antes de transferir.';
  end if;
  delete from public.team_members where team_id = _team and user_id = auth.uid();
  update public.team_members set role = 'owner', is_vice = false where team_id = _team and user_id = _user;
  insert into public.team_members(team_id, user_id, role) values (_team, auth.uid(), 'admin');
end $$;

create function public.update_team_identity(_team uuid, _name text, _city text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.teams where id = _team for update;
  if not exists (select 1 from public.team_members where team_id = _team and user_id = auth.uid() and (role = 'owner' or is_vice)) then
    raise exception 'Somente o dono e o vice podem editar a identidade do time.' using errcode = '42501';
  end if;
  if coalesce(length(trim(_name)), 0) not between 2 and 100 or length(trim(_city)) > 100 then
    raise exception 'Informe um nome e uma cidade válidos.';
  end if;
  update public.teams set name = trim(_name), city = nullif(trim(_city), '') where id = _team;
end $$;

alter table public.matches add column shared_challenge_id uuid unique references public.challenges(id);
alter table public.bookings add column match_challenge_id uuid references public.matches(shared_challenge_id);
alter table public.referee_hires add column match_challenge_id uuid references public.matches(shared_challenge_id);
create index bookings_match_latest on public.bookings(match_challenge_id, created_at desc) where match_challenge_id is not null;
create index hires_match_latest on public.referee_hires(match_challenge_id, created_at desc) where match_challenge_id is not null;
alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings add constraint bookings_status_check
  check (status in ('pending', 'accepted', 'rejected', 'confirmed', 'cancelled')) not valid;

-- Linked records use the same agenda and panels, with mutations limited to the operations below.
create policy shared_match_read on public.matches as restrictive for select to authenticated
  using (shared_challenge_id is null or public.is_team_member(auth.uid(), home_team_id)
    or public.is_team_member(auth.uid(), away_team_id));
create policy shared_match_insert on public.matches as restrictive for insert to authenticated with check (shared_challenge_id is null);
create policy shared_match_update on public.matches as restrictive for update to authenticated using (shared_challenge_id is null) with check (shared_challenge_id is null);
create policy shared_match_delete on public.matches as restrictive for delete to authenticated using (shared_challenge_id is null);
create policy shared_booking_insert on public.bookings as restrictive for insert to authenticated with check (match_challenge_id is null);
create policy shared_booking_update on public.bookings as restrictive for update to authenticated using (match_challenge_id is null) with check (match_challenge_id is null);
create policy shared_booking_delete on public.bookings as restrictive for delete to authenticated using (match_challenge_id is null);
create policy shared_hire_insert on public.referee_hires as restrictive for insert to authenticated with check (match_challenge_id is null);
create policy shared_hire_update on public.referee_hires as restrictive for update to authenticated using (match_challenge_id is null) with check (match_challenge_id is null);
create policy shared_hire_delete on public.referee_hires as restrictive for delete to authenticated using (match_challenge_id is null);
create policy challenge_requires_acceptance on public.challenges as restrictive for insert to authenticated with check (status <> 'accepted');
create policy accepted_challenge_is_locked on public.challenges as restrictive for update to authenticated using (status <> 'accepted') with check (status <> 'accepted');

create or replace function public.respond_team_challenge(_id uuid, _accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare challenge public.challenges;
begin
  if auth.uid() is null or _accept is null then raise exception 'Resposta inválida'; end if;
  update public.challenges c set status = case when _accept then 'accepted' else 'declined' end
    where c.id = _id and c.status = 'pending' and c.created_by_team_id <> c.opponent_team_id
      and public.is_team_member(auth.uid(), c.opponent_team_id)
      and (not _accept or c.scheduled_at > now())
    returning c.* into challenge;
  if not found then raise exception 'Desafio indisponível para resposta.' using errcode = '42501'; end if;
  if _accept then
    insert into public.matches(home_team_id, away_team_id, scheduled_at, location, shared_challenge_id)
      values (challenge.created_by_team_id, challenge.opponent_team_id, challenge.scheduled_at, challenge.location, challenge.id);
  end if;
end $$;

-- Accepted challenges created before this feature get the same entry point.
insert into public.matches(home_team_id, away_team_id, scheduled_at, location, shared_challenge_id)
select created_by_team_id, opponent_team_id, scheduled_at, location, id
from public.challenges where status = 'accepted' and scheduled_at is not null and opponent_team_id <> created_by_team_id;

create or replace function public.cleanup_expired_pending_bookings() returns integer
language plpgsql security definer set search_path = '' as $$
declare removed integer;
begin
  delete from public.bookings where match_challenge_id is null and status = 'pending' and created_at < now() -
    case when sub_field_id is null then interval '5 minutes' else interval '31 minutes' end;
  get diagnostics removed = row_count;
  return removed;
end $$;

create function public.reserve_shared_match(_challenge uuid, _field uuid, _duration integer) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; booking uuid;
begin
  select * into game from public.matches where shared_challenge_id = _challenge for update;
  if not found or not public.is_team_member(auth.uid(), game.home_team_id) then
    raise exception 'Somente a gestão do time mandante pode reservar.' using errcode = '42501';
  end if;
  if game.status <> 'scheduled' or game.scheduled_at <= now() then raise exception 'Partida indisponível para reserva.'; end if;
  if exists (select 1 from public.bookings where match_challenge_id = _challenge and
    (status = 'confirmed' or (status = 'pending' and created_at > now() - interval '31 minutes'))) then
    raise exception 'Já existe uma reserva ativa para esta partida.';
  end if;
  perform 1 from public.sub_fields where id = _field and price_per_hour > 0;
  if not found then raise exception 'Campo indisponível.'; end if;
  booking := public.reserve_sub_field_slot(_field, game.scheduled_at, _duration, game.home_team_id);
  update public.bookings set match_challenge_id = _challenge, message = 'Reserva de teste sem cobrança' where id = booking;
end $$;

create function public.respond_shared_booking(_challenge uuid, _booking uuid, _confirm boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; booking public.bookings; company uuid;
begin
  select * into game from public.matches where shared_challenge_id = _challenge for update;
  select b.* into booking from public.bookings b where b.id = _booking and b.match_challenge_id = _challenge;
  select v.owner_user_id into company from public.sub_fields f join public.venues v on v.id = f.venue_id where f.id = booking.sub_field_id;
  if auth.uid() is null or booking.id is null or _confirm is null or not (
    company is not distinct from auth.uid() or (not _confirm and public.is_team_member(auth.uid(), game.home_team_id))
  ) then raise exception 'Sem permissão para alterar esta reserva.' using errcode = '42501'; end if;
  if game.status <> 'scheduled' or game.scheduled_at <= now() or booking.status not in ('pending', 'confirmed')
    or (booking.status = 'pending' and booking.created_at <= now() - interval '31 minutes')
    or (_confirm and booking.status <> 'pending') then raise exception 'A reserva já foi atualizada ou expirou.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(booking.sub_field_id::text, 0));
  if _confirm and (booking.created_at <= clock_timestamp() - interval '31 minutes' or game.scheduled_at <= clock_timestamp()) then
    raise exception 'A reserva expirou.';
  end if;
  update public.bookings set status = case when _confirm then 'confirmed' else 'cancelled' end where id = booking.id;
  if not _confirm then
    update public.referee_hires set status = 'cancelled' where match_challenge_id = _challenge and status in ('pending', 'confirmed');
  end if;
end $$;

create function public.request_shared_referee(_challenge uuid, _referee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; official public.referees; local_start timestamp; home_name text;
begin
  select * into game from public.matches where shared_challenge_id = _challenge for update;
  if not found or not public.is_team_member(auth.uid(), game.home_team_id) then
    raise exception 'Somente a gestão do mandante pode solicitar arbitragem.' using errcode = '42501';
  end if;
  if game.status <> 'scheduled' or game.scheduled_at <= now()
    or not exists (select 1 from public.bookings where match_challenge_id = _challenge and status = 'confirmed' and sub_field_id is not null)
    then raise exception 'Confirme o campo antes de solicitar arbitragem.'; end if;
  if exists (select 1 from public.referee_hires where match_challenge_id = _challenge and status in ('pending', 'confirmed'))
    then raise exception 'Já existe uma solicitação ativa.'; end if;
  local_start := game.scheduled_at at time zone 'America/Sao_Paulo';
  select * into official from public.referees r where r.referee_id = _referee and r.active
    and (coalesce(cardinality(r.available_days), 0) = 0 or to_char(local_start,'YYYY-MM-DD') = any(r.available_days)
      or (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from local_start)::int + 1] = any(r.available_days))
    and (coalesce(cardinality(r.available_times), 0) = 0 or to_char(local_start,'HH24:MI') = any(r.available_times));
  if not found then raise exception 'O árbitro não está disponível para este horário.'; end if;
  select name into home_name from public.teams where id = game.home_team_id;
  insert into public.referee_hires(match_challenge_id, referee_id, referee_name, requester_user_id, requester_profile_type,
    requester_name, hire_date, hire_time, price)
    values (_challenge, official.referee_id::text, official.display_name, auth.uid(), 'team', home_name,
      local_start::date, to_char(local_start,'HH24:MI'), official.price_per_game);
end $$;

create function public.respond_shared_referee(_challenge uuid, _hire uuid, _accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; request public.referee_hires; duration integer;
begin
  select * into game from public.matches where shared_challenge_id = _challenge for update;
  select * into request from public.referee_hires where id = _hire and match_challenge_id = _challenge;
  if auth.uid() is null or request.referee_id is distinct from auth.uid()::text or _accept is null then
    raise exception 'Somente o árbitro convidado pode responder.' using errcode = '42501';
  end if;
  if request.status <> 'pending' or game.status <> 'scheduled' or game.scheduled_at <= now() then
    raise exception 'Solicitação indisponível para resposta.';
  end if;
  if _accept then
    perform pg_advisory_xact_lock(hashtextextended('referee:' || request.referee_id, 0));
    select duration_minutes into duration from public.bookings
      where match_challenge_id = _challenge and status = 'confirmed' and sub_field_id is not null;
    if duration is null or exists (
      select 1 from public.referee_hires h join public.matches m on m.shared_challenge_id = h.match_challenge_id
      join public.bookings b on b.match_challenge_id = m.shared_challenge_id and b.status = 'confirmed'
      where h.referee_id = request.referee_id and h.status = 'confirmed'
        and m.scheduled_at < game.scheduled_at + make_interval(mins => duration)
        and m.scheduled_at + make_interval(mins => b.duration_minutes) > game.scheduled_at
    ) then raise exception 'O campo ou o árbitro não está disponível para este horário.'; end if;
  end if;
  update public.referee_hires set status = case when _accept then 'confirmed' else 'cancelled' end where id = _hire;
end $$;

create function public.shared_match_details(_challenge uuid)
returns table(home_name text, away_name text, city text, scheduled_at timestamptz, proposed_location text,
  booking_id uuid, booking_status text, field_name text, venue_name text, address text, duration_minutes integer,
  hire_id uuid, hire_status text, referee_name text, referee_price numeric,
  can_coordinate boolean, can_manage_booking boolean, can_reply_as_referee boolean)
language sql stable security definer set search_path = '' as $$
  select home.name, away.name, coalesce(v.city, home.city), m.scheduled_at, m.location,
    b.id, case when b.status = 'pending' and b.created_at <= now() - interval '31 minutes' then 'expired' else b.status end,
    f.name, v.name, v.address, b.duration_minutes, h.id, h.status, h.referee_name, h.price,
    m.status = 'scheduled' and m.scheduled_at > now() and public.is_team_member(auth.uid(), m.home_team_id),
    m.status = 'scheduled' and m.scheduled_at > now() and coalesce(v.owner_user_id = auth.uid(), false),
    m.status = 'scheduled' and m.scheduled_at > now() and coalesce(h.referee_id = auth.uid()::text, false)
  from public.matches m join public.teams home on home.id = m.home_team_id join public.teams away on away.id = m.away_team_id
  left join lateral (select * from public.bookings where match_challenge_id = _challenge order by created_at desc, id desc limit 1) b on true
  left join public.sub_fields f on f.id = b.sub_field_id
  left join public.venues v on v.id = f.venue_id
  left join lateral (select * from public.referee_hires where match_challenge_id = _challenge order by created_at desc, id desc limit 1) h on true
  where m.shared_challenge_id = _challenge and auth.uid() is not null and (
    public.is_team_member(auth.uid(), m.home_team_id) or public.is_team_member(auth.uid(), m.away_team_id)
    or v.owner_user_id = auth.uid() or h.referee_id = auth.uid()::text
  )
$$;

revoke execute on function public.team_staff(uuid), public.search_team_staff(uuid, text),
  public.set_team_staff(uuid, uuid, text), public.transfer_team_ownership(uuid, uuid), public.update_team_identity(uuid, text, text),
  public.reserve_shared_match(uuid, uuid, integer), public.respond_shared_booking(uuid, uuid, boolean),
  public.request_shared_referee(uuid, uuid), public.respond_shared_referee(uuid, uuid, boolean), public.shared_match_details(uuid)
  from public, anon;
grant execute on function public.team_staff(uuid), public.search_team_staff(uuid, text),
  public.set_team_staff(uuid, uuid, text), public.transfer_team_ownership(uuid, uuid), public.update_team_identity(uuid, text, text),
  public.reserve_shared_match(uuid, uuid, integer), public.respond_shared_booking(uuid, uuid, boolean),
  public.request_shared_referee(uuid, uuid), public.respond_shared_referee(uuid, uuid, boolean), public.shared_match_details(uuid)
  to authenticated;
