alter table public.teams add column if not exists is_listed boolean not null default true;

-- Read-only projections for the directory. Raw account IDs, home addresses and
-- venue contact numbers stay behind the existing owner checks.
create function public.directory_profiles(_id uuid default null, _type public.profile_type default null)
returns table (
  id uuid, type public.profile_type, name text, nickname text, bio text, city text,
  avatar text, color text, frame text, "position" text, level text, founded integer,
  capacity integer, field_type text, field_types text[], price_per_hour numeric,
  preferred_foot text, preferred_field text, photo_url text, cover_url text,
  gallery_urls text[], is_owner boolean
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.type, p.name, p.nickname, p.bio, p.city, p.avatar, p.color,
    p.frame, p.position, p.level, p.founded, p.capacity, p.field_type,
    p.field_types, p.price_per_hour, p.preferred_foot, p.preferred_field,
    p.photo_url, p.cover_url, p.gallery, coalesce(p.user_id = auth.uid(), false)
  from public.user_profiles p
  where (_id is null or p.id = _id) and (_type is null or p.type = _type)
    and (_id is not null or _type = 'player')
$$;

create function public.directory_venues(_id uuid default null)
returns table (
  id uuid, name text, city text, address text, phone text, bio text, photo_url text,
  amenities text[], latitude double precision, longitude double precision,
  profile_photo_url text, cover_url text, gallery_urls text[], is_owner boolean
)
language sql stable security definer set search_path = '' as $$
  select v.id, v.name, v.city, v.address,
    case when v.owner_user_id = auth.uid() then v.phone end,
    v.bio, v.photo_url, v.amenities, v.latitude::double precision, v.longitude::double precision,
    p.photo_url, p.cover_url, p.gallery, coalesce(v.owner_user_id = auth.uid(), false)
  from public.venues v
  left join public.user_profiles p on p.user_id = v.owner_user_id and p.type = 'field'
  where _id is null or v.id = _id
$$;

create function public.directory_referee_avatar(_referee uuid)
returns table (avatar text)
language sql stable security definer set search_path = '' as $$
  select p.avatar from public.referees r
  join public.user_profiles p on p.user_id = r.referee_id and p.type = 'referee'
  where r.referee_id = _referee and (r.active or r.referee_id = auth.uid())
$$;

create function public.directory_player_teams(_profile uuid)
returns table(team_id uuid)
language sql stable security definer set search_path = '' as $$
  with player as (select id, user_id from public.user_profiles where id = _profile and type = 'player')
  select r.team_id from public.team_roster r join player p on p.id = r.player_profile_id
  join public.teams t on t.id = r.team_id
  where t.is_listed or p.user_id = auth.uid() or public.is_team_member(auth.uid(), r.team_id)
  union
  select m.team_id from public.team_members m join player p on p.user_id = m.user_id
  join public.teams t on t.id = m.team_id
  where t.is_listed or p.user_id = auth.uid() or public.is_team_member(auth.uid(), m.team_id)
$$;

create function public.directory_team_roster(_team uuid)
returns table(id uuid, name text, "position" text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.position
  from public.team_roster r
  join public.user_profiles p on p.id = r.player_profile_id and p.type = 'player'
  join public.teams t on t.id = r.team_id
  where r.team_id = _team and auth.uid() is not null
    and (t.is_listed or public.is_team_member(auth.uid(), r.team_id)
      or exists (select 1 from public.team_roster self where self.team_id = _team and self.player_user_id = auth.uid()))
  order by r.joined_at, p.id
$$;

-- These grants are explicit because functions are executable by PUBLIC by default.
revoke all on function public.directory_profiles(uuid, public.profile_type),
  public.directory_venues(uuid), public.directory_referee_avatar(uuid),
  public.directory_player_teams(uuid), public.directory_team_roster(uuid) from public, anon, authenticated;
grant execute on function public.directory_profiles(uuid, public.profile_type),
  public.directory_venues(uuid), public.directory_referee_avatar(uuid) to anon, authenticated;
grant execute on function public.directory_player_teams(uuid), public.directory_team_roster(uuid) to authenticated;

notify pgrst, 'reload schema';
