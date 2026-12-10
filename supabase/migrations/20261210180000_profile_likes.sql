create table public.profile_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null references public.user_profiles(id) on delete cascade,
  primary key (user_id, profile_id)
);
alter table public.profile_likes enable row level security;
revoke all on public.profile_likes from anon, authenticated;
grant select, insert, delete on public.profile_likes to authenticated;
create policy "Read own likes" on public.profile_likes for select to authenticated using (user_id = (select auth.uid()));
create policy "Add own likes" on public.profile_likes for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Remove own likes" on public.profile_likes for delete to authenticated using (user_id = (select auth.uid()));
