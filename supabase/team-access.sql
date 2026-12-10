-- Who can use /team: only the people an admin has added here, with any Google account
-- (a @vernacularltd.com address is no longer enough on its own, and isn't required).
-- Run in the Supabase SQL editor after schema.sql and finance.sql. Safe to re-run.

-- ── The team list ───────────────────────────────────────────────────────────────────────────
create table if not exists public.team_access (
  email     text primary key check (email = lower(email) and email like '%_@_%._%'),
  is_admin  boolean not null default false,
  can_enquiries boolean not null default true,
  added_by  text,
  added_at  timestamptz not null default now()
);

alter table public.team_access add column if not exists can_enquiries boolean not null default true;

-- the first admin, and everyone on the team who has already signed in, so nobody is locked out
insert into public.team_access (email, is_admin, added_by)
values ('chris@vernacularltd.com', true, 'setup') on conflict (email) do update set is_admin = true;
insert into public.team_access (email, added_by)
select distinct lower(u.email), 'setup' from auth.users u
where lower(u.email) like '%@vernacularltd.com' and u.raw_app_meta_data ->> 'provider' = 'google'
on conflict do nothing;
insert into public.team_access (email, added_by)
select email, 'setup' from public.finance_access on conflict do nothing;

-- ── Who counts as the team ──────────────────────────────────────────────────────────────────
-- signed in with Google or a confirmed email and password, and on the list above
create or replace function public.is_team() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'provider') in ('google', 'email')
    and exists (select 1 from public.team_access t where t.email = lower(auth.jwt() ->> 'email')),
    false)
$$;
create or replace function public.is_team_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team() and exists (select 1 from public.team_access t where t.email = public.current_email() and t.is_admin)
$$;

-- on the team and allowed to see website enquiries
create or replace function public.can_enquiries() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team() and exists (select 1 from public.team_access t where t.email = public.current_email() and t.can_enquiries)
$$;

-- everyone on the team, for the "Assigned to" and access pickers (named once they have signed in)
create or replace function public.team_members() returns table (email text, name text)
language sql stable security definer set search_path = public, auth as $$
  select t.email, coalesce(max(u.raw_user_meta_data ->> 'full_name'), split_part(t.email, '@', 1))
  from public.team_access t left join auth.users u on lower(u.email) = t.email
  where public.is_team()
  group by t.email
  order by 2
$$;
revoke all on function public.team_members() from public, anon;
grant execute on function public.team_members() to authenticated;

-- ── Only people on the list can create an account ───────────────────────────────────────────
create or replace function public.team_only_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.team_access t where t.email = lower(new.email)) then
    raise exception 'This account has not been given access to the Vernacular team';
  end if;
  return new;
end $$;
drop trigger if exists team_only_signup on auth.users;
create trigger team_only_signup before insert on auth.users
  for each row execute function public.team_only_signup();

-- ── Keep at least one admin, and stamp who added whom ──────────────────────────────────────
create or replace function public.team_access_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.email := lower(trim(new.email));
    new.added_by := coalesce(public.current_email(), new.added_by);
    return new;
  end if;
  if old.is_admin and (tg_op = 'DELETE' or not new.is_admin)
     and not exists (select 1 from public.team_access t where t.is_admin and t.email <> old.email) then
    raise exception 'Make someone else an admin first. There must always be one admin.';
  end if;
  if tg_op = 'DELETE' then
    delete from public.finance_access where email = old.email and not can_approve and not can_pay;
    return old;
  end if;
  new.email := old.email; new.added_by := old.added_by; new.added_at := old.added_at;
  return new;
end $$;
drop trigger if exists team_access_guard on public.team_access;
create trigger team_access_guard before insert or update or delete on public.team_access
  for each row execute function public.team_access_guard();

alter table public.team_access enable row level security;
drop policy if exists "team sees the team" on public.team_access;
drop policy if exists "admins manage the team" on public.team_access;
create policy "team sees the team" on public.team_access for select to authenticated using (public.is_team());
create policy "admins manage the team" on public.team_access for all to authenticated
  using (public.is_team_admin()) with check (public.is_team_admin());
revoke all on public.team_access from anon;
grant select, insert, update, delete on public.team_access to authenticated, service_role;

-- ── Finance access: anyone on the team, not just @vernacularltd.com addresses ───────────────
alter table public.finance_access drop constraint if exists finance_access_email_check;
alter table public.finance_access drop constraint if exists finance_access_email_lower;
alter table public.finance_access add constraint finance_access_email_lower check (email = lower(email));

create or replace function public.finance_access_on_team() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.team_access t where t.email = lower(trim(new.email))) then
    raise exception 'Add them to the team first (Admin, Team access), then give them Finance access.';
  end if;
  return new;
end $$;
drop trigger if exists finance_access_on_team on public.finance_access;
create trigger finance_access_on_team before insert on public.finance_access
  for each row execute function public.finance_access_on_team();

-- team admins manage Finance access too, alongside approvers
drop policy if exists "see own access or all if approver" on public.finance_access;
drop policy if exists "approvers manage access" on public.finance_access;
create policy "see own access or all if approver" on public.finance_access for select to authenticated
  using (public.is_team() and (email = public.current_email() or public.is_finance() or public.is_team_admin()));
create policy "approvers manage access" on public.finance_access for all to authenticated
  using (public.finance_can('approve') or public.is_team_admin()) with check (public.finance_can('approve') or public.is_team_admin());

-- enquiries: only people with the Enquiries right
drop policy if exists "team reads enquiries" on public.enquiries;
drop policy if exists "team edits enquiries" on public.enquiries;
drop policy if exists "team deletes enquiries" on public.enquiries;
create policy "team reads enquiries"   on public.enquiries for select to authenticated using (public.can_enquiries());
create policy "team edits enquiries"   on public.enquiries for update to authenticated using (public.can_enquiries()) with check (public.can_enquiries());
create policy "team deletes enquiries" on public.enquiries for delete to authenticated using (public.can_enquiries());
drop policy if exists "team reads notes" on public.enquiry_notes;
drop policy if exists "team adds notes" on public.enquiry_notes;
drop policy if exists "authors delete own notes" on public.enquiry_notes;
create policy "team reads notes" on public.enquiry_notes for select to authenticated using (public.can_enquiries());
create policy "team adds notes"  on public.enquiry_notes for insert to authenticated with check (public.can_enquiries());
create policy "authors delete own notes" on public.enquiry_notes for delete to authenticated
  using (public.can_enquiries() and kind = 'note' and author = public.current_email());

-- admins read the activity log too
drop policy if exists "approvers read the log" on public.audit_log;
create policy "approvers read the log" on public.audit_log for select to authenticated using (public.is_finance() or public.is_team_admin());

-- ── Log team changes in the activity log ───────────────────────────────────────────────────
create or replace function public.audit_team() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.audit('access', 'access_added', null, new.email, 'Added to the team' || case when new.is_admin then ' as an admin' else '' end);
  elsif tg_op = 'DELETE' then
    perform public.audit('access', 'access_removed', null, old.email, 'Removed from the team');
  else
    if new.is_admin is distinct from old.is_admin then
      perform public.audit('access', 'access_changed', null, new.email, case when new.is_admin then 'Made an admin' else 'No longer an admin' end);
    end if;
    if new.can_enquiries is distinct from old.can_enquiries then
      perform public.audit('access', 'access_changed', null, new.email, case when new.can_enquiries then 'Can see enquiries' else 'Can no longer see enquiries' end);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists audit_team on public.team_access;
create trigger audit_team after insert or update or delete on public.team_access
  for each row execute function public.audit_team();

select email, is_admin, can_enquiries, added_by from public.team_access order by is_admin desc, email;

-- signed-in users edit rows only through the policies above; truncate would skip them
revoke truncate, trigger, references on public.team_access from authenticated;
