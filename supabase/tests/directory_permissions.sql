-- This suite uses distinct Auth identities and real role switches in PostgreSQL.
begin;
set local plpgsql.check_asserts = on;

insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-4000-8000-000000000001','owner-permission@example.invalid','{}'),
 ('00000000-0000-4000-8000-000000000002','vice-permission@example.invalid','{}'),
 ('00000000-0000-4000-8000-000000000003','admin-permission@example.invalid','{}'),
 ('00000000-0000-4000-8000-000000000004','player-permission@example.invalid','{}'),
 ('00000000-0000-4000-8000-000000000005','venue-permission@example.invalid','{}'),
 ('00000000-0000-4000-8000-000000000006','other-permission@example.invalid','{}'),
 ('00000000-0000-4000-8000-000000000007','referee-permission@example.invalid','{}');

insert into public.user_account_types(user_id,account_type) values
 ('00000000-0000-4000-8000-000000000001','sportist'),
 ('00000000-0000-4000-8000-000000000002','sportist'),
 ('00000000-0000-4000-8000-000000000003','sportist'),
 ('00000000-0000-4000-8000-000000000004','sportist'),
 ('00000000-0000-4000-8000-000000000005','business_field'),
 ('00000000-0000-4000-8000-000000000006','sportist'),
 ('00000000-0000-4000-8000-000000000007','business_referee');

insert into public.user_profiles(id,user_id,type,name,position,address,age,gender) values
 ('00000000-0000-4000-8100-000000000001','00000000-0000-4000-8000-000000000001','team','Time de permissões',null,null,null,null),
 ('00000000-0000-4000-8100-000000000002','00000000-0000-4000-8000-000000000002','player','Vice de teste',null,null,null,null),
 ('00000000-0000-4000-8100-000000000003','00000000-0000-4000-8000-000000000003','player','ADM de teste',null,null,null,null),
 ('00000000-0000-4000-8100-000000000004','00000000-0000-4000-8000-000000000004','player','Jogador de teste','Meio','Endereço particular',17,'privado'),
 ('00000000-0000-4000-8100-000000000005','00000000-0000-4000-8000-000000000005','field','Arena de teste',null,null,null,null),
 ('00000000-0000-4000-8100-000000000006','00000000-0000-4000-8000-000000000006','team','Time de terceiros',null,null,null,null),
 ('00000000-0000-4000-8100-000000000007','00000000-0000-4000-8000-000000000007','referee','Árbitro de teste',null,null,null,null);

insert into public.venues(id, owner_user_id, name, city, address, phone) values
 ('00000000-0000-4000-8200-000000000005','00000000-0000-4000-8000-000000000005','Arena de teste','Limeira','Endereço comercial','19999999999');
update public.user_profiles set avatar = '🟨' where id = '00000000-0000-4000-8100-000000000007';
insert into public.referees(referee_id,display_name) values ('00000000-0000-4000-8000-000000000007','Árbitro de teste');

select set_config('test.team', (select id::text from public.teams where name='Time de permissões'), true);
select set_config('test.other_team', (select id::text from public.teams where name='Time de terceiros'), true);
insert into public.team_trophies(team_id, title) values
 (current_setting('test.team')::uuid, 'Copa de teste'),
 (current_setting('test.other_team')::uuid, 'Troféu não listado');
update public.teams set is_listed = false where id = current_setting('test.other_team')::uuid;
insert into public.matches(id,home_team_id,away_team_id,status,reported_by)
values ('00000000-0000-4000-8300-000000000001',current_setting('test.team')::uuid,
  current_setting('test.other_team')::uuid,'completed','00000000-0000-4000-8000-000000000001');

set local role anon;
do $$
declare p jsonb; v jsonb;
begin
  select to_jsonb(row) into p from public.directory_profiles('00000000-0000-4000-8100-000000000004','player') row;
  assert p->>'name' = 'Jogador de teste' and p->>'position' = 'Meio';
  assert not (p ?| array['address','user_id','age','gender']);
  select to_jsonb(row) into v from public.directory_venues('00000000-0000-4000-8200-000000000005') row;
  assert v->>'address' = 'Endereço comercial' and v->>'phone' is null and not (v ? 'owner_user_id');
  assert exists (select id, name from public.teams where id=current_setting('test.team')::uuid);
  assert not exists (select id from public.teams where id=current_setting('test.other_team')::uuid);
  assert (select avatar from public.directory_referee_avatar('00000000-0000-4000-8000-000000000007')) = '🟨';
  assert not has_table_privilege('anon','public.user_profiles','select');
  assert not has_table_privilege('anon','public.venues','select');
  assert not has_column_privilege('anon','public.teams','captain','select');
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare club uuid := current_setting('test.team')::uuid;
begin
  perform public.set_team_staff(club,'00000000-0000-4000-8000-000000000002','vice');
  perform public.set_team_staff(club,'00000000-0000-4000-8000-000000000003','admin');
  perform public.invite_team_player(club,'00000000-0000-4000-8100-000000000004');
  assert (select count(*) from public.team_staff(club)) = 3;
  assert not exists (select 1 from public.team_members where team_id=current_setting('test.other_team')::uuid);
  assert exists (select id from public.matches where id='00000000-0000-4000-8300-000000000001');
  assert not has_column_privilege('authenticated','public.matches','reported_by','select');
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$
declare club uuid := current_setting('test.team')::uuid;
begin
  assert exists (select 1 from public.team_staff(club) where role = 'vice');
  perform public.update_team_identity(club,'Time editado pelo vice','Limeira');
  begin
    perform public.set_team_staff(club,'00000000-0000-4000-8000-000000000003','remove');
    raise exception 'Vice conseguiu remover um cargo';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$
declare club uuid := current_setting('test.team')::uuid;
begin
  assert exists (select 1 from public.team_staff(club) where role='admin');
  begin
    perform public.update_team_identity(club,'Nome não autorizado','Limeira');
    raise exception 'ADM conseguiu alterar a identidade do clube';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
do $$
declare club uuid := current_setting('test.team')::uuid;
begin
  perform public.respond_team_invitation((select id from public.team_invitations where team_id=club),true);
  assert exists (select 1 from public.team_roster where team_id=club);
  assert exists (select 1 from public.directory_team_roster(club) where name='Jogador de teste');
  assert exists (select 1 from public.directory_player_teams('00000000-0000-4000-8100-000000000004') where team_id=club);
  assert not exists (select 1 from public.team_staff(club));
  assert (select address from public.user_profiles where id='00000000-0000-4000-8100-000000000004') = 'Endereço particular';
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000006',true);
do $$
declare club uuid := current_setting('test.team')::uuid;
begin
  assert not exists (select 1 from public.user_profiles where id='00000000-0000-4000-8100-000000000004');
  assert exists (select 1 from public.directory_profiles('00000000-0000-4000-8100-000000000004'));
  assert not exists (select 1 from public.team_members where team_id=club);
  assert not exists (select 1 from public.team_roster where team_id=club);
  assert not exists (select 1 from public.team_staff(club));
  assert exists (select 1 from public.directory_team_roster(club));
  assert exists (select 1 from public.teams where id=club and name='Time editado pelo vice');
  assert not exists (select 1 from public.venues);
  assert (select phone from public.directory_venues('00000000-0000-4000-8200-000000000005')) is null;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$
begin
  assert (select phone from public.venues) = '19999999999';
  assert (select phone from public.directory_venues('00000000-0000-4000-8200-000000000005')) = '19999999999';
  assert (select is_owner from public.directory_venues('00000000-0000-4000-8200-000000000005'));
end $$;

reset role;
rollback;
