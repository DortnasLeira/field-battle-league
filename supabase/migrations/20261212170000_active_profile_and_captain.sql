-- A selected profile must belong to the same account.
drop policy if exists "Usuário define próprio perfil ativo - insert" on public.active_profile;
drop policy if exists "Usuário define próprio perfil ativo - update" on public.active_profile;
create policy active_profile_insert_owned on public.active_profile for insert to authenticated
with check (user_id = auth.uid() and exists (
  select 1 from public.user_profiles p where p.id = profile_id and p.user_id = auth.uid()
));
create policy active_profile_update_owned on public.active_profile for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid() and exists (
  select 1 from public.user_profiles p where p.id = profile_id and p.user_id = auth.uid()
));

-- The captain profile and its first team must be created in one transaction.
create function public.provision_captain_team() returns trigger
language plpgsql security definer set search_path='' as $$
declare team uuid;
begin
  if exists (select 1 from public.team_members m where m.user_id=new.user_id and m.role in ('owner','admin')) then
    return new;
  end if;
  insert into public.teams(name, city, captain) values(new.name,new.city,new.name) returning id into team;
  insert into public.team_members(team_id,user_id,role) values(team,new.user_id,'owner');
  return new;
end $$;
revoke all on function public.provision_captain_team() from public;
create trigger provision_captain_team after insert on public.user_profiles for each row
when (new.type='team') execute function public.provision_captain_team();
