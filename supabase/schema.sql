-- Vernacular enquiries database (Supabase / Postgres).
-- Run this once in the Supabase SQL editor. Safe to re-run: it only creates what is missing
-- and replaces the functions, triggers and policies.
--
-- The website's /api/enquiry function inserts rows with the service-role key (bypasses RLS).
-- The /team dashboard reads and edits them as a signed-in user; the policies below only let in
-- people signed in with Google on a @vernacularltd.com account.

create extension if not exists pgcrypto;

-- ── Enquiries: one row per form sent on the website ─────────────────────────────────────────
create table if not exists public.enquiries (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  kind          text not null check (kind in ('brand', 'agency', 'creator', 'note')),
  status        text not null default 'new'
                check (status in ('new', 'in_progress', 'replied', 'won', 'closed', 'spam')),
  -- common details, pulled out of the form so they can be searched, sorted and exported
  name          text,
  email         text,
  phone         text,
  company       text,
  role          text,
  heard_from    text,
  -- creator details, for building campaign shortlists
  handle        text,
  other_handles text,
  platform      text,
  followers     text,
  location      text,
  content_type  text,
  -- everything the visitor sent, exactly as the form labelled it: [{label, value}, ...]
  fields        jsonb not null default '[]'::jsonb,
  page          text,
  assigned_to   text,
  tags          text[] not null default '{}',
  email_sent    boolean not null default false
);

create index if not exists enquiries_created_idx on public.enquiries (created_at desc);
create index if not exists enquiries_kind_status_idx on public.enquiries (kind, status);

-- ── Notes and activity: the team's comments, plus an automatic log of status/owner changes ─
create table if not exists public.enquiry_notes (
  id          uuid primary key default gen_random_uuid(),
  enquiry_id  uuid not null references public.enquiries (id) on delete cascade,
  created_at  timestamptz not null default now(),
  author      text not null,
  kind        text not null default 'note' check (kind in ('note', 'event')),
  body        text not null check (length(body) between 1 and 5000)
);

create index if not exists enquiry_notes_enquiry_idx on public.enquiry_notes (enquiry_id, created_at);

-- ── Who counts as the team ──────────────────────────────────────────────────────────────────
-- Signed in through Google, with a verified @vernacularltd.com address.
create or replace function public.is_team() returns boolean
language sql stable as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'provider') = 'google'
    and lower(auth.jwt() ->> 'email') like '%@vernacularltd.com',
    false)
$$;

create or replace function public.current_email() returns text
language sql stable as $$ select lower(auth.jwt() ->> 'email') $$;

-- ── Keep updated_at current, and log status / owner changes as activity ─────────────────────
create or replace function public.enquiries_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := coalesce(public.current_email(), 'system');
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    insert into public.enquiry_notes (enquiry_id, author, kind, body)
    values (new.id, who, 'event', 'Status: ' || replace(old.status, '_', ' ') || ' → ' || replace(new.status, '_', ' '));
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.enquiry_notes (enquiry_id, author, kind, body)
    values (new.id, who, 'event',
      case when new.assigned_to is null or new.assigned_to = '' then 'Unassigned'
           else 'Assigned to ' || new.assigned_to end);
  end if;
  return new;
end $$;

drop trigger if exists enquiries_touch on public.enquiries;
create trigger enquiries_touch before update on public.enquiries
  for each row execute function public.enquiries_touch();

-- Notes are always signed by the person who wrote them, whatever the browser sends.
create or replace function public.notes_sign() returns trigger
language plpgsql as $$
begin
  -- depth 1 = typed by someone in the dashboard; deeper = written by the activity trigger above
  if auth.role() = 'authenticated' and pg_trigger_depth() = 1 then
    new.author := public.current_email();
    new.kind := 'note';
  end if;
  return new;
end $$;

drop trigger if exists notes_sign on public.enquiry_notes;
create trigger notes_sign before insert on public.enquiry_notes
  for each row execute function public.notes_sign();

-- Everyone on the team who has signed in at least once, for the "Assigned to" picker.
create or replace function public.team_members() returns table (email text, name text)
language sql stable security definer set search_path = public, auth as $$
  select lower(u.email), coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1))
  from auth.users u
  where public.is_team()
    and lower(u.email) like '%@vernacularltd.com'
    and u.raw_app_meta_data ->> 'provider' = 'google'
  order by 2
$$;
revoke all on function public.team_members() from public, anon;
grant execute on function public.team_members() to authenticated;

-- ── Row level security: nobody but the team can read or change anything ─────────────────────
alter table public.enquiries enable row level security;
alter table public.enquiry_notes enable row level security;

drop policy if exists "team reads enquiries" on public.enquiries;
drop policy if exists "team edits enquiries" on public.enquiries;
drop policy if exists "team deletes enquiries" on public.enquiries;
create policy "team reads enquiries"   on public.enquiries for select to authenticated using (public.is_team());
create policy "team edits enquiries"   on public.enquiries for update to authenticated using (public.is_team()) with check (public.is_team());
create policy "team deletes enquiries" on public.enquiries for delete to authenticated using (public.is_team());

drop policy if exists "team reads notes" on public.enquiry_notes;
drop policy if exists "team adds notes" on public.enquiry_notes;
drop policy if exists "authors delete own notes" on public.enquiry_notes;
create policy "team reads notes" on public.enquiry_notes for select to authenticated using (public.is_team());
create policy "team adds notes"  on public.enquiry_notes for insert to authenticated with check (public.is_team());
create policy "authors delete own notes" on public.enquiry_notes for delete to authenticated
  using (public.is_team() and kind = 'note' and author = public.current_email());

-- The public (anon) role gets nothing; the website writes through the server with the service key.
revoke all on public.enquiries, public.enquiry_notes from anon;
grant select, update, delete on public.enquiries to authenticated;
grant select, insert, delete on public.enquiry_notes to authenticated;
-- the website's server (service-role key) saves new enquiries and marks them emailed
grant select, insert, update, delete on public.enquiries, public.enquiry_notes to service_role;

-- signed-in users edit rows only through the policies above; truncate would skip them
revoke truncate, trigger, references on public.enquiries, public.enquiry_notes from authenticated;
