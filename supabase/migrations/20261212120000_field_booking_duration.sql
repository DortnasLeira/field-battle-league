-- The field configuration defines the duration of each reservable slot.
drop function public.search_field_slots(text,date);

create or replace function public.search_field_slots(_city text, _day date)
returns table(field_id uuid, field_name text, venue_name text, city text, address text,
  field_type text, photo_url text, base_price numeric, pricing_rules jsonb, starts_at timestamptz, slot_time text, duration_minutes integer)
language sql stable security definer set search_path = '' as $$
  select f.id, f.name, v.name, v.city, v.address, f.field_type::text,
         coalesce(f.photo_url,v.photo_url), f.price_per_hour, f.pricing_rules::jsonb, slot.at, t.hhmm, duration.minutes
  from public.sub_fields f join public.venues v on v.id=f.venue_id
  cross join lateral (select case when f.rental_interval = 2 then 120 else 60 end as minutes) duration
  cross join lateral (select distinct h as hhmm from unnest(f.available_times) h
                      where h ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') t
  cross join lateral (select (_day + t.hhmm::time) at time zone 'America/Sao_Paulo' as at) slot
  where lower(trim(v.city)) = lower(trim(_city)) and f.active and f.price_per_hour > 0
    and (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from _day)::int+1] = any(f.available_days)
    and slot.at > now() and not exists (
      select 1 from public.bookings b where b.sub_field_id=f.id
        and b.scheduled_at < slot.at + make_interval(mins => duration.minutes)
        and b.scheduled_at + make_interval(mins => b.duration_minutes) > slot.at
        and (b.status='confirmed' or (b.status='pending' and b.created_at > now()-interval '31 minutes'))
    )
$$;
revoke all on function public.search_field_slots(text,date) from public;
grant execute on function public.search_field_slots(text,date) to anon, authenticated;

create or replace function public.reserve_sub_field_slot(_sub_field_id uuid, _scheduled_at timestamptz,
  _duration_minutes integer default null, _team_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  local_start timestamp := _scheduled_at at time zone 'America/Sao_Paulo';
  result uuid;
  duration integer;
begin
  if actor is null then raise exception 'Autenticação necessária'; end if;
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
