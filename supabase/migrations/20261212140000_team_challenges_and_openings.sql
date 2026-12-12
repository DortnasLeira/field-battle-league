create table public.position_openings (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  position text not null check (position in ('Goleiro','Zagueiro','Lateral','Volante','Meia','Atacante')),
  slots integer not null check (slots between 1 and 50),
  level text not null check (level in ('Iniciante','Intermediário','Avançado')),
  description text not null check (length(trim(description)) between 1 and 2000),
  status text not null default 'open' check (status in ('open','filled','closed')),
  created_at timestamptz not null default now()
);
create index position_openings_team on public.position_openings(team_id);
alter table public.position_openings enable row level security;
grant select, insert, delete, update(status) on public.position_openings to authenticated;
create policy openings_read on public.position_openings for select to authenticated using (true);
create policy openings_create on public.position_openings for insert to authenticated
  with check (status='open' and exists (select 1 from public.team_members m where m.team_id=position_openings.team_id and m.user_id=auth.uid() and m.role in ('owner','admin')));
create policy openings_update on public.position_openings for update to authenticated
  using (exists (select 1 from public.team_members m where m.team_id=position_openings.team_id and m.user_id=auth.uid() and m.role in ('owner','admin')))
  with check (status in ('open','closed') and exists (select 1 from public.team_members m where m.team_id=position_openings.team_id and m.user_id=auth.uid() and m.role in ('owner','admin')));
create policy openings_delete on public.position_openings for delete to authenticated
  using (exists (select 1 from public.team_members m where m.team_id=position_openings.team_id and m.user_id=auth.uid() and m.role in ('owner','admin')));

-- Existing installations may have applications created before vacancies were persisted.
alter table public.opening_applications add constraint opening_applications_opening_fk
  foreign key (opening_id) references public.position_openings(id) on delete cascade not valid;

drop policy if exists applications_insert_player_self on public.opening_applications;
create policy applications_insert_player_self on public.opening_applications for insert to authenticated with check (
  player_user_id=auth.uid() and status='pending' and decided_at is null and decided_by is null
  and exists (select 1 from public.user_profiles p where p.user_id=auth.uid() and p.type='player')
  and exists (select 1 from public.position_openings o where o.id=opening_id and o.team_id=opening_applications.team_id and o.status='open')
);
drop policy if exists applications_update_player_or_team_admin on public.opening_applications;

create function public.decide_opening_application(_id uuid, _decision public.opening_application_status)
returns void language plpgsql security definer set search_path='' as $$
declare
  target public.opening_applications;
  vacancy public.position_openings;
  accepted bigint;
begin
  if auth.uid() is null or _decision is null or _decision not in ('accepted','rejected') then raise exception 'Decisão inválida'; end if;
  select * into target from public.opening_applications where id=_id;
  if not found or not exists (select 1 from public.team_members m where m.team_id=target.team_id and m.user_id=auth.uid() and m.role in ('owner','admin')) then
    raise exception 'Candidatura indisponível' using errcode='42501';
  end if;
  select * into vacancy from public.position_openings where id=target.opening_id and team_id=target.team_id for update;
  if not found then raise exception 'Vaga indisponível'; end if;
  if _decision='accepted' then
    select count(*) into accepted from public.opening_applications where opening_id=vacancy.id and status='accepted';
    if vacancy.status <> 'open' or accepted >= vacancy.slots then raise exception 'Vaga indisponível'; end if;
  end if;
  update public.opening_applications set status=_decision, decided_at=now(), decided_by=auth.uid()
    where id=_id and status='pending';
  if not found then raise exception 'A candidatura já foi avaliada'; end if;
  if _decision='accepted' and accepted+1 >= vacancy.slots then
    update public.position_openings set status='filled' where id=vacancy.id;
    update public.opening_applications set status='rejected', decided_at=now(), decided_by=auth.uid()
      where opening_id=vacancy.id and status='pending';
  end if;
end $$;
revoke all on function public.decide_opening_application(uuid, public.opening_application_status) from public;
grant execute on function public.decide_opening_application(uuid, public.opening_application_status) to authenticated;

create function public.respond_team_challenge(_id uuid, _accept boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or _accept is null then raise exception 'Resposta inválida'; end if;
  update public.challenges c set status=case when _accept then 'accepted' else 'declined' end
    where c.id=_id and c.status='pending' and exists (
      select 1 from public.team_members m where m.team_id=c.opponent_team_id and m.user_id=auth.uid() and m.role in ('owner','admin')
    );
  if not found then raise exception 'Desafio indisponível para resposta' using errcode='42501'; end if;
end $$;
revoke all on function public.respond_team_challenge(uuid, boolean) from public;
grant execute on function public.respond_team_challenge(uuid, boolean) to authenticated;


create function public.check_opening_application() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- Serialize submissions with decisions that fill the last vacancy.
  perform 1 from public.position_openings o
    where o.id=new.opening_id and o.team_id=new.team_id and o.status='open' for update;
  if not found then raise exception 'A vaga não está aberta para candidaturas.'; end if;
  return new;
end $$;
revoke all on function public.check_opening_application() from public;
create trigger opening_application_requires_open_vacancy before insert on public.opening_applications
for each row execute function public.check_opening_application();
