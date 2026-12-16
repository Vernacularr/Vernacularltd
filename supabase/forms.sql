-- Forms: campaign sign-up pages like vernacularltd.com/13th-month, built and edited in /team
-- (Content, Links, Forms). Each form has its own address. The page reads the published copy
-- straight from here, so a publish shows on the live page at once, with no site rebuild.
-- Answers go to the enquiries table through api/enquiry.js, like every other form on the site.
-- Run in the Supabase SQL editor after links.sql. Safe to re-run.
--
-- Who can edit: the same people as the links page ("Edits links" under Team access, and admins).

-- doc: { title, intro, cta, mark, colour, kind, campaign, open, closedNote,
--        side: { heading, body, nudgeTitle, nudgeBody }, privacy, done: { title, body },
--        questions: [{ id, type, label, placeholder, required, options: [], other, key }] }
create table if not exists public.form_pages (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  doc          jsonb not null default '{}'::jsonb,
  live         jsonb,
  published_at timestamptz,
  published_by text,
  created_at   timestamptz not null default now(),
  created_by   text,
  updated_at   timestamptz not null default now(),
  updated_by   text
);

-- addresses the site already uses, which a form can't take
create or replace function public.form_slug_ok(s text) returns boolean
language sql immutable as $$
  select s ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(s) between 2 and 60
    and s not in ('about', 'what-we-do', 'work', 'insights', 'news', 'contact', 'for-brands', 'for-agencies',
                  'for-creators', 'privacy', 'team', 'links', 'api', 'img', 'assets', 'fonts', 'creators', 'forms', 'index')
$$;

create or replace function public.form_pages_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.form_slug_ok(new.slug) then
    raise exception 'That address can''t be used. Use lowercase letters, numbers and dashes, and not the name of a page the site already has.';
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(public.current_email(), new.updated_by);
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := coalesce(public.current_email(), new.created_by, 'setup');
    if new.live is not null then
      new.published_at := now(); new.published_by := new.created_by;
    end if;
    return new;
  end if;
  -- once a form has been live, its address stays, so links already shared keep working
  if new.slug is distinct from old.slug and old.published_at is not null then
    raise exception 'This form has been published, so its address can''t change.';
  end if;
  if new.live is distinct from old.live then
    if new.live is not null and new.live is distinct from new.doc then
      raise exception 'Only the edited copy can be published.';
    end if;
    if new.live is not null and jsonb_array_length(coalesce(new.live -> 'questions', '[]'::jsonb)) = 0 then
      raise exception 'Add at least one question before publishing.';
    end if;
    new.published_at := now();
    new.published_by := coalesce(public.current_email(), new.published_by);
  else
    new.published_at := old.published_at; new.published_by := old.published_by;
  end if;
  new.created_at := old.created_at; new.created_by := old.created_by;
  return new;
end $$;
drop trigger if exists form_pages_guard on public.form_pages;
create trigger form_pages_guard before insert or update on public.form_pages
  for each row execute function public.form_pages_guard();

alter table public.form_pages enable row level security;
drop policy if exists "forms: editors read" on public.form_pages;
drop policy if exists "forms: editors add" on public.form_pages;
drop policy if exists "forms: editors edit" on public.form_pages;
drop policy if exists "forms: editors delete" on public.form_pages;
create policy "forms: editors read"   on public.form_pages for select to authenticated using (public.can_edit_links());
create policy "forms: editors add"    on public.form_pages for insert to authenticated with check (public.can_edit_links());
create policy "forms: editors edit"   on public.form_pages for update to authenticated using (public.can_edit_links()) with check (public.can_edit_links());
create policy "forms: editors delete" on public.form_pages for delete to authenticated using (public.can_edit_links());
revoke all on public.form_pages from anon;
grant select, insert, update, delete on public.form_pages to authenticated;
grant select, insert, update, delete on public.form_pages to service_role;
revoke truncate, trigger, references on public.form_pages from authenticated;

-- ── What the website reads ──────────────────────────────────────────────────────────────────
create or replace function public.form_live(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select live from public.form_pages where slug = lower(p_slug) and live is not null
$$;
revoke all on function public.form_live(text) from public;
grant execute on function public.form_live(text) to anon, authenticated;

-- ── Starting content: the 13th Month form (was on Youform) ──────────────────────────────────
insert into public.form_pages (slug, doc, live, created_by)
select '13th-month', d, d, 'setup' from (select $seed${
  "title": "Claim Your 13th Month.",
  "intro": "We're inviting selected creators to take part in the 13th Month challenge. Share your details and creator profile so our team can follow up with the next steps.",
  "cta": "Let's Begin",
  "mark": "13",
  "colour": "purple",
  "kind": "creator",
  "campaign": "13th Month challenge",
  "open": true,
  "closedNote": "Applications for the 13th Month challenge are closed. Thanks for your interest.",
  "side": {
    "heading": "Tell Us About You.",
    "body": "It takes about two minutes. We'll read every answer and reach out to the creators we pick with the next steps.",
    "nudgeTitle": "Selected creators only.",
    "nudgeBody": "If this link was shared with you, you're already on our list. Tell us how you'd make the challenge your own."
  },
  "privacy": "We only use these details for the 13th Month challenge.",
  "done": {
    "title": "You're In. Thanks For Applying.",
    "body": "We've got your answers for the 13th Month challenge. Our team will review them and reach out to selected creators with the next steps."
  },
  "questions": [
    { "id": "q1", "type": "short", "label": "Your Name", "placeholder": "Your full name", "required": true, "key": "name" },
    { "id": "q2", "type": "email", "label": "Email Address", "placeholder": "you@example.com", "required": true, "key": "email" },
    { "id": "q3", "type": "phone", "label": "Phone or WhatsApp Number", "placeholder": "+234", "required": false, "key": "phone" },
    { "id": "q4", "type": "link", "label": "Main Social Media Profile Link", "placeholder": "https://", "required": true, "key": "handle" },
    { "id": "q5", "type": "many", "label": "Which Platforms Do You Actively Create On?", "required": true, "options": ["Instagram", "TikTok", "YouTube", "Facebook", "X / Twitter"], "other": true, "key": "platform" },
    { "id": "q6", "type": "dropdown", "label": "What Kind of Content Do You Create?", "required": true, "options": ["Lifestyle", "Fashion and beauty", "Food and beverage", "Travel", "Music and entertainment", "Fitness and wellness", "Business and education", "Comedy", "Other"], "key": "content_type" },
    { "id": "q7", "type": "short", "label": "Approximate Follower Count", "placeholder": "For example: 25,000 followers", "required": true, "key": "followers" },
    { "id": "q8", "type": "long", "label": "Why Would You Like To Join Vernacular's 13th Month Challenge?", "placeholder": "Tell us what makes this challenge exciting for you.", "required": true },
    { "id": "q9", "type": "long", "label": "How Would You Bring The 13th Month Challenge To Life?", "placeholder": "Share your creative idea or concept.", "required": true },
    { "id": "q10", "type": "one", "label": "Are You Available To Take Part If Selected?", "required": true, "options": ["Yes, I'm available", "I'd like to discuss the timing"] },
    { "id": "q11", "type": "agree", "label": "I agree that Vernacular may contact me about this challenge.", "required": true }
  ]
}$seed$::jsonb as d) s
on conflict (slug) do nothing;

select slug, published_at, jsonb_array_length(live -> 'questions') as questions from public.form_pages;
