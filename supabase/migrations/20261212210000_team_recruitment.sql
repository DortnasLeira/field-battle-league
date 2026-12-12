-- Playing for a team does not grant a staff role or management permissions.
create table public.team_roster (
  team_id uuid not null references public.teams(id) on delete cascade,
  player_user_id uuid not null,
  player_profile_id uuid not null references public.user_profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, player_user_id)
);
create index team_roster_player on public.team_roster(player_user_id);
alter table public.team_roster enable row level security;
grant select on public.team_roster to authenticated;
create policy roster_directory on public.team_roster for select to authenticated using (true);

create table public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  player_user_id uuid not null,
  player_profile_id uuid not null references public.user_profiles(id) on delete cascade,
  invited_by uuid not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'closed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index team_invitations_pending on public.team_invitations(team_id, player_user_id) where status = 'pending';
create index team_invitations_player on public.team_invitations(player_user_id, created_at desc);
alter table public.team_invitations enable row level security;
grant select on public.team_invitations to authenticated;
create policy invitations_parties on public.team_invitations for select to authenticated
  using (player_user_id = (select auth.uid()) or public.is_team_member((select auth.uid()), team_id));

-- The old business-account helper is private. Evaluate it for the caller inside the policy helper.
create function public.is_sportist_session() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not public.is_business_account(auth.uid())
$$;
revoke execute on function public.is_sportist_session() from public, anon;
grant execute on function public.is_sportist_session() to authenticated;
alter policy block_business_opening_apps_select on public.opening_applications using (public.is_sportist_session());
alter policy block_business_opening_apps_insert on public.opening_applications with check (public.is_sportist_session());
alter policy block_business_matches_select on public.matches using (public.is_sportist_session());
alter policy block_business_challenges_select on public.challenges using (public.is_sportist_session());
alter policy block_business_challenges_insert on public.challenges with check (public.is_sportist_session());
alter policy applications_delete_player_self on public.opening_applications using (player_user_id = auth.uid() and status = 'pending');

insert into public.team_roster(team_id, player_user_id, player_profile_id, joined_at)
select distinct on (a.team_id, a.player_user_id) a.team_id, a.player_user_id, p.id, coalesce(a.decided_at, a.created_at)
from public.opening_applications a join public.teams t on t.id = a.team_id
join public.user_profiles p on p.user_id = a.player_user_id and p.type = 'player'
where a.status = 'accepted'
order by a.team_id, a.player_user_id, coalesce(a.decided_at, a.created_at), p.id;

-- Reuse the same rules for the two ways to join. The caller holds the team row lock.
create function public.add_recruited_player(_team uuid, _user uuid, _profile uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.user_profiles where id = _profile and user_id = _user and type = 'player') then
    raise exception 'Perfil de jogador indisponível.';
  end if;
  insert into public.team_roster(team_id, player_user_id, player_profile_id) values (_team, _user, _profile)
    on conflict (team_id, player_user_id) do nothing;
  if not found then raise exception 'O jogador já faz parte do elenco.' using errcode = '23505'; end if;

  update public.team_invitations set status = 'closed', decided_at = now()
    where team_id = _team and player_user_id = _user and status = 'pending';
  update public.opening_applications set status = 'rejected', decided_at = now(), decided_by = auth.uid()
    where team_id = _team and player_user_id = _user and status = 'pending';
end $$;
revoke execute on function public.add_recruited_player(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.check_opening_application() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.teams where id = new.team_id for update;
  perform 1 from public.position_openings o
    where o.id = new.opening_id and o.team_id = new.team_id and o.status = 'open' for update;
  if not found then raise exception 'A vaga não está aberta para candidaturas.'; end if;
  if exists (select 1 from public.team_roster where team_id = new.team_id and player_user_id = new.player_user_id) then
    raise exception 'Você já faz parte do elenco deste time.';
  end if;
  return new;
end $$;

create or replace function public.decide_opening_application(_id uuid, _decision public.opening_application_status)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target public.opening_applications;
  vacancy public.position_openings;
  profile uuid;
begin
  select * into target from public.opening_applications where id = _id;
  if not found or not public.is_sportist_session() or _decision is null or _decision not in ('accepted','rejected') then
    raise exception 'Candidatura indisponível.' using errcode = '42501';
  end if;
  perform 1 from public.teams where id = target.team_id for update;
  if not public.is_team_member(auth.uid(), target.team_id) then
    raise exception 'Somente a gestão do time pode responder à candidatura.' using errcode = '42501';
  end if;
  select * into vacancy from public.position_openings where id = target.opening_id and team_id = target.team_id for update;
  if not found then raise exception 'Vaga indisponível.'; end if;
  if _decision = 'accepted' and (
    vacancy.status <> 'open' or (
      select count(*) from public.opening_applications where opening_id = vacancy.id and status = 'accepted'
    ) >= vacancy.slots
  ) then raise exception 'Vaga indisponível.'; end if;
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

create function public.invite_team_player(_team uuid, _profile uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare player uuid;
begin
  perform 1 from public.teams where id = _team for update;
  if not public.is_sportist_session() or not public.is_team_member(auth.uid(), _team) then
    raise exception 'Somente a gestão do time pode convidar jogadores.' using errcode = '42501';
  end if;
  select user_id into player from public.user_profiles where id = _profile and type = 'player';
  if player is null or player = auth.uid() or public.is_business_account(player) then
    raise exception 'Selecione outro jogador.';
  end if;
  if exists (select 1 from public.team_roster where team_id = _team and player_user_id = player) then
    raise exception 'O jogador já faz parte do elenco.';
  end if;
  if exists (select 1 from public.team_invitations where team_id = _team and player_user_id = player and status = 'pending') then
    raise exception 'O jogador já tem um convite pendente deste time.';
  end if;
  insert into public.team_invitations(team_id, player_user_id, player_profile_id, invited_by)
    values (_team, player, _profile, auth.uid());
end $$;

create function public.respond_team_invitation(_id uuid, _accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare invitation public.team_invitations;
begin
  select * into invitation from public.team_invitations where id = _id;
  if not found or not public.is_sportist_session() or invitation.player_user_id <> auth.uid() or _accept is null then
    raise exception 'Somente o jogador convidado pode responder.' using errcode = '42501';
  end if;
  perform 1 from public.teams where id = invitation.team_id for update;
  update public.team_invitations set status = case when _accept then 'accepted' else 'declined' end, decided_at = now()
    where id = _id and status = 'pending';
  if not found then raise exception 'Este convite já foi respondido ou encerrado.'; end if;
  if _accept then
    perform public.add_recruited_player(invitation.team_id, invitation.player_user_id, invitation.player_profile_id);
  end if;
end $$;

revoke execute on function public.invite_team_player(uuid, uuid), public.respond_team_invitation(uuid, boolean) from public, anon;
grant execute on function public.invite_team_player(uuid, uuid), public.respond_team_invitation(uuid, boolean) to authenticated;
