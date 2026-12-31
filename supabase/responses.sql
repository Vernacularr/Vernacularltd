-- The private responses page (vernacularltd.com/responses): who may open it, and their sign-ins.
-- Run in the Supabase SQL editor. Safe to run again. It never touches your data: it adds two tables, and
-- replaces only its own functions (including the sign-in code of the first version, which is gone).
--
-- People on the list type their email to get in; there is no code, so anyone who knows a listed email can
-- get in too. The list itself is changed only by admins signed in to /team (Team access). The rv_ functions
-- are called by the website's server (api/responses.js); browsers can't reach them.
begin;

-- ── Who may open it: one row per email and form. Admins keep this list in Team access. ──
create table if not exists public.response_viewers (
  email        text not null check (email = lower(btrim(email)) and email ~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' and length(email) <= 200),
  campaign     text not null check (length(campaign) between 1 and 200),
  added_by     text not null,
  added_at     timestamptz not null default now(),
  last_seen_at timestamptz,
  primary key (email, campaign)
);
create table if not exists public.response_sessions (
  token_hash text primary key,
  email      text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.response_viewers  enable row level security;
alter table public.response_sessions enable row level security;
revoke all on public.response_viewers, public.response_sessions from public, anon, authenticated;

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────
create or replace function public.rv_listed(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from response_viewers where email = p_email)
$$;
create or replace function public.rv_campaign(p_fields jsonb) returns text
language sql immutable set search_path = public as $$
  select f ->> 'value' from jsonb_array_elements(case when jsonb_typeof(p_fields) = 'array' then p_fields else '[]'::jsonb end) f
  where f ->> 'label' = 'Campaign' limit 1
$$;
create or replace function public.rv_may(p_email text, p_campaign text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from response_viewers where email = p_email and campaign = p_campaign)
$$;
-- who a sign-in belongs to; stops working the moment they come off the list
create or replace function public.rv_who(p_token text) returns text
language plpgsql stable security definer set search_path = public as $$
declare e text;
begin
  select email into e from response_sessions where token_hash = p_token and expires_at > now();
  if e is null or not rv_listed(e) then raise exception 'signed out'; end if;
  return e;
end $$;
-- what the page is given about one response: no owner, status or team tags
create or replace function public.rv_row(e public.enquiries) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', e.id, 'created_at', e.created_at, 'name', e.name, 'email', e.email, 'phone', e.phone,
    'handle', e.handle, 'platform', e.platform, 'followers', e.followers, 'content_type', e.content_type, 'fields', e.fields, 'page', e.page,
    'tags', (select coalesce(jsonb_agg(t), '[]'::jsonb) from unnest(e.tags) t where t in ('shortlisted', 'maybe', 'not a fit')))
$$;
-- one response, if this sign-in may see it
create or replace function public.rv_one(p_token text, p_id uuid) returns public.enquiries
language plpgsql stable security definer set search_path = public as $$
declare me text := rv_who(p_token); e enquiries;
begin
  select * into e from enquiries where id = p_id and status <> 'spam';
  if e.id is null or not rv_may(me, rv_campaign(e.fields)) then raise exception 'That response is not on your list'; end if;
  return e;
end $$;

-- ── Signing in ──────────────────────────────────────────────────────────────────────────────
-- Someone on the list only types their email: 'in'. Anyone else, admins included: 'no'.
create or replace function public.rv_enter(p_email text, p_token text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not rv_listed(p_email) then return 'no'; end if;
  delete from response_sessions where expires_at < now();
  insert into response_sessions (token_hash, email, expires_at) values (p_token, p_email, now() + interval '30 days');
  return 'in';
end $$;
create or replace function public.rv_sign_out(p_token text) returns void
language sql security definer set search_path = public as $$ delete from response_sessions where token_hash = p_token $$;

-- ── Reading and deciding ────────────────────────────────────────────────────────────────────
create or replace function public.rv_me(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := rv_who(p_token);
begin
  update response_viewers set last_seen_at = now() where email = me;
  return jsonb_build_object('email', me);
end $$;
create or replace function public.rv_list(p_token text, p_from int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := rv_who(p_token);
begin
  return (select coalesce(jsonb_agg(rv_row(x.e) order by (x.e).created_at desc, (x.e).id), '[]'::jsonb) from (
    select e from enquiries e where e.status <> 'spam' and rv_may(me, rv_campaign(e.fields))
    order by e.created_at desc, e.id offset greatest(p_from, 0) limit 300) x);
end $$;
create or replace function public.rv_decide(p_token text, p_id uuid, p_decision text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := rv_who(p_token); e enquiries := rv_one(p_token, p_id); was text[];
begin
  if coalesce(p_decision, '') not in ('review', 'shortlisted', 'maybe', 'not a fit') then raise exception 'Unknown decision'; end if;
  select tags into was from enquiries where id = e.id for update;
  update enquiries set tags = array(select t from unnest(was) t where t not in ('shortlisted', 'maybe', 'not a fit'))
    || case when p_decision = 'review' then '{}'::text[] else array[p_decision] end
    where id = e.id returning * into e;
  insert into enquiry_notes (enquiry_id, author, kind, body) values (e.id, me, 'event', 'Decision: ' || case p_decision when 'review' then 'back to review' else p_decision end);
  return rv_row(e);
end $$;
create or replace function public.rv_notes(p_token text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e enquiries := rv_one(p_token, p_id);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'created_at', n.created_at, 'author', n.author, 'kind', n.kind, 'body', n.body) order by n.created_at), '[]'::jsonb)
    from enquiry_notes n where n.enquiry_id = e.id and (n.kind = 'note' or n.body like 'Decision: %'));
end $$;
create or replace function public.rv_note_add(p_token text, p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := rv_who(p_token); e enquiries := rv_one(p_token, p_id);
begin
  if length(btrim(coalesce(p_body, ''))) not between 1 and 5000 then raise exception 'Write a note of up to 5,000 characters'; end if;
  insert into enquiry_notes (enquiry_id, author, kind, body) values (e.id, me, 'note', btrim(p_body));
end $$;

-- the first version's sign-in code and list, no longer used
drop function if exists public.rv_code_new(text, text);
drop function if exists public.rv_code_use(text, text, text);
drop function if exists public.rv_people(text);
drop function if exists public.rv_person_add(text, text, text);
drop function if exists public.rv_person_remove(text, text, text);
drop function if exists public.rv_admin(text);

-- ── The list of people: admins signed in to /team only ──────────────────────────────────────
create or replace function public.response_people() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_team_admin(), false) then raise exception 'Only an admin can change who gets in'; end if;
  return jsonb_build_object(
    'campaigns', (select coalesce(jsonb_agg(c order by last desc), '[]'::jsonb) from (
      select c, max(at) as last from (
        select rv_campaign(fields) as c, created_at as at from enquiries where status <> 'spam'
        union all select campaign, added_at from response_viewers) a where c <> '' group by c) b),
    'viewers', (select coalesce(jsonb_agg(jsonb_build_object('email', email, 'campaign', campaign, 'added_at', added_at, 'last_seen_at', last_seen_at) order by added_at desc), '[]'::jsonb) from response_viewers));
end $$;
create or replace function public.response_person_add(p_email text, p_campaign text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_team_admin(), false) then raise exception 'Only an admin can change who gets in'; end if;
  insert into response_viewers (email, campaign, added_by) values (lower(btrim(p_email)), p_campaign, current_email()) on conflict do nothing;
end $$;
create or replace function public.response_person_remove(p_email text, p_campaign text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_team_admin(), false) then raise exception 'Only an admin can change who gets in'; end if;
  delete from response_viewers where email = p_email and campaign = p_campaign;
  if not rv_listed(p_email) then delete from response_sessions where email = p_email; end if;
end $$;
revoke all on function public.response_people(), public.response_person_add(text, text), public.response_person_remove(text, text) from public, anon;
grant execute on function public.response_people(), public.response_person_add(text, text), public.response_person_remove(text, text) to authenticated;

-- ── Only the website's server may call the rv_ functions ─────────────────────────────────────────
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'rv\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;

-- what you should see: 67 or more responses, how many people are on the list, and 0 code functions left
select (select count(*) from public.enquiries where public.rv_campaign(fields) is not null) as responses,
       (select count(*) from public.response_viewers) as people_added,
       (select count(*) from pg_proc where proname like 'rv\_code%') as code_functions_left;
