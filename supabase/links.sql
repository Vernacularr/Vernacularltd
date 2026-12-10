-- Links: the page at vernacularltd.com/links that replaces Linktree in the social bios.
-- A manager edits it in /team (Content, Links) and publishes; the page reads the published copy
-- straight from here, so a publish shows on the live page at once, with no site rebuild.
-- Run in the Supabase SQL editor after team-access.sql. Safe to re-run.
--
-- Who can edit: anyone ticked "Edits links" under Team access, and every admin.

-- ── Who can edit ────────────────────────────────────────────────────────────────────────────
alter table public.team_access add column if not exists can_edit_links boolean not null default false;

create or replace function public.can_edit_links() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team() and exists (select 1 from public.team_access t
    where t.email = public.current_email() and (t.can_edit_links or t.is_admin))
$$;

-- ── The page ────────────────────────────────────────────────────────────────────────────────
-- One row. doc is the copy being edited; live is the copy on the website.
-- doc: { bio, socials: [{ kind, url }], items: [{ id, type: 'link'|'heading', title, note, url, hidden, featured }] }
create table if not exists public.link_page (
  id           smallint primary key default 1 check (id = 1),
  doc          jsonb not null default '{}'::jsonb,
  live         jsonb,
  published_at timestamptz,
  published_by text,
  updated_at   timestamptz not null default now(),
  updated_by   text
);

-- every address on the page must be a web address, an email, a phone number or a page on the site
create or replace function public.link_page_urls_ok(d jsonb) returns boolean
language sql immutable as $$
  select coalesce(bool_and(u ~* '^(https?://[^\s]+|mailto:[^\s]+|tel:[+0-9 ()-]+|/[^\s]*)$'), true)
  from (
    select x ->> 'url' as u from jsonb_array_elements(coalesce(d -> 'items', '[]'::jsonb)) x
    where x ->> 'type' = 'link' and coalesce(x ->> 'url', '') <> ''
    union all
    select x ->> 'url' from jsonb_array_elements(coalesce(d -> 'socials', '[]'::jsonb)) x
    where coalesce(x ->> 'url', '') <> ''
  ) s
$$;

create or replace function public.link_page_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := 1;
  new.updated_at := now();
  new.updated_by := coalesce(public.current_email(), new.updated_by);
  if tg_op = 'UPDATE' and new.live is distinct from old.live then
    -- only what is being edited can go live
    if new.live is not null and new.live is distinct from new.doc then
      raise exception 'Only the edited copy can be published.';
    end if;
    if new.live is not null and not public.link_page_urls_ok(new.live) then
      raise exception 'A link has an address that is not a web address. Use one that starts with https://.';
    end if;
    new.published_at := now();
    new.published_by := coalesce(public.current_email(), new.published_by);
  elsif tg_op = 'UPDATE' then
    new.published_at := old.published_at; new.published_by := old.published_by;
  elsif new.live is not null then
    -- the starting content goes live when the row is first made
    new.published_at := now();
    new.published_by := coalesce(public.current_email(), 'setup');
  end if;
  return new;
end $$;
drop trigger if exists link_page_guard on public.link_page;
create trigger link_page_guard before insert or update on public.link_page
  for each row execute function public.link_page_guard();

alter table public.link_page enable row level security;
drop policy if exists "links: editors read" on public.link_page;
drop policy if exists "links: editors edit" on public.link_page;
create policy "links: editors read" on public.link_page for select to authenticated using (public.can_edit_links());
create policy "links: editors edit" on public.link_page for update to authenticated
  using (public.can_edit_links()) with check (public.can_edit_links());
revoke all on public.link_page from anon;
grant select, update on public.link_page to authenticated;
grant select, insert, update, delete on public.link_page to service_role;
revoke truncate, trigger, references on public.link_page from authenticated;

-- ── What the website reads ──────────────────────────────────────────────────────────────────
create or replace function public.link_page_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select live from public.link_page where id = 1
$$;
revoke all on function public.link_page_live() from public;
grant execute on function public.link_page_live() to anon, authenticated;

-- ── Visits and clicks ───────────────────────────────────────────────────────────────────────
-- One row per page view or click, written only by api/links-event.js (the server), never by a browser.
-- No IP addresses are kept: visitor is a one-way code that changes every day, used only to count
-- unique visitors. Country comes from Vercel; source is where the visitor came from (Instagram, TikTok…).
create table if not exists public.link_events (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('view', 'click')),
  item_id    text,            -- the link clicked (a profile is "social:instagram")
  item_title text,
  url        text,
  source     text,
  country    text,            -- two-letter code, e.g. NG
  device     text check (device in ('Phone', 'Tablet', 'Desktop')),
  visitor    text
);
create index if not exists link_events_at on public.link_events (at desc);

alter table public.link_events enable row level security;
revoke all on public.link_events from anon, authenticated;
grant select, insert on public.link_events to service_role;
grant usage on sequence public.link_events_id_seq to service_role;

-- the numbers for the Stats tab: the last p_days days (Lagos time), or everything when p_days is null
create or replace function public.link_stats(p_days int default 28) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := case when p_days is null then '-infinity'::timestamptz
    else (date_trunc('day', now() at time zone 'Africa/Lagos') - make_interval(days => p_days - 1)) at time zone 'Africa/Lagos' end;
  result jsonb;
begin
  if not public.can_edit_links() then
    raise exception 'You don''t have access to the links page stats.';
  end if;
  with e as (select * from public.link_events where at >= since),
  v as (select * from e where kind = 'view'),
  c as (select * from e where kind = 'click')
  select jsonb_build_object(
    'views',    (select count(*) from v),
    'visitors', (select count(distinct visitor) from v),
    'clicks',   (select count(*) from c),
    'first',    (select min(at) from public.link_events),
    'days',     (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'views', nv, 'clicks', nc) order by d), '[]'::jsonb) from (
                  select (at at time zone 'Africa/Lagos')::date d, count(*) filter (where kind = 'view') nv, count(*) filter (where kind = 'click') nc
                  from e group by 1) x),
    'links',    (select coalesce(jsonb_agg(jsonb_build_object('id', item_id, 'title', title, 'url', url, 'clicks', n) order by n desc), '[]'::jsonb) from (
                  select item_id, (array_agg(item_title order by at desc))[1] title, (array_agg(url order by at desc))[1] url, count(*) n
                  from c group by item_id) x),
    'sources',  (select coalesce(jsonb_agg(jsonb_build_object('name', k, 'n', n) order by n desc), '[]'::jsonb) from (
                  select coalesce(source, 'Direct') k, count(*) n from v group by 1) x),
    'countries',(select coalesce(jsonb_agg(jsonb_build_object('name', k, 'n', n) order by n desc), '[]'::jsonb) from (
                  select coalesce(country, '') k, count(*) n from v group by 1) x),
    'devices',  (select coalesce(jsonb_agg(jsonb_build_object('name', k, 'n', n) order by n desc), '[]'::jsonb) from (
                  select coalesce(device, 'Desktop') k, count(*) n from v group by 1) x)
  ) into result;
  return result;
end $$;
revoke all on function public.link_stats(int) from public, anon;
grant execute on function public.link_stats(int) to authenticated;

-- ── Starting content: what was on Linktree ──────────────────────────────────────────────────
insert into public.link_page (id, doc, live)
select 1, d, d from (select $seed${
  "bio": "Brand, marketing and studio production. We don't market at people. We market through communities.",
  "socials": [
    { "kind": "instagram", "url": "https://www.instagram.com/vernacularco/" },
    { "kind": "tiktok", "url": "https://www.tiktok.com/@vernacularco" },
    { "kind": "website", "url": "https://www.vernacularltd.com/" },
    { "kind": "x", "url": "https://x.com/vernacularco" },
    { "kind": "linkedin", "url": "https://www.linkedin.com/company/vernacularltd/" }
  ],
  "items": [
    { "id": "s1", "type": "link", "title": "Claim your 13th Month", "note": "", "url": "https://www.vernacularltd.com/", "hidden": false, "featured": true },
    { "id": "s2", "type": "heading", "title": "Work with Vernacular" },
    { "id": "s3", "type": "link", "title": "Looking for an execution partner?", "note": "Let's talk", "url": "https://www.vernacularltd.com/for-agencies", "hidden": false, "featured": false },
    { "id": "s4", "type": "link", "title": "Looking for a creative partner to help your brand connect with people?", "note": "Explore brand solutions", "url": "https://www.vernacularltd.com/for-brands", "hidden": false, "featured": false },
    { "id": "s5", "type": "link", "title": "Got influence, creativity or a community?", "note": "Join our creator network", "url": "https://www.vernacularltd.com/for-creators", "hidden": false, "featured": false },
    { "id": "s6", "type": "link", "title": "Explore our website", "note": "", "url": "https://www.vernacularltd.com/", "hidden": false, "featured": false }
  ]
}$seed$::jsonb as d) s
on conflict (id) do nothing;

select id, published_at, jsonb_array_length(live -> 'items') as items from public.link_page;
