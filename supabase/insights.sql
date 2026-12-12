-- Insights: articles the team writes in /team, reviews, and publishes to vernacularltd.com/insights.
-- Run in the Supabase SQL editor after team-access.sql. Safe to re-run.
--
-- Who does what (ticked per person under Team access):
--   can_write_insights    writes articles, sends them for review, publishes them once approved
--   can_approve_insights  approves articles or asks for changes (Mary). Approvers can also write.
-- The database enforces the rules: only an approver can approve, and an article can only go
-- live once approved (publishing itself happens in api/insights.js, which also rebuilds the site).

-- ── Who can write and approve ───────────────────────────────────────────────────────────────
alter table public.team_access add column if not exists can_write_insights boolean not null default false;
alter table public.team_access add column if not exists can_approve_insights boolean not null default false;

-- Mary approves every article
insert into public.team_access (email, can_enquiries, can_write_insights, can_approve_insights, added_by)
values ('mary@vernacularltd.com', false, true, true, 'setup')
on conflict (email) do update set can_write_insights = true, can_approve_insights = true;

create or replace function public.can_write_insights() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team() and exists (select 1 from public.team_access t
    where t.email = public.current_email() and (t.can_write_insights or t.can_approve_insights))
$$;
create or replace function public.can_approve_insights() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team() and exists (select 1 from public.team_access t
    where t.email = public.current_email() and t.can_approve_insights)
$$;

-- ── Articles ────────────────────────────────────────────────────────────────────────────────
-- doc is the working copy the writer edits; live is the copy on the website (null = not published).
-- status is the working copy's state: draft, review (waiting for Mary), changes (Mary asked for
-- changes) or approved (ready to publish, or published with nothing new since).
create table if not exists public.articles (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 90),
  status        text not null default 'draft' check (status in ('draft', 'review', 'changes', 'approved')),
  doc           jsonb not null default '{}'::jsonb,
  live          jsonb,
  published_at  timestamptz,
  preview_token uuid not null default gen_random_uuid() unique,
  review_note   text,
  submitted_by  text,
  submitted_at  timestamptz,
  reviewed_by   text,
  reviewed_at   timestamptz,
  created_by    text,
  created_at    timestamptz not null default now(),
  updated_by    text,
  updated_at    timestamptz not null default now()
);
create index if not exists articles_updated on public.articles (updated_at desc);

-- what happened to each article, newest last: sent for review, approved, changes asked, published
create table if not exists public.article_events (
  id         bigint generated always as identity primary key,
  article_id uuid not null references public.articles (id) on delete cascade,
  at         timestamptz not null default now(),
  actor      text,
  action     text not null,
  note       text
);
create index if not exists article_events_article on public.article_events (article_id, at);

-- ── The rules ───────────────────────────────────────────────────────────────────────────────
create or replace function public.articles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me       text := public.current_email();
  -- the website's server, or an admin running SQL in the Supabase editor
  server   boolean := coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres';
  approver boolean := public.can_approve_insights();
  changed  boolean;
begin
  if tg_op = 'INSERT' then
    if not server then
      new.status := 'draft';
      new.live := null; new.published_at := null;
      new.review_note := null; new.reviewed_by := null; new.reviewed_at := null;
      new.submitted_by := null; new.submitted_at := null;
    end if;
    new.created_by := coalesce(me, new.created_by);
    new.updated_by := coalesce(me, new.updated_by);
    new.preview_token := gen_random_uuid();
    return new;
  end if;

  new.updated_at := now();
  new.updated_by := coalesce(me, new.updated_by);
  new.created_by := old.created_by; new.created_at := old.created_at;
  new.preview_token := old.preview_token;

  -- only the server (api/insights.js) puts an article on the site or takes it off
  if not server then
    new.live := old.live; new.published_at := old.published_at;
  end if;
  -- the web address can't change once people may have the link
  if new.slug is distinct from old.slug and old.live is not null then
    raise exception 'This is live, so its web address can''t change';
  end if;
  -- articles live at /insights and news at /news, so a live piece can't switch between them
  if old.live is not null and coalesce(new.doc->>'type', 'article') <> coalesce(old.doc->>'type', 'article') then
    raise exception 'This is live, so it can''t switch between article and news';
  end if;

  if server then return new; end if;

  changed := new.doc is distinct from old.doc or new.slug is distinct from old.slug;

  if new.status is distinct from old.status then
    if new.status in ('approved', 'changes') then
      if not approver then raise exception 'Only Mary can approve articles or ask for changes'; end if;
      if old.status <> 'review' and new.status = 'changes' then raise exception 'Only an article waiting for review can be sent back'; end if;
      new.reviewed_by := me; new.reviewed_at := now();
      if new.status = 'approved' then new.review_note := null; end if;
    elsif new.status = 'review' then
      if old.status not in ('draft', 'changes') then raise exception 'This article is already % ', old.status; end if;
      new.submitted_by := me; new.submitted_at := now();
      new.review_note := null;
    elsif new.status = 'draft' then
      null; -- taking it back to work on it
    end if;
  elsif changed and old.status = 'approved' and not approver then
    -- edits after approval need approving again
    new.status := 'draft';
  end if;
  return new;
end $$;
drop trigger if exists articles_guard on public.articles;
create trigger articles_guard before insert or update on public.articles
  for each row execute function public.articles_guard();

-- log every change of status, so the history panel can show who did what
create or replace function public.articles_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into public.article_events (article_id, actor, action, note)
    values (new.id, coalesce(public.current_email(), new.updated_by), new.status,
            case when new.status = 'changes' then new.review_note end);
  end if;
  return new;
end $$;
drop trigger if exists articles_log on public.articles;
create trigger articles_log after update on public.articles
  for each row execute function public.articles_log();

-- table access (the policies below then decide which rows); the public site reads only through the functions
revoke all on public.articles, public.article_events from anon;
grant select, insert, update, delete on public.articles to authenticated;
grant select on public.article_events to authenticated;
grant select, insert, update, delete on public.articles, public.article_events to service_role;

alter table public.articles enable row level security;
alter table public.article_events enable row level security;

drop policy if exists "articles: team reads" on public.articles;
drop policy if exists "articles: writers add" on public.articles;
drop policy if exists "articles: writers edit" on public.articles;
drop policy if exists "articles: writers delete drafts" on public.articles;
create policy "articles: team reads" on public.articles for select to authenticated using (public.can_write_insights());
create policy "articles: writers add" on public.articles for insert to authenticated with check (public.can_write_insights());
create policy "articles: writers edit" on public.articles for update to authenticated using (public.can_write_insights()) with check (public.can_write_insights());
-- a live article has to be taken off the site before it can be deleted
create policy "articles: writers delete drafts" on public.articles for delete to authenticated using (public.can_write_insights() and live is null);

drop policy if exists "article events: team reads" on public.article_events;
create policy "article events: team reads" on public.article_events for select to authenticated using (public.can_write_insights());

-- ── What the public website can read ────────────────────────────────────────────────────────
-- the published articles, newest first (the build reads these to write the pages)
create or replace function public.published_articles() returns table (slug text, doc jsonb, published_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.slug, a.live, a.published_at from public.articles a
  where a.live is not null and coalesce(a.live->>'type', 'article') <> 'news' order by a.published_at desc
$$;
-- the published news stories, by the date on the story (supabase/news.sql added these)
create or replace function public.published_news() returns table (slug text, doc jsonb, published_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.slug, a.live, a.published_at from public.articles a
  where a.live is not null and a.live->>'type' = 'news' order by a.live->>'date' desc, a.published_at desc
$$;
-- one article's working copy, for whoever has its private preview link
create or replace function public.article_preview(token uuid) returns table (slug text, doc jsonb, status text, live boolean)
language sql stable security definer set search_path = public as $$
  select a.slug, a.doc, a.status, a.live is not null from public.articles a where a.preview_token = token
$$;
revoke all on function public.published_articles() from public;
revoke all on function public.published_news() from public;
revoke all on function public.article_preview(uuid) from public;
grant execute on function public.published_articles() to anon, authenticated;
grant execute on function public.published_news() to anon, authenticated;
grant execute on function public.article_preview(uuid) to anon, authenticated;

-- ── Pictures: covers and in-article images, public so the website can show them ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('insights', 'insights', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 8388608, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "insights images: writers upload" on storage.objects;
drop policy if exists "insights images: writers replace" on storage.objects;
drop policy if exists "insights images: writers remove" on storage.objects;
create policy "insights images: writers upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'insights' and public.can_write_insights());
create policy "insights images: writers replace" on storage.objects for update to authenticated
  using (bucket_id = 'insights' and public.can_write_insights());
create policy "insights images: writers remove" on storage.objects for delete to authenticated
  using (bucket_id = 'insights' and public.can_write_insights());

-- signed-in users edit rows only through the policies above; truncate would skip them
revoke truncate, trigger, references on public.articles, public.article_events from authenticated;
