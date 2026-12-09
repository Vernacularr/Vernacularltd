-- Email and password sign-in for the team, alongside Google.
-- Who gets in is unchanged: only emails an admin has added under Team access can create an account
-- (team_only_signup refuses the rest), and an email account only works once its address is confirmed.
-- Run in the Supabase SQL editor after team-access.sql. Safe to re-run.

create or replace function public.is_team() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'provider') in ('google', 'email')
    and exists (select 1 from public.team_access t where t.email = lower(auth.jwt() ->> 'email')),
    false)
$$;
