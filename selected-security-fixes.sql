-- Reservations require a sportist profile and a real relationship to the selected team.
create or replace function public.reserve_sub_field_slot(_sub_field_id uuid, _scheduled_at timestamptz,
  _duration_minutes integer default null, _team_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  local_start timestamp := _scheduled_at at time zone 'America/Sao_Paulo';
  result uuid;
  duration integer;
  shared_internal boolean := coalesce(current_setting('app.allow_shared_booking', true), 'off') = 'on';
begin
  if actor is null then raise exception 'Autenticação necessária' using errcode = '42501'; end if;
  if not shared_internal and not exists (
    select 1 from public.user_profiles up
    where up.user_id = actor and up.type in ('player', 'team')
  ) then
    raise exception 'Ative uma conta Esportista com perfil de jogador ou time para reservar.' using errcode = '42501';
  end if;
  if _team_id is not null and not shared_internal and not public.is_team_member(actor, _team_id) then
    raise exception 'Você não pertence ao time selecionado.' using errcode = '42501';
  end if;
  if _sub_field_id is null or _scheduled_at is null or _scheduled_at <= now() then raise exception 'Horário inválido'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_sub_field_id::text,0));
  select case when f.rental_interval = 2 then 120 else 60 end into duration
    from public.sub_fields f where f.id=_sub_field_id and f.active
    and local_start=date_trunc('minute',local_start)
    and to_char(local_start,'HH24:MI')=any(f.available_times)
    and (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from local_start)::int+1]=any(f.available_days) for share;
  if duration is null then raise exception 'Horário indisponível'; end if;
  if _duration_minutes is not null and _duration_minutes <> duration then
    raise exception 'A duração mudou. Consulte a agenda novamente.' using errcode='22023';
  end if;
  if exists (select 1 from public.bookings b where b.sub_field_id=_sub_field_id
    and b.scheduled_at < _scheduled_at + make_interval(mins => duration)
    and b.scheduled_at + make_interval(mins => b.duration_minutes) > _scheduled_at
    and (b.status='confirmed' or (b.status='pending' and b.created_at > now()-interval '31 minutes')))
    then raise exception 'Slot indisponível' using errcode='40001'; end if;
  insert into public.bookings(field_id,sub_field_id,requester_user_id,requester_team_id,scheduled_at,duration_minutes,status,message)
    values(null,_sub_field_id,actor,_team_id,_scheduled_at,duration,'pending','Aguardando pagamento') returning id into result;
  return result;
end $$;

create or replace function public.reserve_shared_match(_challenge uuid, _field uuid, _duration integer, _starts_at timestamptz default null) returns void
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
  perform set_config('app.allow_shared_booking', 'on', true);
  booking := public.reserve_sub_field_slot(_field, game.scheduled_at, _duration, game.home_team_id);
  update public.bookings set match_id = game.id, message = 'Reserva de teste sem cobrança' where id = booking;
  perform set_config('app.allow_shared_booking', 'off', true);
end $$;

-- Requesters may cancel their own hold, but only a field owner or a verified server payment can confirm it.
create or replace function public.protect_booking_updates() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  service boolean := coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
  shared_internal boolean := coalesce(current_setting('app.allow_shared_booking', true), 'off') = 'on';
  venue_owner boolean;
begin
  if service or shared_internal then return new; end if;
  if new.field_id is distinct from old.field_id or new.sub_field_id is distinct from old.sub_field_id
    or new.requester_user_id is distinct from old.requester_user_id
    or new.requester_team_id is distinct from old.requester_team_id
    or new.scheduled_at is distinct from old.scheduled_at
    or new.duration_minutes is distinct from old.duration_minutes
    or new.match_id is distinct from old.match_id or new.created_at is distinct from old.created_at then
    raise exception 'Os dados principais da reserva não podem ser alterados.' using errcode = '42501';
  end if;
  select exists (
    select 1 from public.sub_fields sf join public.venues v on v.id = sf.venue_id
    where sf.id = old.sub_field_id and v.owner_user_id = actor
  ) or exists (
    select 1 from public.fields f where f.id = old.field_id and f.owner_user_id = actor
  ) into venue_owner;
  if new.status is distinct from old.status then
    if old.status <> 'pending' then raise exception 'Esta reserva já foi encerrada.' using errcode = '42501'; end if;
    if new.status = 'cancelled' and (actor = old.requester_user_id or venue_owner) then return new; end if;
    if new.status in ('confirmed', 'accepted', 'rejected') and venue_owner then return new; end if;
    raise exception 'A confirmação exige pagamento validado ou aprovação do estabelecimento.' using errcode = '42501';
  end if;
  if new.message is distinct from old.message and not venue_owner then
    raise exception 'Você não pode alterar esta reserva.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists bookings_protect_updates on public.bookings;
create trigger bookings_protect_updates before update on public.bookings
for each row execute function public.protect_booking_updates();

-- PRO badges and ranking values can only be written by their trusted triggers or the service role.
create or replace function public.protect_team_privileged_columns() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  service boolean := coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
  allow_badge boolean := coalesce(current_setting('app.allow_team_verified', true), 'off') = 'on';
  allow_elo boolean := coalesce(current_setting('app.allow_team_elo', true), 'off') = 'on';
begin
  if service then return new; end if;
  if tg_op = 'INSERT' then
    if new.verified and not allow_badge then raise exception 'O selo PRO exige uma assinatura ativa.' using errcode = '42501'; end if;
    if (new.rating <> 1500 or new.fair_play <> 100) and not allow_elo then
      raise exception 'A pontuação do ranking é calculada pelo sistema.' using errcode = '42501';
    end if;
  else
    if new.verified is distinct from old.verified and not allow_badge then
      raise exception 'O selo PRO exige uma assinatura ativa.' using errcode = '42501';
    end if;
    if (new.rating is distinct from old.rating or new.fair_play is distinct from old.fair_play) and not allow_elo then
      raise exception 'A pontuação do ranking é calculada pelo sistema.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists teams_protect_privileged_columns on public.teams;
create trigger teams_protect_privileged_columns before insert or update on public.teams
for each row execute function public.protect_team_privileged_columns();

create or replace function public.sync_team_verified()
returns trigger language plpgsql security definer set search_path = public as $$
declare target uuid; active boolean;
begin
  target := coalesce(new.team_id, old.team_id);
  if target is null then return coalesce(new, old); end if;
  active := exists (
    select 1 from public.subscriptions where team_id = target and price_id = 'team_pro_monthly'
      and ((status in ('active','trialing') and (current_period_end is null or current_period_end > now()))
        or (status = 'canceled' and current_period_end > now()))
  );
  perform set_config('app.allow_team_verified', 'on', true);
  update public.teams set verified = active where id = target;
  perform set_config('app.allow_team_verified', 'off', true);
  return coalesce(new, old);
end $$;

create or replace function public.recompute_team_elo() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k constant numeric := 24;
  ra numeric; rb numeric; ea numeric; eb numeric; sa numeric; sb numeric;
  goal_factor numeric; diff int;
begin
  if new.status <> 'completed' or new.home_score is null or new.away_score is null
    or new.home_team_id is null or new.away_team_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'completed'
    and old.home_score is not distinct from new.home_score and old.away_score is not distinct from new.away_score then return new; end if;
  select rating into ra from public.teams where id = new.home_team_id for update;
  select rating into rb from public.teams where id = new.away_team_id for update;
  if ra is null or rb is null then return new; end if;
  ea := 1.0 / (1.0 + power(10.0, (rb - ra) / 400.0)); eb := 1.0 - ea;
  if new.home_score > new.away_score then sa := 1; sb := 0;
  elsif new.home_score < new.away_score then sa := 0; sb := 1;
  else sa := 0.5; sb := 0.5; end if;
  diff := abs(new.home_score - new.away_score);
  goal_factor := case when diff <= 1 then 1.0 when diff = 2 then 1.5 else (11.0 + diff) / 8.0 end;
  perform set_config('app.allow_team_elo', 'on', true);
  update public.teams set rating = round(ra + k * goal_factor * (sa - ea), 2) where id = new.home_team_id;
  update public.teams set rating = round(rb + k * goal_factor * (sb - eb), 2) where id = new.away_team_id;
  perform set_config('app.allow_team_elo', 'off', true);
  return new;
end $$;

-- Results are accepted only from the protected submission/review operations or a validated league report.
alter table public.matches add column if not exists score_submitted_by_team_id uuid references public.teams(id) on delete set null;
create or replace function public.protect_match_results() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  service boolean := coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
  allow_submission boolean := coalesce(current_setting('app.allow_match_score_submission', true), 'off') = 'on';
  allow_validation boolean := coalesce(current_setting('app.allow_match_score_validation', true), 'off') = 'on';
  validated_league_report boolean := false;
begin
  if service or allow_submission or allow_validation then return new; end if;
  if tg_op = 'UPDATE' and new.league_competition_id is not null and new.status = 'completed' then
    select exists (
      select 1 from public.league_match_reports r
      where r.match_id = new.id and r.status = 'validated'
        and r.home_score = new.home_score and r.away_score = new.away_score
        and r.referee_user_id = new.reported_by
    ) into validated_league_report;
  end if;
  if validated_league_report then return new; end if;
  if tg_op = 'INSERT' and (new.status = 'completed' or new.home_score is not null or new.away_score is not null or new.reported_by is not null) then
    raise exception 'O resultado precisa passar pela validação oficial.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.status is distinct from old.status
    or new.home_score is distinct from old.home_score or new.away_score is distinct from old.away_score
    or new.reported_by is distinct from old.reported_by
    or new.score_submitted_by_team_id is distinct from old.score_submitted_by_team_id) then
    raise exception 'O resultado precisa passar pela validação oficial.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists matches_protect_results on public.matches;
create trigger matches_protect_results before insert or update on public.matches
for each row execute function public.protect_match_results();

create or replace function public.submit_match_score(_match uuid, _home integer, _away integer, _team uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches;
begin
  if auth.uid() is null or not public.is_team_member(auth.uid(), _team) then
    raise exception 'Você não pertence ao time informado.' using errcode = '42501';
  end if;
  select * into game from public.matches where id = _match and league_competition_id is null for update;
  if not found or _team not in (game.home_team_id, game.away_team_id) then
    raise exception 'Partida indisponível.' using errcode = '42501';
  end if;
  if game.status not in ('scheduled', 'awaiting_score') then raise exception 'O placar já foi enviado ou validado.'; end if;
  if _home is null or _away is null or _home not between 0 and 99 or _away not between 0 and 99 then
    raise exception 'Informe um placar entre 0 e 99 gols por time.';
  end if;
  perform set_config('app.allow_match_score_submission', 'on', true);
  update public.matches set home_score = _home, away_score = _away, status = 'awaiting_validation',
    reported_by = auth.uid(), score_submitted_by_team_id = _team where id = game.id;
  perform set_config('app.allow_match_score_submission', 'off', true);
end $$;

create or replace function public.review_match_score(_match uuid, _approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare game public.matches; opponent uuid;
begin
  select * into game from public.matches where id = _match and league_competition_id is null for update;
  if not found or game.status <> 'awaiting_validation' or game.score_submitted_by_team_id is null or _approve is null then
    raise exception 'Placar indisponível para revisão.';
  end if;
  opponent := case when game.home_team_id = game.score_submitted_by_team_id then game.away_team_id else game.home_team_id end;
  if auth.uid() is null or opponent is null or not public.is_team_member(auth.uid(), opponent) then
    raise exception 'Somente o time adversário pode validar este placar.' using errcode = '42501';
  end if;
  perform set_config('app.allow_match_score_validation', 'on', true);
  if _approve then
    update public.matches set status = 'completed', played_at = coalesce(played_at, now()) where id = game.id;
  else
    update public.matches set status = 'awaiting_score', home_score = null, away_score = null,
      reported_by = null, score_submitted_by_team_id = null, played_at = null where id = game.id;
  end if;
  perform set_config('app.allow_match_score_validation', 'off', true);
end $$;
revoke execute on function public.submit_match_score(uuid, integer, integer, uuid), public.review_match_score(uuid, boolean) from public, anon;
grant execute on function public.submit_match_score(uuid, integer, integer, uuid), public.review_match_score(uuid, boolean) to authenticated;

-- A requester cannot accept their own referee request; only the invited referee can confirm it.
create or replace function public.protect_referee_hire_updates() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  service boolean := coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
begin
  if service then return new; end if;
  if new.referee_id is distinct from old.referee_id or new.requester_user_id is distinct from old.requester_user_id
    or new.match_id is distinct from old.match_id or new.hire_date is distinct from old.hire_date
    or new.hire_time is distinct from old.hire_time or new.price is distinct from old.price then
    raise exception 'Os dados da contratação não podem ser alterados.' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'pending' or new.status not in ('confirmed', 'cancelled') then
      raise exception 'Esta solicitação já foi respondida.' using errcode = '42501';
    end if;
    if new.status = 'confirmed' and actor::text <> old.referee_id then
      raise exception 'Somente o árbitro convidado pode aceitar.' using errcode = '42501';
    end if;
    if actor::text <> old.referee_id and actor <> old.requester_user_id then
      raise exception 'Você não pode alterar esta solicitação.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists referee_hires_protect_updates on public.referee_hires;
create trigger referee_hires_protect_updates before update on public.referee_hires
for each row execute function public.protect_referee_hire_updates();

-- Completion and signature timestamps are server-controlled because they can release held funds.
create or replace function public.protect_assignment_payout_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
declare service boolean := coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
begin
  if not service and (new.status is distinct from old.status or new.signed_at is distinct from old.signed_at) then
    raise exception 'A conclusão e a assinatura precisam ser validadas pelo servidor.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists match_assignments_protect_payout on public.match_assignments;
create trigger match_assignments_protect_payout before update on public.match_assignments
for each row execute function public.protect_assignment_payout_fields();

-- Applicants cannot approve themselves, even when they also belong to team management.
create or replace function public.decide_opening_application(_id uuid, _decision public.opening_application_status)
returns void language plpgsql security definer set search_path = '' as $$
declare target public.opening_applications; vacancy public.position_openings; profile uuid;
begin
  select * into target from public.opening_applications where id = _id;
  if not found or not public.is_sportist_session() or _decision is null or _decision not in ('accepted','rejected') then
    raise exception 'Candidatura indisponível.' using errcode = '42501';
  end if;
  perform 1 from public.teams where id = target.team_id for update;
  if target.player_user_id = auth.uid() then
    raise exception 'Você não pode avaliar a própria candidatura.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.team_members m
    where m.team_id = target.team_id and m.user_id = auth.uid() and m.role in ('owner', 'admin')
  ) then
    raise exception 'Somente a gestão do time pode responder à candidatura.' using errcode = '42501';
  end if;
  select * into vacancy from public.position_openings where id = target.opening_id and team_id = target.team_id for update;
  if not found then raise exception 'Vaga indisponível.'; end if;
  if _decision = 'accepted' and (vacancy.status <> 'open' or (
    select count(*) from public.opening_applications where opening_id = vacancy.id and status = 'accepted'
  ) >= vacancy.slots) then raise exception 'Vaga indisponível.'; end if;
  update public.opening_applications set status = _decision, decided_at = now(), decided_by = auth.uid()
    where id = _id and status = 'pending';
  if not found then raise exception 'A candidatura já foi avaliada.'; end if;
  if _decision = 'accepted' then
    select id into profile from public.user_profiles where user_id = target.player_user_id and type = 'player' order by id limit 1;
    perform public.add_recruited_player(target.team_id, target.player_user_id, profile);
    if (select count(*) from public.opening_applications where opening_id = vacancy.id and status = 'accepted') >= vacancy.slots then
      update public.position_openings set status = 'filled' where id = vacancy.id;
      update public.opening_applications set status = 'rejected', decided_at = now(), decided_by = auth.uid()
        where opening_id = vacancy.id and status = 'pending';
    end if;
  end if;
end $$;

-- Team membership is visible to the member and teammates, not to every signed-in account.
drop policy if exists "Membros visíveis a autenticados" on public.team_members;
create policy team_members_self_and_teammates on public.team_members for select to authenticated
using (user_id = (select auth.uid()) or public.is_team_member((select auth.uid()), team_id));

-- Public directories use explicit display-only views; underlying tables no longer have anonymous blanket reads.
drop policy if exists user_profiles_public_read on public.user_profiles;
create policy user_profiles_authenticated_read on public.user_profiles for select to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid())));

drop policy if exists teams_public_read on public.teams;
create policy teams_authenticated_read on public.teams for select to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid())));

drop policy if exists venues_public_read on public.venues;
create policy venues_owner_read on public.venues for select to authenticated
using (owner_user_id = (select auth.uid()));

drop policy if exists "Partidas visíveis a autenticados" on public.matches;
create policy matches_authenticated_read on public.matches for select to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid())));

drop policy if exists trophies_select_authenticated on public.team_trophies;
create policy trophies_authenticated_read on public.team_trophies for select to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid())));

drop policy if exists reviews_public_read on public.referee_reviews;
create policy reviews_assignment_parties_read on public.referee_reviews for select to authenticated
using (reviewer_user_id = (select auth.uid()) or referee_id = (select auth.uid()) or exists (
  select 1 from public.match_assignments ma
  where ma.id = assignment_id and (ma.requester_user_id = (select auth.uid()) or ma.referee_id = (select auth.uid()))
));

create view public.public_user_profiles with (security_invoker = false) as
select id, user_id, type, name, nickname, bio, city, avatar, color, frame, position, level,
  founded, capacity, field_type, price_per_hour, address, age, gender, preferred_foot,
  field_types, photo_url, preferred_field, cover_url, gallery, created_at, updated_at
from public.user_profiles;
revoke all on public.public_user_profiles from public, anon, authenticated;
grant select on public.public_user_profiles to anon, authenticated;

create view public.public_teams with (security_invoker = false) as
select id, name, city, shield, founded, bio, preferred_days, preferred_times, verified, created_at, updated_at
from public.teams;
revoke all on public.public_teams from public, anon, authenticated;
grant select on public.public_teams to anon, authenticated;

create view public.public_venues with (security_invoker = false) as
select id, owner_user_id, name, city, address, bio, photo_url, amenities, latitude, longitude, created_at, updated_at
from public.venues;
revoke all on public.public_venues from public, anon, authenticated;
grant select on public.public_venues to anon, authenticated;

create view public.public_matches with (security_invoker = false) as
select id, home_team_id, away_team_id, home_score, away_score, status, scheduled_at, played_at,
  location, shared_challenge_id, league_competition_id, league_round, league_confirmed_location, created_at, updated_at
from public.matches
where status = 'completed' and home_score is not null and away_score is not null;
revoke all on public.public_matches from public, anon, authenticated;
grant select on public.public_matches to anon, authenticated;

create view public.public_team_trophies with (security_invoker = false) as
select id, team_id, title, kind, season, icon, awarded_at, created_at, updated_at
from public.team_trophies;
revoke all on public.public_team_trophies from public, anon, authenticated;
grant select on public.public_team_trophies to anon, authenticated;

-- Public image URLs keep working, but anonymous users can no longer enumerate bucket contents.
drop policy if exists "Avatares públicos" on storage.objects;
drop policy if exists venues_storage_public_read on storage.objects;
