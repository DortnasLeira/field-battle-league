-- Replace unrestricted table reads once clients use the directory projections.
drop policy if exists "user_profiles_public_read" on public.user_profiles;
drop policy if exists "Perfis visíveis a autenticados" on public.user_profiles;
create policy user_profiles_select_own on public.user_profiles for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.user_profiles from anon, public;

drop policy if exists venues_public_read on public.venues;
create policy venues_select_own on public.venues for select to authenticated
  using (owner_user_id = (select auth.uid()));
revoke all on public.venues from anon, public;

drop policy if exists "Membros visíveis a autenticados" on public.team_members;
create policy team_members_select_team on public.team_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_team_member((select auth.uid()), team_id));
revoke all on public.team_members from anon, public;
revoke insert, update, delete on public.team_members from authenticated;

drop policy if exists roster_directory on public.team_roster;
create policy team_roster_select_self_or_staff on public.team_roster for select to authenticated
  using (player_user_id = (select auth.uid()) or public.is_team_member((select auth.uid()), team_id));
revoke all on public.team_roster from anon, public;

drop policy if exists reviews_public_read on public.referee_reviews;
create policy reviews_select_author on public.referee_reviews for select to authenticated
  using (reviewer_user_id = (select auth.uid()));
revoke all on public.referee_reviews from anon, public;

drop policy if exists teams_public_read on public.teams;
drop policy if exists "Times visíveis a autenticados" on public.teams;
create policy teams_read_listed on public.teams for select to anon, authenticated using (is_listed);
create policy teams_read_managed on public.teams for select to authenticated
  using (public.is_team_member((select auth.uid()), id));
revoke all on public.teams from anon, public;
grant select (id, name, city, shield, color, bio, founded, preferred_days, preferred_times,
  rating, fair_play, verified, is_listed) on public.teams to anon;

drop policy if exists trophies_select_authenticated on public.team_trophies;
create policy trophies_read_visible_team on public.team_trophies for select to authenticated
  using (exists (select 1 from public.teams t where t.id = team_id));
revoke all on public.team_trophies from anon, public;

-- The legacy table contains a report author's account ID and private challenges.
-- League fixtures are listed for sports accounts. Existing restrictive policies
-- for shared challenges still apply to all of these alternatives.
drop policy if exists "Partidas visíveis a autenticados" on public.matches;
create policy matches_select_relevant on public.matches for select to authenticated
  using (
    public.is_team_member((select auth.uid()), home_team_id)
    or public.is_team_member((select auth.uid()), away_team_id)
    or league_competition_id is not null
    or (shared_challenge_id is null and challenge_id is null
      and exists (select 1 from public.teams t where t.id = home_team_id and t.is_listed)
      and exists (select 1 from public.teams t where t.id = away_team_id and t.is_listed))
  );
revoke all on public.matches from anon, public;
revoke select on public.matches from authenticated;
grant select (id, home_team_id, away_team_id, home_score, away_score, status, scheduled_at,
  played_at, location, league_id, challenge_id, created_at, updated_at, shared_challenge_id,
  league_competition_id, league_round, league_confirmed_location) on public.matches to authenticated;

notify pgrst, 'reload schema';
