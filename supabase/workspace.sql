-- Team workspace (/team?view=workspace): groups, messages, status, online history, Activity,
-- "can't reach", Holler calls, alerts and emails.
-- Run in the Supabase SQL editor after schema.sql, team-access.sql and line-managers.sql. Safe to re-run.
--
-- The browser can't touch any of these tables. Everything goes through the ws_ functions below, and
-- each one checks who is asking. People are identified by email, as everywhere else in /team.
--   * Only people ticked "Workspace" under Team access can open it. It starts off for everyone, admins included.
--   * Line managers (Team access) create, edit, close and reopen groups, and mark messages urgent.
--   * Admins (Team access) are the app admin: they see the whole team's online history and choose who else can.

-- ── Who can open it ─────────────────────────────────────────────────────────────────────────
alter table public.team_access add column if not exists can_workspace boolean not null default false;
alter table public.team_access add column if not exists can_all_tasks boolean not null default false;
alter table public.team_access add column if not exists ws_spaces text[] not null default '{}';
alter table public.team_access alter column ws_spaces set default '{}';
create or replace view public.ws_team as select email, is_admin, is_line_manager, can_all_tasks, ws_spaces from public.team_access where can_workspace;
revoke all on public.ws_team from anon, authenticated;

-- ── Tables ──────────────────────────────────────────────────────────────────────────────────
create table if not exists public.ws_people (
  email      text primary key check (email = lower(email)),
  n          bigint generated always as identity,   -- picks their colour
  name       text not null check (length(name) between 1 and 60),
  job        text not null default '' check (length(job) <= 60),
  phone      text not null default '' check (length(phone) <= 24),
  about      text not null default '' check (length(about) <= 80),
  photo      text check (photo is null or ((photo like 'data:image/jpeg;base64,%' or photo like 'data:image/webp;base64,%') and length(photo) < 260000)),
  status     text not null default 'off' check (status in ('in', 'busy', 'brk', 'off')),
  site       boolean not null default false,
  since      timestamptz,          -- when this status started
  day_start  timestamptz,          -- when they first marked themselves in today
  back       text,                 -- "11:30" or "Not today", after a can't-reach answer
  back_at    timestamptz,
  leave_from date,
  leave_to   date,
  active_at  timestamptz           -- last time the app was open in front of them
);
alter table public.ws_people drop constraint if exists ws_people_photo_check;
alter table public.ws_people add constraint ws_people_photo_check
  check (photo is null or ((photo like 'data:image/jpeg;base64,%' or photo like 'data:image/webp;base64,%') and length(photo) < 260000));

create table if not exists public.ws_groups (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('project', 'team', 'dm', 'holler')),
  auto       text unique check (auto in ('all', 'managers')),  -- General and Line managers keep their own members
  dm_key     text unique,
  name       text not null default '' check (length(name) <= 60),
  client     text not null default '' check (length(client) <= 40),
  services   text[] not null default '{}',
  about      text not null default '' check (length(about) <= 500),
  created_by text,
  created_at timestamptz not null default now(),
  closed_by  text,
  closed_at  timestamptz
);
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.ws_groups'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%' loop
    execute format('alter table public.ws_groups drop constraint if exists %I', c.conname);
  end loop;
  alter table public.ws_groups add constraint ws_groups_kind_check check (kind in ('project', 'team', 'dm', 'holler'));
end $$;
alter table public.ws_groups add column if not exists stage text not null default 'in_progress' check (stage in ('idea','planning','in_progress','pending','completed','archived'));
alter table public.ws_groups add column if not exists project_lead text;
alter table public.ws_groups add column if not exists manager_assigned text;
alter table public.ws_groups add column if not exists managers_assigned text[] not null default '{}';
update public.ws_groups set managers_assigned = array[manager_assigned] where manager_assigned is not null and cardinality(managers_assigned) = 0;
alter table public.ws_groups add column if not exists timeline_start date;
alter table public.ws_groups add column if not exists timeline_end date;
alter table public.ws_groups add column if not exists template text check (template is null or template in ('chorus','smm','brand'));
alter table public.ws_groups add column if not exists studio_checklist jsonb not null default '[]'::jsonb;
alter table public.ws_groups add column if not exists studio_info text not null default '';
alter table public.ws_groups add column if not exists studio_agendas text not null default '';

create table if not exists public.ws_members (
  group_id  uuid not null references public.ws_groups (id) on delete cascade,
  email     text not null references public.ws_people (email),
  role      text check (role is null or length(role) between 1 and 40),   -- null: has not chosen one yet
  added_by  text,
  added_at  timestamptz not null default now(),
  last_read timestamptz not null default now(),
  opened    boolean not null default false,
  primary key (group_id, email)
);
create index if not exists ws_members_email_idx on public.ws_members (email);
alter table public.ws_members add column if not exists last_digest_at timestamptz;

create table if not exists public.ws_messages (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.ws_groups (id) on delete cascade,
  parent_id  uuid references public.ws_messages (id) on delete cascade,
  author     text not null,
  kind       text not null default 'message' check (kind in ('message', 'event')),
  body       text not null default '' check (length(body) <= 8000),  -- tags are kept as @[email]
  files      jsonb not null default '[]'::jsonb,
  urgent     boolean not null default false,
  mentions   text[] not null default '{}',
  everyone   boolean not null default false,
  plain      text not null default '',                               -- for searching: no accents, lower case
  deleted    boolean not null default false,
  edited_at  timestamptz,
  reply_to   uuid references public.ws_messages (id) on delete set null,
  forward_meta jsonb,
  poll       jsonb,
  pinned_at  timestamptz,
  pinned_by  text,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.ws_messages add column if not exists edited_at timestamptz;
alter table public.ws_messages add column if not exists reply_to uuid references public.ws_messages (id) on delete set null;
alter table public.ws_messages add column if not exists forward_meta jsonb;
alter table public.ws_messages add column if not exists poll jsonb;
alter table public.ws_messages add column if not exists pinned_at timestamptz;
alter table public.ws_messages add column if not exists pinned_by text;
alter table public.ws_messages add column if not exists holler_meta jsonb;
create index if not exists ws_messages_group_idx on public.ws_messages (group_id, created_at desc);
create index if not exists ws_messages_parent_idx on public.ws_messages (parent_id, created_at);
create index if not exists ws_messages_pinned_idx on public.ws_messages (group_id, pinned_at desc) where pinned_at is not null and not deleted;

create table if not exists public.ws_saved_messages (
  email      text not null,
  message_id uuid not null references public.ws_messages (id) on delete cascade,
  note       text not null default '',
  created_at timestamptz not null default now(),
  primary key (email, message_id)
);
create index if not exists ws_saved_messages_email_idx on public.ws_saved_messages (email, created_at desc);

create table if not exists public.ws_scheduled_messages (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.ws_groups (id) on delete cascade,
  parent_id  uuid references public.ws_messages (id) on delete cascade,
  reply_to   uuid references public.ws_messages (id) on delete set null,
  author     text not null,
  body       text not null default '' check (length(body) <= 8000),
  files      jsonb not null default '[]'::jsonb,
  urgent     boolean not null default false,
  send_at    timestamptz not null,
  sent_at    timestamptz,
  cancelled  boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ws_scheduled_messages_due_idx on public.ws_scheduled_messages (send_at) where sent_at is null and not cancelled;

create table if not exists public.ws_chat_bookmarks (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.ws_groups (id) on delete cascade,
  title      text not null check (length(trim(title)) between 1 and 80),
  url        text not null check (url ~ '^https?://|^/'),
  kind       text not null default 'link',
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists ws_chat_bookmarks_group_idx on public.ws_chat_bookmarks (group_id, created_at);

create table if not exists public.ws_forwarded_files (
  file_path    text not null,
  target_group uuid not null references public.ws_groups (id) on delete cascade,
  primary key (file_path, target_group)
);

create table if not exists public.ws_reactions (
  message_id uuid not null references public.ws_messages (id) on delete cascade,
  email text not null, emoji text not null check (length(emoji) between 1 and 16),
  at timestamptz not null default clock_timestamp(),
  primary key (message_id, email, emoji)
);
create table if not exists public.ws_seen (   -- who has opened an urgent message
  message_id uuid not null references public.ws_messages (id) on delete cascade,
  email text not null, at timestamptz not null default now(), primary key (message_id, email)
);
create table if not exists public.ws_done (   -- marked done in Activity
  message_id uuid not null references public.ws_messages (id) on delete cascade,
  email text not null, at timestamptz not null default now(), primary key (message_id, email)
);
create table if not exists public.ws_alerts ( -- who a message had to reach, for the email after 30 minutes
  message_id uuid not null references public.ws_messages (id) on delete cascade,
  email text not null, created_at timestamptz not null default now(), emailed_at timestamptz,
  primary key (message_id, email)
);
create index if not exists ws_alerts_waiting_idx on public.ws_alerts (created_at) where emailed_at is null;

create table if not exists public.ws_reach (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.ws_messages (id) on delete cascade,
  sender text not null, email text not null,
  state text not null default 'asked' check (state in ('asked', 'here', 'said', 'dropped')),
  why text check (length(why) <= 60), back text,
  asked_at timestamptz not null default now(), answered_at timestamptz,
  unique (message_id, email)
);
create table if not exists public.ws_log (    -- every status change, Monday to Friday
  id bigint generated always as identity primary key,
  email text not null, at timestamptz not null default now(),
  status text not null, site boolean not null default false, auto boolean not null default false
);
create index if not exists ws_log_idx on public.ws_log (email, at);
create table if not exists public.ws_leave (
  id bigint generated always as identity primary key,
  email text not null, day_from date not null, day_to date not null, check (day_to >= day_from)
);
create table if not exists public.ws_history_access (email text primary key, added_by text, added_at timestamptz not null default now());

create table if not exists public.ws_holler (
  group_id uuid not null references public.ws_groups (id) on delete cascade,
  email text not null, joined_at timestamptz not null default clock_timestamp(), beat_at timestamptz not null default now(),
  primary key (group_id, email)
);
create table if not exists public.ws_holler_rings (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.ws_groups (id) on delete cascade,
  caller text not null,
  email text not null,
  created_at timestamptz not null default now(),
  emailed_at timestamptz
);
alter table public.ws_holler_rings add column if not exists missed_posted_at timestamptz;
create index if not exists ws_holler_rings_waiting_idx on public.ws_holler_rings (created_at) where emailed_at is null;
create index if not exists ws_holler_rings_missed_idx on public.ws_holler_rings (created_at) where missed_posted_at is null;
create table if not exists public.ws_push (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) < 1000),
  email text not null, keys jsonb not null, added_at timestamptz not null default now()
);
create table if not exists public.ws_tasks (
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid references public.ws_groups (id) on delete set null,
  parent_id        uuid references public.ws_tasks (id) on delete cascade,
  source_msg       uuid references public.ws_messages (id) on delete set null,
  title            text not null check (length(trim(title)) between 1 and 200),
  description      text not null default '' check (length(description) <= 8000),
  status           text not null default 'not_started' check (status in ('not_started','up_next','on_hold','in_progress','in_review','done')),
  priority         text not null default 'medium' check (priority in ('high','medium','low')),
  due_date         date,
  due_time         text check (due_time is null or due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  remind           text not null default 'none' check (remind in ('none','at_time','5m','10m','15m','30m','1h','2h','on_day','1d','2d','1w')),
  completed_at     timestamptz,
  responsible      text[] not null default '{}',
  informed         text[] not null default '{}',
  desk_tags        text[] not null default '{}',
  extension_reason text check (extension_reason is null or extension_reason in ('Client delay','Scope change','Dependency','Owner delay')),
  position         double precision not null default 0,
  plain            text not null default '',
  archived         boolean not null default false,
  created_by       text not null,
  created_at       timestamptz not null default clock_timestamp(),
  updated_at       timestamptz not null default clock_timestamp(),
  updated_by       text not null
);
create index if not exists ws_tasks_group_idx on public.ws_tasks (group_id) where not archived;
create index if not exists ws_tasks_parent_idx on public.ws_tasks (parent_id) where not archived;
create index if not exists ws_tasks_status_idx on public.ws_tasks (status, due_date) where not archived;
alter table public.ws_tasks add column if not exists due_time text check (due_time is null or due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
alter table public.ws_tasks add column if not exists remind text not null default 'none' check (remind in ('none','at_time','5m','10m','15m','30m','1h','2h','on_day','1d','2d','1w'));
alter table public.ws_tasks add column if not exists calendar_event_id text;
create table if not exists public.ws_task_due_log (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.ws_tasks (id) on delete cascade,
  old_due    date,
  new_due    date not null,
  reason     text,
  changed_by text not null,
  changed_at timestamptz not null default now()
);
create index if not exists ws_task_due_log_task_idx on public.ws_task_due_log (task_id, changed_at desc);
create table if not exists public.ws_task_comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.ws_tasks (id) on delete cascade,
  author     text not null,
  body       text not null check (length(body) between 1 and 4000),
  mentions   text[] not null default '{}',
  edited_at  timestamptz,
  deleted    boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists ws_task_comments_task_idx on public.ws_task_comments (task_id, created_at);
create table if not exists public.ws_task_rules (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(trim(title)) between 1 and 200),
  description  text not null default '' check (length(description) <= 4000),
  group_id     uuid references public.ws_groups (id) on delete set null,
  responsible  text[] not null default '{}',
  informed     text[] not null default '{}',
  desk_tags    text[] not null default '{}',
  priority     text not null default 'medium' check (priority in ('high','medium','low')),
  cadence      text not null default 'weekly' check (cadence in ('daily','weekdays','weekly','monthly')),
  day_of_week  int not null default 1 check (day_of_week between 1 and 7),
  day_of_month int not null default 1 check (day_of_month between 1 and 28),
  hour_lagos   int not null default 9 check (hour_lagos between 0 and 23),
  due_offset   int not null default 0 check (due_offset between 0 and 30),
  active       boolean not null default true,
  last_run_at  timestamptz,
  created_by   text not null,
  created_at   timestamptz not null default now()
);
create table if not exists public.ws_reminders (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid references public.ws_tasks (id) on delete cascade,
  comment_id uuid references public.ws_task_comments (id) on delete cascade,
  group_id   uuid references public.ws_groups (id) on delete cascade,
  message_id uuid references public.ws_messages (id) on delete cascade,
  kind       text not null default 'due' check (kind in ('due','comment','message')),
  recipient  text not null,
  created_by text not null,
  remind_at  timestamptz not null,
  label      text not null default '' check (length(label) <= 120),
  note       text not null default '' check (length(note) <= 500),
  sent_at    timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.ws_reminders alter column task_id drop not null;
alter table public.ws_reminders add column if not exists group_id uuid references public.ws_groups (id) on delete cascade;
alter table public.ws_reminders add column if not exists message_id uuid references public.ws_messages (id) on delete cascade;
alter table public.ws_reminders add column if not exists target_type text;
alter table public.ws_reminders add column if not exists target_id text;
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.ws_reminders'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%' loop
    execute format('alter table public.ws_reminders drop constraint if exists %I', c.conname);
  end loop;
  alter table public.ws_reminders add constraint ws_reminders_kind_check check (kind in ('due','comment','message','note'));
end $$;
create index if not exists ws_reminders_due_idx on public.ws_reminders (remind_at) where sent_at is null;
create index if not exists ws_reminders_task_idx on public.ws_reminders (task_id, remind_at);
create index if not exists ws_reminders_msg_idx on public.ws_reminders (message_id, remind_at) where message_id is not null;
create index if not exists ws_reminders_rec_idx on public.ws_reminders (recipient, remind_at) where sent_at is null;
create table if not exists public.ws_deliverables (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null references public.ws_groups (id) on delete cascade,
  assigned       text[] not null default '{}',
  subject        text not null check (length(trim(subject)) between 1 and 200),
  deliverable    text not null default '' check (length(deliverable) <= 500),
  latest_update  text not null default '' check (length(latest_update) <= 1000),
  next_steps     text not null default '' check (length(next_steps) <= 500),
  deadline       date,
  content_status text not null default 'not_started' check (content_status in ('not_started','briefed','in_production','editing','ready','posted','on_hold')),
  approval_stage text not null default 'not_submitted' check (approval_stage in ('not_submitted','internal_review','client_review','revisions','approved')),
  live           boolean not null default false,
  live_url       text not null default '' check (length(live_url) <= 500),
  position       double precision not null default 0,
  archived       boolean not null default false,
  created_by     text not null,
  created_at     timestamptz not null default clock_timestamp(),
  updated_at     timestamptz not null default clock_timestamp(),
  updated_by     text not null
);
create index if not exists ws_deliverables_group_idx on public.ws_deliverables (group_id, position) where not archived;
create table if not exists public.ws_pages (
  id           uuid primary key default gen_random_uuid(),
  parent_id    uuid references public.ws_pages (id) on delete cascade,
  group_id     uuid references public.ws_groups (id) on delete set null,
  scope        text not null default 'playbook',
  title        text not null default 'Untitled' check (length(title) <= 200),
  icon         text not null default '' check (length(icon) <= 24),
  content_html text not null default '',
  ydoc_b64     text not null default '',
  plain        text not null default '',
  meeting_date date,
  attendees    text[] not null default '{}',
  pinned       boolean not null default false,
  position     double precision not null default 0,
  archived     boolean not null default false,
  created_by   text not null,
  created_at   timestamptz not null default clock_timestamp(),
  updated_at   timestamptz not null default clock_timestamp(),
  updated_by   text not null
);
alter table public.ws_pages drop constraint if exists ws_pages_scope_check;
alter table public.ws_pages add constraint ws_pages_scope_check
  check (scope ~ '^[a-z0-9][a-z0-9_-]{0,39}$');
create table if not exists public.ws_spaces (
  id          text primary key check (id ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  label       text not null check (length(trim(label)) between 1 and 80),
  description text not null default '' check (length(description) <= 240),
  accent      text not null default '#F75115' check (length(accent) <= 20),
  icon        text not null default 'file-text' check (length(icon) <= 40),
  kind        text not null default 'docs' check (kind in ('projects','all_tasks','docs')),
  doc_scope   text,
  core        boolean not null default false,
  position    int not null default 100,
  created_by  text,
  created_at  timestamptz not null default clock_timestamp()
);
insert into public.ws_spaces (id, label, description, accent, icon, kind, doc_scope, core, position) values
  ('projects',  'Projects & Deliverables', 'Client project pages, studio checklists, tasks & influencer deliverables', '#F75115', 'briefcase',        'projects',  null,        true,  10),
  ('all_tasks', 'All Tasks & Automations', 'Company-wide task sheet, deadline accountability & recurring rules',     '#171715', 'check-square',     'all_tasks', null,        true,  20),
  ('playbook',  'Playbook',                'SOPs, templates, handbooks & company operating manuals',                 '#025BE0', 'file-text',        'docs',      'playbook',  false, 30),
  ('meetings',  'Meeting Notes',           'Agendas, attendees & two-way synced action points',                      '#07A11C', 'users-three',      'docs',      'meeting',   false, 40),
  ('news',      'Daily News',              'Morning marketing briefings & cultural industry signals',                '#FDC319', 'bell',             'docs',      'news',      false, 50),
  ('hr',        'HR',                      'People ops, onboarding, leave policies & employee records',              '#925CF8', 'users-three',      'docs',      'hr',        false, 60),
  ('legal',     'Legal',                   'Contracts, NDAs, compliance & client agreements',                        '#45433F', 'lock-simple',      'docs',      'legal',     false, 65),
  ('ideas',     'Stupid Ideas',            'Wild creative pitches, experiments & moonshots',                         '#F75115', 'smiley',           'docs',      'ideas',     false, 70),
  ('trends',    'Trend Spotting',          'Cultural moments, viral formats & platform shifts',                      '#10D1EB', 'magnifying-glass', 'docs',      'trends',    false, 80),
  ('resources', 'Resources',               'Brand assets, creator tools & onboarding guides',                        '#171715', 'link',             'docs',      'resources', false, 90),
  ('shared',    'Shared Docs & Notes',     'Collaborative working docs & your private scratchpad',                   '#45433F', 'file-text',        'docs',      'shared',    false, 100)
on conflict (id) do nothing;
delete from public.ws_spaces where id = 'hr_legal';
update public.ws_pages set scope = 'hr' where scope = 'hr_legal';
update public.team_access
  set ws_spaces = (
    select coalesce(array_agg(distinct s), '{}')
    from unnest(array_remove(ws_spaces, 'hr_legal') || array['hr','legal']) s
  )
  where 'hr_legal' = any (ws_spaces);
alter table public.ws_pages add column if not exists kind text not null default 'page';
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.ws_pages'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%' loop
    execute format('alter table public.ws_pages drop constraint if exists %I', c.conname);
  end loop;
  alter table public.ws_pages add constraint ws_pages_kind_check check (kind in ('page','database','file','link'));
end $$;
alter table public.ws_pages add column if not exists db_schema jsonb not null default '[]'::jsonb;
alter table public.ws_pages add column if not exists db_views jsonb not null default '[]'::jsonb;
alter table public.ws_pages add column if not exists db_props jsonb not null default '{}'::jsonb;
-- notes saved from a call: only the people in that chat, or who were on the call, can open them
alter table public.ws_pages add column if not exists chat_id uuid;
create index if not exists ws_pages_scope_idx on public.ws_pages (scope, parent_id) where not archived;
create index if not exists ws_pages_group_idx on public.ws_pages (group_id) where not archived;
alter table public.ws_tasks add column if not exists meeting_id uuid references public.ws_pages (id) on delete set null;
create table if not exists public.ws_page_comments (
  id         uuid primary key default gen_random_uuid(),
  page_id    uuid not null references public.ws_pages (id) on delete cascade,
  author     text not null,
  body       text not null check (length(body) between 1 and 4000),
  mentions   text[] not null default '{}',
  deleted    boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists ws_page_comments_page_idx on public.ws_page_comments (page_id, created_at);
create table if not exists public.ws_inline_comments (
  id          uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('page','project','hq','goal')),
  target_id   text not null,
  anchor_id   text not null default '' check (length(anchor_id) <= 120),
  anchor_kind text not null default 'text' check (anchor_kind in ('text','checklist','section')),
  quote       text not null default '' check (length(quote) <= 400),
  parent_id   uuid references public.ws_inline_comments (id) on delete cascade,
  author      text not null,
  body        text not null check (length(body) between 1 and 4000),
  mentions    text[] not null default '{}',
  resolved_at timestamptz,
  resolved_by text,
  deleted     boolean not null default false,
  created_at  timestamptz not null default clock_timestamp()
);
alter table public.ws_inline_comments drop constraint if exists ws_inline_comments_target_type_check;
alter table public.ws_inline_comments add constraint ws_inline_comments_target_type_check
  check (target_type in ('page','project','hq','goal','task','message'));
create index if not exists ws_inline_comments_tgt_idx on public.ws_inline_comments (target_type, target_id, created_at) where not deleted;
create index if not exists ws_inline_comments_anc_idx on public.ws_inline_comments (target_type, target_id, anchor_id) where not deleted;

create table if not exists public.ws_goals (
  id                uuid primary key default gen_random_uuid(),
  kind              text not null check (kind in ('company','assigned','personal')),
  cycle             text not null default '2027' check (length(trim(cycle)) between 1 and 20),
  title             text not null check (length(trim(title)) between 1 and 200),
  description       text not null default '' check (length(description) <= 6000),
  owner_email       text not null,
  assigned_by       text,
  parent_goal_id    uuid references public.ws_goals (id) on delete set null,
  status            text not null default 'on_track' check (status in ('not_started','on_track','at_risk','behind','achieved')),
  metric_type       text not null default 'percent' check (metric_type in ('percent','number','currency','milestone')),
  start_value       numeric not null default 0,
  target_value      numeric not null default 100,
  current_value     numeric not null default 0,
  unit              text not null default '%' check (length(unit) <= 24),
  due_date          date,
  cadence           text not null default 'monthly' check (cadence in ('weekly','biweekly','monthly','quarterly','none')),
  milestones        jsonb not null default '[]'::jsonb,
  last_checkin_at   timestamptz,
  next_checkin_date date,
  archived          boolean not null default false,
  created_by        text not null,
  created_at        timestamptz not null default clock_timestamp(),
  updated_by        text,
  updated_at        timestamptz not null default clock_timestamp()
);
create index if not exists ws_goals_cycle_idx on public.ws_goals (cycle, kind, created_at desc) where not archived;
create index if not exists ws_goals_owner_idx on public.ws_goals (owner_email, kind) where not archived;
create index if not exists ws_goals_parent_idx on public.ws_goals (parent_goal_id) where not archived and parent_goal_id is not null;

create table if not exists public.ws_goal_checkins (
  id         uuid primary key default gen_random_uuid(),
  goal_id    uuid not null references public.ws_goals (id) on delete cascade,
  author     text not null,
  status     text not null check (status in ('not_started','on_track','at_risk','behind','achieved')),
  prev_value numeric not null default 0,
  new_value  numeric not null default 0,
  note       text not null default '' check (length(note) <= 4000),
  mentions   text[] not null default '{}',
  deleted    boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists ws_goal_checkins_goal_idx on public.ws_goal_checkins (goal_id, created_at desc) where not deleted;

-- Unseen @mention alerts across the entire Workspace: live notification immediately,
-- and automatic branded email fallback if still unseen after 5 minutes.
create table if not exists public.ws_mention_alerts (
  id          uuid primary key default gen_random_uuid(),
  recipient   text not null,
  sender      text not null,
  target_type text not null default 'general' check (target_type in ('chat','message','task','page','project','hq','goal','general')),
  target_id   text not null default '',
  group_id    uuid references public.ws_groups (id) on delete set null,
  title       text not null default '' check (length(title) <= 200),
  quote       text not null default '' check (length(quote) <= 240),
  body        text not null default '' check (length(body) <= 500),
  created_at  timestamptz not null default clock_timestamp(),
  seen_at     timestamptz,
  emailed_at  timestamptz
);
create index if not exists ws_mention_alerts_wait_idx on public.ws_mention_alerts (created_at) where seen_at is null and emailed_at is null;
create index if not exists ws_mention_alerts_rec_idx on public.ws_mention_alerts (recipient, target_type, target_id) where seen_at is null;

-- Scheduled Hollers (Google Meet-style calls scheduled ahead of time or instant links)
create table if not exists public.ws_scheduled_hollers (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,
  group_id          uuid references public.ws_groups (id) on delete set null,
  title             text not null check (length(trim(title)) between 1 and 140),
  notes             text not null default '' check (length(notes) <= 2000),
  starts_at         timestamptz not null,
  duration_mins     int not null default 30 check (duration_mins between 5 and 480),
  invitees          text[] not null default '{}',
  open_to_team      boolean not null default true,
  calendar_event_id text,
  guest_token       text,
  created_by        text not null,
  created_at        timestamptz not null default clock_timestamp(),
  cancelled         boolean not null default false
);
alter table public.ws_scheduled_hollers add column if not exists guest_token text;
create index if not exists ws_scheduled_hollers_start_idx on public.ws_scheduled_hollers (starts_at) where not cancelled;

-- External app integrations & personal live .ics calendar subscription tokens
create table if not exists public.ws_integrations (
  id             uuid primary key default gen_random_uuid(),
  email          text not null,
  provider       text not null check (provider in ('google_calendar','google_drive','gmail','ical_feed','zapier','slack','make','meeting_notes','figma','webhook')),
  status         text not null default 'connected' check (status in ('connected','disconnected','error')),
  account_label  text not null default '',
  scopes         text[] not null default '{}',
  config         jsonb not null default '{}'::jsonb,
  tokens         jsonb not null default '{}'::jsonb,
  calendar_token text unique,
  connected_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (email, provider)
);
create index if not exists ws_integrations_email_idx on public.ws_integrations (email);
create table if not exists public.ws_hq_announcements (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null default 'announcement' check (kind in ('announcement','urgent')),
  title      text not null check (length(trim(title)) between 1 and 200),
  body       text not null default '' check (length(body) <= 2000),
  active     boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.ws_hq_settings (
  id              int primary key default 1 check (id = 1),
  tagline         text not null default 'We help brands be believed, not just seen.',
  welcome_title   text not null default 'Welcome to Vernacular.',
  welcome_body    text not null default 'Vernacular is a brand, marketing and studio company in Lagos. We find the language your people already trust and build your brand around it — then we make work that stops the scroll, and move it through the communities who inspired it.',
  contact_email   text not null default 'contact@vernacularltd.com',
  contact_phone   text not null default '',
  contact_address text not null default 'Lagos, Nigeria',
  updated_by      text,
  updated_at      timestamptz not null default now()
);
insert into public.ws_hq_settings (id) values (1) on conflict (id) do nothing;
create table if not exists public.ws_access_requests (
  id           uuid primary key default gen_random_uuid(),
  requester    text not null,
  target_type  text not null check (target_type in ('workspace','space','project')),
  target_key   text not null check (length(trim(target_key)) between 1 and 80),
  target_label text not null default '' check (length(target_label) <= 120),
  note         text not null default '' check (length(note) <= 400),
  status       text not null default 'pending' check (status in ('pending','approved','declined')),
  reviewed_by  text,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default clock_timestamp()
);
create index if not exists ws_access_requests_status_idx on public.ws_access_requests (status, created_at desc);
create index if not exists ws_access_requests_req_idx on public.ws_access_requests (requester, status);
create table if not exists public.ws_automations (
  id          uuid primary key default gen_random_uuid(),
  scope       text not null check (scope in ('tasks','database')),
  target_id   uuid references public.ws_pages (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 140),
  enabled     boolean not null default true,
  trigger_cfg jsonb not null default '{}'::jsonb,
  conditions  jsonb not null default '{"match":"all","rules":[]}'::jsonb,
  actions     jsonb not null default '[]'::jsonb,
  last_run_at timestamptz,
  run_count   int not null default 0,
  created_by  text not null,
  created_at  timestamptz not null default clock_timestamp(),
  updated_at  timestamptz not null default clock_timestamp()
);
-- whose permissions the rule works with: the last person to save it
alter table public.ws_automations add column if not exists run_as text;
create index if not exists ws_automations_scope_idx on public.ws_automations (scope, target_id) where enabled;
create table if not exists public.ws_automation_runs (
  id              uuid primary key default gen_random_uuid(),
  automation_id   uuid not null references public.ws_automations (id) on delete cascade,
  scope           text not null,
  target_id       uuid,
  automation_name text not null,
  status          text not null check (status in ('ok','skipped','error')),
  trigger_label   text not null default '',
  summary         text not null default '',
  details         jsonb not null default '[]'::jsonb,
  ran_at          timestamptz not null default clock_timestamp()
);
create index if not exists ws_automation_runs_idx on public.ws_automation_runs (scope, target_id, ran_at desc);
create index if not exists ws_automation_runs_auto_idx on public.ws_automation_runs (automation_id, ran_at desc);
create table if not exists public.ws_secrets (key text primary key, value text not null); -- only the server reads this
insert into public.ws_secrets values ('job_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict do nothing;
insert into public.ws_secrets values ('api_url', 'https://www.vernacularltd.com/api/workspace') on conflict do nothing;

-- closed to everyone except the functions below and the website's server
do $$ declare t text; begin
  foreach t in array array['ws_people','ws_groups','ws_members','ws_messages','ws_reactions','ws_seen','ws_done','ws_alerts',
                           'ws_reach','ws_log','ws_leave','ws_history_access','ws_holler','ws_holler_rings','ws_push','ws_secrets',
                           'ws_tasks','ws_task_due_log','ws_task_comments','ws_task_rules','ws_reminders','ws_deliverables',
                           'ws_pages','ws_page_comments','ws_inline_comments','ws_spaces','ws_goals','ws_goal_checkins',
                           'ws_mention_alerts','ws_scheduled_hollers','ws_integrations','ws_hq_announcements','ws_hq_settings','ws_access_requests',
                           'ws_automations','ws_automation_runs',
                           'ws_saved_messages','ws_scheduled_messages','ws_chat_bookmarks','ws_forwarded_files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ── Small helpers ───────────────────────────────────────────────────────────────────────────
create or replace function public.ws_ok() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_team() and exists (select 1 from ws_team where email = public.current_email())
$$;
create or replace function public.ws_me() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team() then raise exception 'You are not on the team'; end if;
  if not ws_ok() then raise exception 'You do not have access to the workspace'; end if;
  return public.current_email();
end $$;
create or replace function public.ws_in(p_group uuid, p_email text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select ws_ok() and exists (select 1 from ws_members m join ws_team t on t.email = m.email where m.group_id = p_group and m.email = coalesce(p_email, public.current_email()))
$$;
-- the same, for a file path or channel name that starts with a group's id
create or replace function public.ws_in_text(p text) returns boolean language sql stable security definer set search_path = public as $$
  select case when p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then ws_in(p::uuid) else false end
$$;
-- "Ọjà ńlá" and "oja nla" are the same words to the search
create or replace function public.ws_plain(t text) returns text language sql immutable as $$
  select lower(replace(regexp_replace(normalize(coalesce(t, ''), NFD), '[\u0300-\u036f]', '', 'g'), '’', ''''))
$$;
create or replace function public.ws_today() returns date language sql stable as $$ select (now() at time zone 'Africa/Lagos')::date $$;
create or replace function public.ws_workday(d date) returns boolean language sql immutable as $$ select extract(isodow from d) < 6 $$;
create or replace function public.ws_first(p_email text) returns text language sql stable security definer set search_path = public as $$
  select split_part(coalesce((select name from ws_people where email = p_email), split_part(p_email, '@', 1)), ' ', 1)
$$;
-- a message as a sentence: tags become names
create or replace function public.ws_words(p_body text) returns text
language plpgsql stable security definer set search_path = public as $$
declare r record; t text := p_body;
begin
  for r in select distinct m[1] as e from regexp_matches(p_body, '@\[([^\]\s]+)\]', 'g') m loop
    t := replace(t, '@[' || r.e || ']', '@' || coalesce((select name from ws_people where email = r.e), r.e));
  end loop;
  return t;
end $$;

-- Tells people's open screens that something changed. Each person listens to one private channel of their own.
create or replace function public.ws_tell(p_to text[], p_event text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e text;
begin
  foreach e in array coalesce(p_to, '{}') loop
    begin perform realtime.send(p_data, p_event, 'ws:' || e, true);
    exception when others then raise warning 'ws_tell: %', sqlerrm; end;
  end loop;
end $$;
create or replace function public.ws_members_of(p_group uuid) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(m.email), '{}') from ws_members m join ws_team t on t.email = m.email where m.group_id = p_group
$$;
create or replace function public.ws_everyone() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(email), '{}') from ws_team
$$;
create or replace function public.ws_managers() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(email), '{}') from ws_team where is_line_manager
$$;
create or replace function public.ws_admins() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(email), '{}') from public.team_access where is_admin
$$;

-- Queue unseen @mention alerts for 5-minute automatic email fallback
create or replace function public.ws_queue_mentions(
  p_to text[],
  p_by text,
  p_type text,
  p_target text default '',
  p_group uuid default null,
  p_title text default '',
  p_quote text default '',
  p_body text default ''
) returns void
language plpgsql security definer set search_path = public as $$
declare rec text;
  v_tt text := coalesce(nullif(trim(p_type), ''), 'general');
begin
  if v_tt not in ('chat','message','task','page','project','hq','goal','general') then v_tt := 'general'; end if;
  foreach rec in array coalesce(p_to, '{}') loop
    if rec is not null and rec <> p_by and exists (select 1 from ws_team t where t.email = rec) then
      insert into ws_mention_alerts (recipient, sender, target_type, target_id, group_id, title, quote, body)
      values (
        rec, p_by, v_tt, left(trim(coalesce(p_target, '')), 120), p_group,
        left(trim(coalesce(p_title, '')), 200),
        left(trim(coalesce(p_quote, '')), 240),
        left(trim(coalesce(p_body, '')), 500)
      );
    end if;
  end loop;
end $$;

-- Called when a user picks someone from the universal @ popup (Docs, HQ, Notes, Tasks, Goals)
create or replace function public.ws_mention_ping(
  p_to text,
  p_type text default 'general',
  p_target text default '',
  p_title text default '',
  p_text text default ''
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
  v_to text := lower(trim(coalesce(p_to, '')));
  v_tt text := coalesce(nullif(trim(p_type), ''), 'general');
  v_tid text := left(trim(coalesce(p_target, '')), 120);
  v_title text := left(trim(coalesce(p_title, '')), 200);
  v_text text := left(trim(coalesce(p_text, '')), 400);
  v_group uuid := null;
  al ws_mention_alerts;
begin
  if v_to = '' or v_to = me or not exists (select 1 from ws_team t where t.email = v_to) then
    return null;
  end if;
  if v_tt not in ('chat','message','task','page','project','hq','goal','general') then v_tt := 'general'; end if;
  -- Respect privacy/access on restricted targets before pinging
  if v_tt in ('page','project','hq','goal','task','message') and v_tid <> '' then
    if not ws_inline_ok(v_tt, v_tid, v_to) then return null; end if;
    if v_tt = 'page' then
      select coalesce(nullif(v_title, ''), title, 'Document'), group_id into v_title, v_group from ws_pages where id = v_tid::uuid;
    elsif v_tt = 'project' then
      select coalesce(nullif(v_title, ''), name, 'Project'), id into v_title, v_group from ws_groups where id = v_tid::uuid;
    elsif v_tt = 'goal' then
      select coalesce(nullif(v_title, ''), title, 'Goal') into v_title from ws_goals where id = v_tid::uuid;
    elsif v_tt = 'task' then
      select coalesce(nullif(v_title, ''), title, 'Task') into v_title from ws_tasks where id = v_tid::uuid;
    elsif v_tt = 'hq' then
      v_title := coalesce(nullif(v_title, ''), 'Vernacular HQ');
    end if;
  end if;
  if v_title = '' then v_title := 'Vernacular Workspace'; end if;
  if v_text = '' then v_text := ws_first(me) || ' tagged you in ' || v_title; end if;

  insert into ws_mention_alerts (recipient, sender, target_type, target_id, group_id, title, body)
  values (v_to, me, v_tt, v_tid, v_group, v_title, v_text)
  returning * into al;

  perform ws_tell(array[v_to], 'mention_ping', jsonb_build_object(
    'id', al.id, 'type', al.target_type, 'target', al.target_id, 'g', al.group_id,
    'title', al.title, 'by', me, 'text', left(al.body, 160)));

  return jsonb_build_object('id', al.id, 'to', al.recipient, 'type', al.target_type, 'target', al.target_id, 'at', al.created_at);
end $$;

-- Mark unseen @mention notifications as seen so no email is sent if already viewed in Workspace
create or replace function public.ws_mention_seen(
  p_id uuid default null,
  p_type text default null,
  p_target text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
begin
  if p_id is not null then
    update ws_mention_alerts set seen_at = now() where id = p_id and recipient = me and seen_at is null;
  elsif p_type is not null then
    update ws_mention_alerts set seen_at = now()
    where recipient = me and seen_at is null and target_type = p_type
      and (p_target is null or p_target = '' or target_id = p_target);
  else
    update ws_mention_alerts set seen_at = now() where recipient = me and seen_at is null;
  end if;
end $$;
create or replace function public.ws_all_spaces() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id order by position, created_at), '{}') from ws_spaces
$$;
create or replace function public.ws_space_label(p_space text) returns text language sql stable security definer set search_path = public as $$
  select case
    when p_space = 'workspace' then 'Vernacular Workspace'
    else coalesce((select label from ws_spaces where id = p_space), p_space)
  end
$$;
create or replace function public.ws_has_space(p_space text, p_email text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from ws_team t
    where t.email = coalesce(p_email, public.current_email())
      and (
        t.is_admin
        or (p_space = 'all_tasks' and (t.can_all_tasks or 'all_tasks' = any (t.ws_spaces)))
        or (p_space <> 'all_tasks' and p_space = any (t.ws_spaces))
      )
  )
$$;
create or replace function public.ws_user_spaces(p_email text default null) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when t.is_admin then ws_all_spaces()
      when t.can_all_tasks and not ('all_tasks' = any (t.ws_spaces)) then array_append(t.ws_spaces, 'all_tasks')
      else t.ws_spaces
    end
    from ws_team t where t.email = coalesce(p_email, public.current_email())
  ), '{}')
$$;
-- asks the website's server to send phone alerts or emails; never holds up the message itself
create or replace function public.ws_job(p_body jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(url := (select value from ws_secrets where key = 'api_url'), body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-workspace-key', (select value from ws_secrets where key = 'job_key')));
exception when others then raise warning 'ws_job: %', sqlerrm;
end $$;

-- ── What the browser gets back ──────────────────────────────────────────────────────────────
create or replace function public.ws_person_json(p public.ws_people) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('e', p.email, 'n', p.n, 'name', p.name, 'job', p.job, 'phone', p.phone, 'about', p.about, 'ph', left(md5(p.photo), 10),
    'status', p.status, 'site', p.site, 'since', p.since, 'day', p.day_start, 'back', p.back,
    'leave', case when p.leave_from <= ws_today() and p.leave_to >= ws_today() then p.leave_to end,
    'active', t.email is not null, 'manager', coalesce(t.is_line_manager, false))
  from (select 1) x left join ws_team t on t.email = p.email
$$;
create or replace function public.ws_message_json(m public.ws_messages) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'g', m.group_id, 'p', m.parent_id, 'u', m.author, 'at', m.created_at, 'x', case when m.deleted then '' else m.body end)
    || case when m.kind = 'event' then '{"event":true}'::jsonb else '{}' end
    || case when m.deleted then '{"gone":true}'::jsonb else '{}' end
    || case when m.edited_at is not null and not m.deleted then jsonb_build_object('edited', m.edited_at) else '{}' end
    || case when jsonb_array_length(m.files) > 0 and not m.deleted then jsonb_build_object('files', m.files) else '{}' end
    || case when m.reply_to is not null and not m.deleted then coalesce((
        select jsonb_build_object('reply_to', jsonb_build_object(
          'id', q.id, 'u', q.author, 'x', case when q.deleted then '' else left(q.body, 220) end,
          'gone', q.deleted, 'files_n', case when q.deleted then 0 else jsonb_array_length(q.files) end))
        from ws_messages q where q.id = m.reply_to), '{}') else '{}' end
    || case when m.forward_meta is not null and not m.deleted then jsonb_build_object('fwd', m.forward_meta) else '{}' end
    || case when m.poll is not null and not m.deleted then jsonb_build_object('poll', m.poll) else '{}' end
    || case when m.pinned_at is not null and not m.deleted then jsonb_build_object('pinned', jsonb_build_object('at', m.pinned_at, 'by', m.pinned_by)) else '{}' end
    || case when m.holler_meta is not null and not m.deleted then jsonb_build_object('holler', m.holler_meta) else '{}' end
    || case when m.urgent then jsonb_build_object('urgent', true, 'seen', coalesce((select jsonb_agg(s.email) from ws_seen s where s.message_id = m.id), '[]')) else '{}' end
    || coalesce((select jsonb_build_object('r', jsonb_agg(jsonb_build_array(q.emoji, q.who) order by q.first))
        from (select emoji, jsonb_agg(email order by at) who, min(at) first from ws_reactions where message_id = m.id group by emoji) q having count(*) > 0), '{}')
$$;
create or replace function public.ws_with_thread(m public.ws_messages) returns jsonb
language sql stable security definer set search_path = public as $$
  select ws_message_json(m) || coalesce((select jsonb_build_object('thr', jsonb_agg(ws_message_json(c) order by c.created_at))
    from ws_messages c where c.parent_id = m.id and not c.deleted having count(*) > 0), '{}')
$$;
create or replace function public.ws_group_json(g public.ws_groups, p_me text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', g.id, 'kind', g.kind, 'auto', g.auto, 'name', g.name, 'client', g.client, 'services', to_jsonb(g.services),
    'about', g.about, 'by', g.created_by, 'at', g.created_at,
    'stage', g.stage, 'lead', g.project_lead, 'mgr', g.manager_assigned,
    'mgrs', to_jsonb(case when cardinality(g.managers_assigned) > 0 then g.managers_assigned when g.manager_assigned is not null then array[g.manager_assigned] else '{}'::text[] end),
    'start', g.timeline_start, 'end', g.timeline_end, 'tpl', g.template,
    'checks', g.studio_checklist, 'info', g.studio_info, 'agendas', g.studio_agendas,
    'open_tasks', case when g.kind = 'project' then (select count(*)::int from ws_tasks t where t.group_id = g.id and t.parent_id is null and not t.archived and t.status <> 'done') else 0 end,
    'deliv_open', case when g.kind = 'project' then (select count(*)::int from ws_deliverables d where d.group_id = g.id and not d.archived and not d.live) else 0 end,
    'deliv_live', case when g.kind = 'project' then (select count(*)::int from ws_deliverables d where d.group_id = g.id and not d.archived and d.live) else 0 end,
    'closed', case when g.closed_at is not null then jsonb_build_object('by', g.closed_by, 'at', g.closed_at) end,
    'who', (select jsonb_agg(jsonb_build_object('e', m.email, 'role', m.role) order by m.added_at, m.email) from ws_members m
            where m.group_id = g.id and (g.kind = 'dm' or exists (select 1 from ws_team t where t.email = m.email))),
    'opened', me.opened, 'read', me.last_read,
    'other_read', case when g.kind = 'dm' then (select om.last_read from ws_members om where om.group_id = g.id and om.email <> p_me limit 1) else null end,
    'pins', (select count(*)::int from ws_messages pm where pm.group_id = g.id and pm.pinned_at is not null and not pm.deleted),
    'last', (select max(x.created_at) from ws_messages x where x.group_id = g.id and x.kind = 'message'),
    'unread', (select count(*) from ws_messages x where x.group_id = g.id and x.kind = 'message' and not x.deleted and x.author <> p_me and x.created_at > me.last_read),
    'tags', (select count(*) from ws_messages x where x.group_id = g.id and not x.deleted and x.author <> p_me and x.created_at > me.last_read
             and x.kind = 'message' and (g.kind = 'dm' or p_me = any (x.mentions) or x.everyone or x.urgent)))
  from ws_members me where me.group_id = g.id and me.email = p_me
$$;
create or replace function public.ws_reach_json(r public.ws_reach) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'm', r.message_id, 'g', x.group_id, 'p', x.parent_id, 'x', x.body, 'sent', x.created_at, 'from', r.sender, 'to', r.email,
    'state', r.state, 'why', r.why, 'back', r.back, 'at', r.asked_at) from ws_messages x where x.id = r.message_id
$$;
create or replace function public.ws_holler_json() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(q.group_id, q.who), '{}') from (
    select h.group_id, jsonb_agg(jsonb_build_object('e', h.email, 'at', h.joined_at) order by h.joined_at) who from ws_holler h
    where h.beat_at > now() - interval '70 seconds' and ws_in(h.group_id) group by h.group_id) q
$$;

-- ── Keeping the people list and the two automatic groups in step with Team access ───────────
create or replace function public.ws_sync_person(p_email text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare a team_access; g ws_groups; h uuid;
begin
  select * into a from team_access where email = p_email;
  if a.email is null or not a.can_workspace then
    -- no alerts, calls or emails from now on, and shown as out
    delete from ws_push where email = p_email;
    delete from ws_alerts where email = p_email and emailed_at is null;
    delete from ws_holler_rings where email = p_email and emailed_at is null;
    update ws_reach set state = 'dropped' where email = p_email and state = 'asked';
    for h in delete from ws_holler where email = p_email returning group_id loop perform ws_holler_tell(h); end loop;
    if exists (select 1 from ws_people where email = p_email and status <> 'off') then perform ws_set_status(p_email, 'off', false, true, now()); end if;
    -- off the team: out of every group. Only switched off: their groups are kept, in case it is switched on again
    if a.email is null then delete from ws_members m using ws_groups x where x.id = m.group_id and x.kind <> 'dm' and m.email = p_email; end if;
    -- someone who never used it, and whom no message names, leaves nothing behind
    if not exists (select 1 from ws_members m join ws_groups x on x.id = m.group_id where m.email = p_email and x.auto is null)
      and not exists (select 1 from ws_messages where author = p_email or position('@[' || p_email || ']' in body) > 0) and not exists (select 1 from ws_log where email = p_email and not auto)
      and not exists (select 1 from ws_leave where email = p_email) then
      delete from ws_members where email = p_email;
      delete from ws_people where email = p_email;
    end if;
    return;
  end if;
  insert into ws_people (email, name) values (p_email, left(coalesce(
    (select nullif(trim(u.raw_user_meta_data ->> 'full_name'), '') from auth.users u where lower(u.email) = p_email limit 1), initcap(split_part(p_email, '@', 1))), 60))
  on conflict do nothing;
  for g in select * from ws_groups where auto is not null loop
    if g.auto = 'all' or a.is_line_manager then
      insert into ws_members (group_id, email, opened) values (g.id, p_email, true) on conflict do nothing;
    else
      delete from ws_members where group_id = g.id and email = p_email;
    end if;
  end loop;
end $$;
insert into public.ws_groups (kind, auto, name, about) values ('team', 'all', 'General', 'News for everyone at Vernacular.') on conflict (auto) do nothing;
insert into public.ws_groups (kind, auto, name, about) values ('team', 'managers', 'Line managers', 'Leave, budgets and new projects.') on conflict (auto) do nothing;
create or replace function public.ws_team_changed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.can_workspace is distinct from old.can_workspace then
    perform public.audit('access', 'access_changed', null, new.email, case when new.can_workspace then 'Can open the workspace' else 'Can no longer open the workspace' end);
  end if;
  if tg_op = 'UPDATE' and new.can_all_tasks is distinct from old.can_all_tasks then
    perform public.audit('access', 'access_changed', null, new.email, case when new.can_all_tasks then 'Can open All Tasks' else 'Can no longer open All Tasks' end);
  end if;
  perform ws_sync_person(coalesce(new.email, old.email));
  perform ws_tell(ws_everyone() || array(select coalesce(new.email, old.email) except select unnest(ws_everyone())), 'boot', '{}');
  return null;
end $$;
drop trigger if exists ws_team_changed on public.team_access;
create trigger ws_team_changed after insert or delete or update of is_line_manager, can_workspace, can_all_tasks, ws_spaces, is_admin on public.team_access
  for each row execute function public.ws_team_changed();

-- ── Opening the app ─────────────────────────────────────────────────────────────────────────
create or replace function public.ws_boot() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); admin boolean := is_team_admin(); mgr boolean := is_line_manager();
begin
  if not exists (select 1 from ws_people where email = me) then perform ws_sync_person(me); end if;
  update ws_people set active_at = now() where email = me;
  if exists (
    select 1 from ws_people
    where email = me and status = 'off'
      and not coalesce(leave_to >= ws_today(), false)
  ) then
    perform ws_set_status(me, 'in', false, true, now());
  end if;
  return jsonb_build_object('me', me, 'manager', mgr, 'admin', admin,
    'all_tasks', ws_has_space('all_tasks', me),
    'spaces', to_jsonb(ws_user_spaces(me)),
    'space_catalog', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', sp.id, 'label', sp.label, 'desc', sp.description, 'accent', sp.accent, 'icon', sp.icon,
      'kind', sp.kind, 'scope', sp.doc_scope, 'core', sp.core, 'pos', sp.position
    ) order by sp.position, sp.created_at), '[]') from ws_spaces sp),
    'history', admin or exists (select 1 from ws_history_access where email = me),
    'now', now(),
    'people', (select jsonb_agg(ws_person_json(p) order by p.name) from ws_people p),
    'groups', (select coalesce(jsonb_agg(ws_group_json(g, me) order by g.created_at desc), '[]') from ws_groups g join ws_members m on m.group_id = g.id and m.email = me where g.kind <> 'holler'),
    'hollers', ws_holler_json(),
    'reach', (select coalesce(jsonb_agg(ws_reach_json(r)), '[]') from ws_reach r
              where r.asked_at > now() - interval '20 hours' and (r.asked_at at time zone 'Africa/Lagos')::date = ws_today()
                and r.state <> 'dropped' and (r.sender = me or r.email = me or (mgr and r.state = 'said'))),
    'my_requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'note', r.note, 'status', r.status, 'at', r.created_at) order by r.created_at desc), '[]')
              from ws_access_requests r where r.requester = me and r.status = 'pending'),
    'access_requests', case when admin then (
              select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'who', r.requester, 'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'note', r.note, 'at', r.created_at) order by r.created_at desc), '[]')
              from ws_access_requests r where r.status = 'pending') else '[]'::jsonb end,
    'team_spaces', case when admin then (
              select coalesce(jsonb_agg(jsonb_build_object(
                'email', ta.email, 'name', coalesce(p.name, split_part(ta.email, '@', 1)),
                'admin', ta.is_admin, 'workspace', ta.can_workspace,
                'spaces', case when ta.is_admin then to_jsonb(ws_all_spaces()) when ta.can_all_tasks and not ('all_tasks' = any (ta.ws_spaces)) then to_jsonb(array_append(ta.ws_spaces, 'all_tasks')) else to_jsonb(ta.ws_spaces) end
              ) order by ta.is_admin desc, coalesce(p.name, ta.email)), '[]')
              from public.team_access ta left join ws_people p on p.email = ta.email) else '[]'::jsonb end,
    'msg_reminders', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', r.id, 'g', r.group_id, 'm', r.message_id, 'p', msg.parent_id,
                'to', r.recipient, 'by', r.created_by, 'at', r.remind_at, 'label', r.label, 'note', r.note
              ) order by r.remind_at), '[]')
              from ws_reminders r join ws_messages msg on msg.id = r.message_id and not msg.deleted
              where r.kind = 'message' and r.sent_at is null and (r.recipient = me or r.created_by = me) and ws_in(r.group_id, me)),
    'saved_ids', (select coalesce(jsonb_agg(sm.message_id order by sm.created_at desc), '[]') from ws_saved_messages sm where sm.email = me),
    'push', (select value from ws_secrets where key = 'vapid_public'));
end $$;

-- photos are fetched once each, and again only when someone changes theirs ('ph' above)
create or replace function public.ws_photos(p_who text[]) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(email, photo), '{}') from ws_people where photo is not null and email = any (p_who) and ws_me() is not null
$$;
-- keeps "open in front of them" fresh and automatically marks them In while active in the tab
create or replace function public.ws_beat() returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
begin
  if me is null then return; end if;
  update ws_people set active_at = now() where email = me;
  if exists (
    select 1 from ws_people
    where email = me and status = 'off'
      and not coalesce(leave_to >= ws_today(), false)
  ) then
    perform ws_set_status(me, 'in', false, true, now());
  end if;
end $$;

-- ── Messages ────────────────────────────────────────────────────────────────────────────────
-- The latest p_limit messages before a time; or, to open one message, everything from just before it.
create or replace function public.ws_messages_in(p_group uuid, p_before timestamptz default null, p_at uuid default null, p_limit int default 60) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t timestamptz; lim int := least(p_limit, 100);
begin
  if ws_me() is null or not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  if p_at is not null then
    select coalesce(r.created_at, m.created_at) into t from ws_messages m left join ws_messages r on r.id = m.parent_id where m.id = p_at and m.group_id = p_group;
    select min(q.created_at) into t from (select created_at from ws_messages where group_id = p_group and parent_id is null and created_at <= t order by created_at desc limit 15) q;
    lim := 3000;
  end if;
  return (select jsonb_build_object('list', coalesce(jsonb_agg(ws_with_thread(x) order by x.created_at), '[]'), 'more', count(*) = lim or exists (
            select 1 from ws_messages o where t is not null and o.group_id = p_group and o.parent_id is null and o.created_at < t))
    from (select m.* from ws_messages m where m.group_id = p_group and m.parent_id is null
            and (p_before is null or m.created_at < p_before) and (t is null or m.created_at >= t)
            and (not m.deleted or exists (select 1 from ws_messages c where c.parent_id = m.id and not c.deleted))
          order by m.created_at desc limit lim) x);
end $$;

create or replace function public.ws_event(p_group uuid, p_author text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare m ws_messages;
begin
  insert into ws_messages (group_id, author, kind, body) values (p_group, p_author, 'event', p_body) returning * into m;
  perform ws_tell(ws_members_of(p_group), 'message', ws_message_json(m));
end $$;

drop function if exists public.ws_send(uuid, uuid, text, uuid, jsonb, boolean);
-- a file is either in this group's own folder, a web link, or already forwarded into this group
create or replace function public.ws_files_ok(p_group uuid, p_files jsonb) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare f jsonb;
begin
  if jsonb_typeof(p_files) <> 'array' then return false; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if f ->> 'path' is null then
      if coalesce(f ->> 'url', '') !~ '^https://' then return false; end if;
    elsif f ->> 'path' ~ '(^|/)\.{1,2}(/|$)' or position('\' in f ->> 'path') > 0 or coalesce(f ->> 'url', 'https://') !~ '^https://' then return false;
    elsif not (f ->> 'path' like p_group::text || '/%'
      or exists (select 1 from ws_forwarded_files ff where ff.file_path = f ->> 'path' and ff.target_group = p_group)) then return false;
    end if;
  end loop;
  return true;
end $$;
create or replace function public.ws_send(
  p_id uuid, p_group uuid, p_body text,
  p_parent uuid default null, p_files jsonb default '[]', p_urgent boolean default false,
  p_reply_to uuid default null, p_poll jsonb default null, p_forward jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_groups; m ws_messages; mem text[]; al text[]; j jsonb;
  v_poll jsonb := null; v_q text; v_opts jsonb := '[]'::jsonb; v_opt jsonb; v_idx int := 0; v_plain_extra text := '';
begin
  if not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  select * into m from ws_messages where id = p_id and author = me;    -- sent twice by a bad connection
  if found then return ws_message_json(m); end if;
  select * into g from ws_groups where id = p_group;
  if g.closed_at is not null then raise exception 'This project is closed. Ask a line manager to reopen it.'; end if;
  if exists (select 1 from ws_members where group_id = p_group and email = me and role is null) and g.auto is null and g.kind <> 'dm' then
    raise exception 'Choose your role in this group first'; end if;
  if p_urgent and (g.kind = 'dm' or not is_line_manager()) then raise exception 'Only line managers can mark a message urgent'; end if;
  if p_parent is not null and not exists (select 1 from ws_messages where id = p_parent and group_id = p_group and parent_id is null and kind = 'message') then
    raise exception 'That thread is not in this group'; end if;
  if p_reply_to is not null and not exists (select 1 from ws_messages where id = p_reply_to and group_id = p_group and not deleted) then
    raise exception 'That message is not in this chat'; end if;

  if p_poll is not null then
    v_q := left(trim(coalesce(p_poll ->> 'question', '')), 240);
    if v_q = '' then raise exception 'Add a poll question first'; end if;
    if jsonb_typeof(p_poll -> 'options') <> 'array' then raise exception 'Add 2 to 8 poll options'; end if;
    for v_opt in select * from jsonb_array_elements(p_poll -> 'options') loop
      if trim(coalesce(case when jsonb_typeof(v_opt) = 'string' then v_opt #>> '{}' else v_opt ->> 'text' end, '')) <> '' then
        v_idx := v_idx + 1;
        if v_idx > 8 then exit; end if;
        v_opts := v_opts || jsonb_build_array(jsonb_build_object(
          'id', 'opt_' || v_idx,
          'text', left(trim(case when jsonb_typeof(v_opt) = 'string' then v_opt #>> '{}' else v_opt ->> 'text' end), 120),
          'votes', '[]'::jsonb
        ));
        v_plain_extra := v_plain_extra || ' ' || left(trim(case when jsonb_typeof(v_opt) = 'string' then v_opt #>> '{}' else v_opt ->> 'text' end), 120);
      end if;
    end loop;
    if v_idx < 2 then raise exception 'Add at least 2 poll options'; end if;
    v_poll := jsonb_build_object('question', v_q, 'multi', coalesce((p_poll ->> 'multi')::boolean, false), 'closed', false, 'options', v_opts);
    v_plain_extra := v_q || v_plain_extra;
  end if;

  p_body := trim(both E' \n\t' from coalesce(p_body, ''));
  p_files := coalesce(p_files, '[]');
  if p_body = '' and p_files = '[]' and v_poll is null then raise exception 'Write something first'; end if;
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 20 then raise exception 'Up to 20 files in one message'; end if;
  if not ws_files_ok(p_group, p_files) then raise exception 'That file could not be added'; end if;
  -- "forwarded from" is only ever filled in by ws_message_forward, so nobody can put words in someone's mouth
  if current_setting('app.ws_forward', true) is distinct from p_group::text then p_forward := null; end if;

  mem := ws_members_of(p_group);
  insert into ws_messages (id, group_id, parent_id, author, body, files, urgent, mentions, everyone, plain, reply_to, poll, forward_meta)
  values (p_id, p_group, p_parent, me, p_body, p_files, p_urgent,
    (select coalesce(array_agg(distinct x[1]), '{}') from regexp_matches(p_body, '@\[([^\]\s]+)\]', 'g') x where x[1] = any (mem) and x[1] <> me),
    g.kind <> 'dm' and p_body ~ '(^|\s)@all\y',
    ws_plain(ws_words(p_body) || ' ' || v_plain_extra || ' ' || coalesce((select string_agg(x ->> 'name', ' ') from jsonb_array_elements(p_files) x), '')),
    p_reply_to, v_poll, p_forward)
  returning * into m;
  update ws_members set last_read = m.created_at where group_id = p_group and email = me;

  -- who this has to reach: every top-level message alerts everyone in the group; thread replies alert the thread + anyone tagged
  al := case when g.kind = 'dm' or p_urgent or m.everyone or p_parent is null then mem
    when p_parent is not null then m.mentions || (select coalesce(array_agg(distinct author), '{}') from ws_messages where id = p_parent or (parent_id = p_parent and not deleted))
    else m.mentions end;
  insert into ws_alerts (message_id, email) select m.id, e from (select distinct unnest(al) e) q where e <> me and e = any (mem);
  -- answering someone stops the app asking if they can be reached
  perform ws_drop_reach(me, p_group, p_parent);

  j := ws_message_json(m);
  perform ws_tell(mem, 'message', j);
  if cardinality(m.mentions) > 0 then
    perform ws_queue_mentions(
      m.mentions, me, 'chat', m.id::text, m.group_id,
      case when g.kind = 'dm' then 'Direct message' else coalesce(g.name, 'Chat') end,
      '', left(coalesce(nullif(ws_words(m.body), ''), v_q), 400)
    );
  end if;
  if exists (select 1 from ws_alerts where message_id = m.id) then perform ws_job(jsonb_build_object('job', 'message', 'id', m.id)); end if;
  return j;
end $$;

-- ── Chat Power Suite: Pin, Polls, Forward, Saved, Schedule Send, Bookmarks, Search, Typing ──
create or replace function public.ws_message_pin(p_id uuid, p_pin boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages; mem text[]; j jsonb; cnt int;
begin
  select * into m from ws_messages where id = p_id and kind = 'message' and not deleted;
  if not found or not ws_in(m.group_id) then raise exception 'Message not found'; end if;
  if p_pin then
    update ws_messages set pinned_at = now(), pinned_by = me where id = p_id returning * into m;
  else
    update ws_messages set pinned_at = null, pinned_by = null where id = p_id returning * into m;
  end if;
  mem := ws_members_of(m.group_id);
  j := ws_message_json(m);
  select count(*)::int into cnt from ws_messages where group_id = m.group_id and pinned_at is not null and not deleted;
  perform ws_tell(mem, 'message', j);
  perform ws_tell(mem, 'pin_change', jsonb_build_object('g', m.group_id, 'pins', cnt));
  return j;
end $$;

create or replace function public.ws_group_pins(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if ws_me() is null or not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  return (select coalesce(jsonb_agg(ws_message_json(m) order by m.pinned_at desc), '[]')
    from ws_messages m where m.group_id = p_group and m.pinned_at is not null and not m.deleted);
end $$;

create or replace function public.ws_poll_vote(p_message uuid, p_option text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages; v_poll jsonb; v_multi boolean; v_opts jsonb := '[]'::jsonb; v_opt jsonb; v_votes jsonb; v_has boolean; v_found boolean := false; j jsonb;
begin
  select * into m from ws_messages where id = p_message and kind = 'message' and not deleted and poll is not null for update;
  if not found or not ws_in(m.group_id) then raise exception 'Poll not found'; end if;
  v_poll := m.poll;
  if coalesce((v_poll ->> 'closed')::boolean, false) then raise exception 'This poll is closed'; end if;
  v_multi := coalesce((v_poll ->> 'multi')::boolean, false);
  for v_opt in select * from jsonb_array_elements(v_poll -> 'options') loop
    v_votes := coalesce(v_opt -> 'votes', '[]'::jsonb);
    select exists (select 1 from jsonb_array_elements_text(v_votes) e where e = me) into v_has;
    if (v_opt ->> 'id') = p_option then
      v_found := true;
      if v_has then
        select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) into v_votes from jsonb_array_elements_text(v_votes) e where e <> me;
      else
        v_votes := v_votes || jsonb_build_array(me);
      end if;
    elsif not v_multi and v_has then
      select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) into v_votes from jsonb_array_elements_text(v_votes) e where e <> me;
    end if;
    v_opts := v_opts || jsonb_build_array(jsonb_set(v_opt, '{votes}', v_votes));
  end loop;
  if not v_found then raise exception 'Option not found'; end if;
  v_poll := jsonb_set(v_poll, '{options}', v_opts);
  update ws_messages set poll = v_poll where id = p_message returning * into m;
  j := ws_message_json(m);
  perform ws_tell(ws_members_of(m.group_id), 'message', j);
  return j;
end $$;

create or replace function public.ws_poll_close(p_message uuid, p_closed boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages; j jsonb;
begin
  select * into m from ws_messages where id = p_message and kind = 'message' and not deleted and poll is not null;
  if not found or not ws_in(m.group_id) then raise exception 'Poll not found'; end if;
  if m.author <> me and not is_line_manager() then raise exception 'Only the poll creator or a line manager can close this poll'; end if;
  update ws_messages set poll = jsonb_set(m.poll, '{closed}', to_jsonb(coalesce(p_closed, true))) where id = p_message returning * into m;
  j := ws_message_json(m);
  perform ws_tell(ws_members_of(m.group_id), 'message', j);
  return j;
end $$;

create or replace function public.ws_message_forward(p_message uuid, p_to_group uuid, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare j jsonb; me text := ws_me(); src ws_messages; sg ws_groups; tg ws_groups; f jsonb; v_body text; v_fwd jsonb;
begin
  select * into src from ws_messages where id = p_message and kind = 'message' and not deleted;
  if not found or not ws_in(src.group_id) then raise exception 'Message not found'; end if;
  if not ws_in(p_to_group) then raise exception 'You are not in the target chat'; end if;
  select * into sg from ws_groups where id = src.group_id;
  select * into tg from ws_groups where id = p_to_group;
  if tg.closed_at is not null then raise exception 'That project is closed'; end if;
  for f in select * from jsonb_array_elements(coalesce(src.files, '[]'::jsonb)) loop
    if f ? 'path' and coalesce(f ->> 'path', '') <> '' then
      if not ws_files_ok(src.group_id, jsonb_build_array(f)) then raise exception 'That file could not be added'; end if;
      insert into ws_forwarded_files (file_path, target_group) values (f ->> 'path', p_to_group) on conflict do nothing;
    end if;
  end loop;
  v_body := trim(both E' \n\t' from coalesce(p_note, ''));
  if v_body <> '' and src.body <> '' then
    v_body := v_body || E'\n\n' || src.body;
  elsif v_body = '' then
    v_body := src.body;
  end if;
  v_fwd := jsonb_build_object(
    'from', src.author,
    'group', case when sg.kind = 'dm' then 'Direct message' else sg.name end,
    'src_g', src.group_id,
    'at', src.created_at
  );
  perform set_config('app.ws_forward', p_to_group::text, true);
  j := ws_send(gen_random_uuid(), p_to_group, v_body, null, coalesce(src.files, '[]'::jsonb), false, null, null, v_fwd);
  perform set_config('app.ws_forward', '', true);
  return j;
end $$;

create or replace function public.ws_message_save(p_message uuid, p_save boolean default true, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages;
begin
  select * into m from ws_messages where id = p_message and kind = 'message' and not deleted;
  if not found or not ws_in(m.group_id) then raise exception 'Message not found'; end if;
  if coalesce(p_save, true) then
    insert into ws_saved_messages (email, message_id, note)
    values (me, p_message, left(trim(coalesce(p_note, '')), 240))
    on conflict (email, message_id) do update set note = excluded.note;
  else
    delete from ws_saved_messages where email = me and message_id = p_message;
  end if;
  return jsonb_build_object('saved', coalesce(p_save, true), 'id', p_message);
end $$;

create or replace function public.ws_saved_messages_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', sm.message_id, 'note', sm.note, 'saved_at', sm.created_at,
    'g', m.group_id, 'group_name', case when g.kind = 'dm' then 'Direct message' else g.name end,
    'group_kind', g.kind, 'msg', ws_message_json(m)
  ) order by sm.created_at desc), '[]')
  from ws_saved_messages sm
  join ws_messages m on m.id = sm.message_id and not m.deleted
  join ws_groups g on g.id = m.group_id
  where sm.email = ws_me() and ws_in(m.group_id, ws_me())
$$;

create or replace function public.ws_deliver_scheduled_message(sm public.ws_scheduled_messages) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g ws_groups; m ws_messages; mem text[]; al text[]; j jsonb; v_id uuid := gen_random_uuid();
begin
  update ws_scheduled_messages set sent_at = clock_timestamp() where id = sm.id and sent_at is null and not cancelled;
  if not found then return null; end if;
  select * into g from ws_groups where id = sm.group_id;
  if not found or g.closed_at is not null then return null; end if;
  mem := ws_members_of(sm.group_id);
  -- they may have left the group since they wrote it
  if not (sm.author = any (mem)) or not ws_files_ok(sm.group_id, coalesce(sm.files, '[]'::jsonb)) then return null; end if;
  if sm.reply_to is not null and not exists (select 1 from ws_messages where id = sm.reply_to and group_id = sm.group_id) then sm.reply_to := null; end if;
  if sm.parent_id is not null and not exists (select 1 from ws_messages where id = sm.parent_id and group_id = sm.group_id) then return null; end if;
  insert into ws_messages (id, group_id, parent_id, reply_to, author, body, files, urgent, mentions, everyone, plain)
  values (v_id, sm.group_id, sm.parent_id, sm.reply_to, sm.author, sm.body, coalesce(sm.files, '[]'::jsonb), sm.urgent,
    (select coalesce(array_agg(distinct x[1]), '{}') from regexp_matches(sm.body, '@\[([^\]\s]+)\]', 'g') x where x[1] = any (mem) and x[1] <> sm.author),
    g.kind <> 'dm' and sm.body ~ '(^|\s)@all\y',
    ws_plain(ws_words(sm.body) || ' ' || coalesce((select string_agg(x ->> 'name', ' ') from jsonb_array_elements(coalesce(sm.files, '[]'::jsonb)) x), '')))
  returning * into m;
  al := case when g.kind = 'dm' or sm.urgent or m.everyone or sm.parent_id is null then mem
    when sm.parent_id is not null then m.mentions || (select coalesce(array_agg(distinct author), '{}') from ws_messages where id = sm.parent_id or (parent_id = sm.parent_id and not deleted))
    else m.mentions end;
  insert into ws_alerts (message_id, email) select m.id, e from (select distinct unnest(al) e) q where e <> sm.author and e = any (mem);
  j := ws_message_json(m);
  perform ws_tell(mem, 'message', j);
  perform ws_tell(array[sm.author], 'scheduled_sent', jsonb_build_object('id', sm.id, 'g', sm.group_id, 'm', m.id));
  if cardinality(m.mentions) > 0 then
    perform ws_queue_mentions(m.mentions, sm.author, 'chat', m.id::text, m.group_id,
      case when g.kind = 'dm' then 'Direct message' else coalesce(g.name, 'Chat') end, '', left(ws_words(m.body), 400));
  end if;
  if exists (select 1 from ws_alerts where message_id = m.id) then perform ws_job(jsonb_build_object('job', 'message', 'id', m.id)); end if;
  return j;
end $$;

create or replace function public.ws_schedule_send(
  p_group uuid, p_body text, p_send_at timestamptz,
  p_parent uuid default null, p_reply_to uuid default null, p_files jsonb default '[]', p_urgent boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_groups; r ws_scheduled_messages;
begin
  if not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  select * into g from ws_groups where id = p_group;
  if g.closed_at is not null then raise exception 'This project is closed'; end if;
  if p_urgent and (g.kind = 'dm' or not is_line_manager()) then raise exception 'Only line managers can mark a message urgent'; end if;
  p_body := trim(both E' \n\t' from coalesce(p_body, ''));
  p_files := coalesce(p_files, '[]'::jsonb);
  if p_body = '' and p_files = '[]'::jsonb then raise exception 'Write something first'; end if;
  if length(p_body) > 8000 then raise exception 'That message is too long'; end if;
  -- the same checks as sending it now
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 20 then raise exception 'Up to 20 files in one message'; end if;
  if not ws_files_ok(p_group, p_files) then raise exception 'That file could not be added'; end if;
  if exists (select 1 from ws_members where group_id = p_group and email = me and role is null) and g.auto is null and g.kind <> 'dm' then
    raise exception 'Choose your role in this group first'; end if;
  if p_parent is not null and not exists (select 1 from ws_messages where id = p_parent and group_id = p_group and parent_id is null and kind = 'message') then
    raise exception 'That thread is not in this group'; end if;
  if p_reply_to is not null and not exists (select 1 from ws_messages where id = p_reply_to and group_id = p_group and not deleted) then
    raise exception 'That message is not in this chat'; end if;
  if p_send_at is null or p_send_at < now() - interval '1 minute' then raise exception 'Pick a future time to schedule'; end if;
  insert into ws_scheduled_messages (group_id, parent_id, reply_to, author, body, files, urgent, send_at)
  values (p_group, p_parent, p_reply_to, me, p_body, p_files, coalesce(p_urgent, false), p_send_at)
  returning * into r;
  return jsonb_build_object('id', r.id, 'g', r.group_id, 'p', r.parent_id, 'reply_to', r.reply_to, 'x', r.body, 'files', r.files, 'urgent', r.urgent, 'send_at', r.send_at, 'at', r.created_at);
end $$;

create or replace function public.ws_scheduled_messages_list(p_group uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'g', r.group_id, 'p', r.parent_id, 'reply_to', r.reply_to, 'x', r.body, 'files', r.files, 'urgent', r.urgent, 'send_at', r.send_at, 'at', r.created_at
  ) order by r.send_at asc), '[]')
  from ws_scheduled_messages r
  where r.author = ws_me() and r.sent_at is null and not r.cancelled
    and (p_group is null or r.group_id = p_group)
$$;

create or replace function public.ws_scheduled_message_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update ws_scheduled_messages set cancelled = true where id = p_id and author = ws_me() and sent_at is null and not cancelled;
  if not found then raise exception 'Scheduled message not found'; end if;
end $$;

create or replace function public.ws_scheduled_message_send_now(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sm ws_scheduled_messages;
begin
  select * into sm from ws_scheduled_messages where id = p_id and author = ws_me() and sent_at is null and not cancelled;
  if not found then raise exception 'Scheduled message not found'; end if;
  return ws_deliver_scheduled_message(sm);
end $$;

create or replace function public.ws_bookmarks_list(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if ws_me() is null or not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'g', b.group_id, 'title', b.title, 'url', b.url, 'kind', b.kind, 'by', b.created_by, 'at', b.created_at) order by b.created_at asc), '[]')
    from ws_chat_bookmarks b where b.group_id = p_group);
end $$;

create or replace function public.ws_bookmark_save(p_group uuid, p_title text, p_url text, p_kind text default 'link') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); b ws_chat_bookmarks; v_title text := left(trim(coalesce(p_title, '')), 80); v_url text := trim(coalesce(p_url, ''));
begin
  if not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  if v_title = '' then raise exception 'Add a title for this bookmark'; end if;
  if not (v_url ~ '^https?://' or v_url ~ '^/([^/\\]|$)') then raise exception 'Use a valid https:// link'; end if;
  insert into ws_chat_bookmarks (group_id, title, url, kind, created_by)
  values (p_group, v_title, v_url, coalesce(nullif(trim(p_kind), ''), 'link'), me)
  returning * into b;
  return jsonb_build_object('id', b.id, 'g', b.group_id, 'title', b.title, 'url', b.url, 'kind', b.kind, 'by', b.created_by, 'at', b.created_at);
end $$;

create or replace function public.ws_bookmark_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b ws_chat_bookmarks;
begin
  select * into b from ws_chat_bookmarks where id = p_id;
  if not found or not ws_in(b.group_id) then raise exception 'Bookmark not found'; end if;
  if b.created_by <> ws_me() and not is_line_manager() then raise exception 'Only the creator or a line manager can remove this bookmark'; end if;
  delete from ws_chat_bookmarks where id = p_id;
end $$;

create or replace function public.ws_group_search(p_group uuid, p_q text default '', p_filter text default 'all', p_author text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_q text := ws_plain(trim(coalesce(p_q, ''))); v_f text := coalesce(nullif(trim(p_filter), ''), 'all');
begin
  if ws_me() is null or not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  return (select coalesce(jsonb_agg(ws_message_json(m) order by m.created_at desc), '[]') from (
    select * from ws_messages m
    where m.group_id = p_group and m.kind = 'message' and not m.deleted
      and (v_q = '' or m.plain like '%' || v_q || '%')
      and (p_author is null or p_author = '' or m.author = p_author)
      and (
        v_f = 'all'
        or (v_f = 'files' and jsonb_array_length(m.files) > 0)
        or (v_f = 'links' and m.body ~ 'https?://')
        or (v_f = 'pinned' and m.pinned_at is not null)
        or (v_f = 'polls' and m.poll is not null)
      )
    order by m.created_at desc limit 60
  ) m);
end $$;

create or replace function public.ws_typing(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); others text[];
begin
  if me is null or not ws_in(p_group) then return; end if;
  select array_agg(e) into others from unnest(ws_members_of(p_group)) e where e <> me;
  if coalesce(cardinality(others), 0) > 0 then
    perform ws_tell(others, 'typing', jsonb_build_object('g', p_group, 'e', me));
  end if;
end $$;

create or replace function public.ws_edit(p_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages; g ws_groups; mem text[]; j jsonb;
begin
  select * into m from ws_messages where id = p_id and author = me and kind = 'message' and not deleted;
  if not found then raise exception 'You can only edit your own messages'; end if;
  if m.created_at < now() - interval '1 hour' then raise exception 'Messages can only be edited within 1 hour of sending'; end if;
  if not ws_in(m.group_id) then raise exception 'You are not in this group'; end if;
  select * into g from ws_groups where id = m.group_id;
  if g.closed_at is not null then raise exception 'This project is closed. Ask a line manager to reopen it.'; end if;
  p_body := trim(both E' \n\t' from coalesce(p_body, ''));
  if p_body = '' and m.files = '[]' then raise exception 'Write something first'; end if;
  if length(p_body) > 8000 then raise exception 'That message is too long'; end if;
  if p_body = m.body then return ws_message_json(m); end if;
  mem := ws_members_of(m.group_id);
  update ws_messages set
    body = p_body,
    mentions = (select coalesce(array_agg(distinct x[1]), '{}') from regexp_matches(p_body, '@\[([^\]\s]+)\]', 'g') x where x[1] = any (mem) and x[1] <> me),
    everyone = g.kind <> 'dm' and p_body ~ '(^|\s)@all\y',
    plain = ws_plain(ws_words(p_body) || ' ' || coalesce((select string_agg(x ->> 'name', ' ') from jsonb_array_elements(m.files) x), '')),
    edited_at = now()
  where id = p_id returning * into m;
  j := ws_message_json(m);
  perform ws_tell(mem, 'message', j);
  return j;
end $$;

create or replace function public.ws_unsend(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages;
begin
  update ws_messages set deleted = true, body = '', files = '[]', plain = '' where id = p_id and author = me and kind = 'message' returning * into m;
  if not found then raise exception 'You can only delete your own messages'; end if;
  delete from ws_alerts where message_id = p_id; delete from ws_reach where message_id = p_id; delete from ws_reactions where message_id = p_id;
  delete from ws_reminders where message_id = p_id and sent_at is null;
  perform ws_tell(ws_members_of(m.group_id), 'message', ws_message_json(m));
end $$;

-- ── Chat message reminders (Remind me alone, or Remind us) ──────────────────────────────────
create or replace function public.ws_message_remind(p_message uuid, p_remind_at timestamptz, p_recipients text[] default null, p_label text default '', p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages; mem text[]; rto text[]; rec text; r ws_reminders; out jsonb := '[]'::jsonb; v_note text; v_lbl text;
begin
  select * into m from ws_messages where id = p_message and kind = 'message' and not deleted;
  if not found or not ws_in(m.group_id) then raise exception 'That message is not here any more'; end if;
  if p_remind_at is null then raise exception 'Choose when to be reminded'; end if;
  mem := ws_members_of(m.group_id);
  if p_recipients is null or cardinality(p_recipients) = 0 then
    rto := array[me];
  else
    select coalesce(array_agg(distinct e), '{}') into rto from unnest(p_recipients) e where e = any (mem);
    if cardinality(rto) = 0 then rto := array[me]; end if;
  end if;
  v_lbl := left(coalesce(nullif(trim(p_label), ''), 'Message reminder'), 120);
  v_note := left(coalesce(nullif(trim(p_note), ''), nullif(trim(ws_words(m.body)), ''), case when jsonb_array_length(m.files) > 0 then 'Shared file' else 'Chat message' end), 400);
  foreach rec in array rto loop
    insert into ws_reminders (group_id, message_id, kind, recipient, created_by, remind_at, label, note)
    values (m.group_id, m.id, 'message', rec, me, p_remind_at, v_lbl, v_note)
    returning * into r;
    out := out || jsonb_build_array(jsonb_build_object(
      'id', r.id, 'g', r.group_id, 'm', r.message_id, 'p', m.parent_id,
      'to', r.recipient, 'by', r.created_by, 'at', r.remind_at, 'label', r.label, 'note', r.note));
  end loop;
  perform ws_tell((select coalesce(array_agg(distinct e), '{}') from unnest(rto || array[me]) e),
    'message_reminders', jsonb_build_object('g', m.group_id, 'm', m.id));
  return out;
end $$;

create or replace function public.ws_remind_create(
  p_remind_at timestamptz,
  p_recipients text[] default null,
  p_label text default '',
  p_note text default '',
  p_target_type text default 'general',
  p_target_id text default ''
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); rto text[]; rec text; r ws_reminders; out jsonb := '[]'::jsonb;
  v_lbl text := left(coalesce(nullif(trim(p_label), ''), 'Workspace reminder'), 120);
  v_note text := left(coalesce(nullif(trim(p_note), ''), 'Scheduled reminder'), 400);
  v_tt text := coalesce(nullif(trim(p_target_type), ''), 'general');
  v_tid text := left(trim(coalesce(p_target_id, '')), 120);
begin
  if p_remind_at is null then raise exception 'Choose when to be reminded'; end if;
  if v_tt not in ('general','hq','page','project','goal','task','message','holler') then v_tt := 'general'; end if;
  if p_recipients is null or cardinality(p_recipients) = 0 then
    rto := array[me];
  else
    select coalesce(array_agg(distinct e), '{}') into rto
    from unnest(p_recipients) e
    where exists (select 1 from ws_team t where t.email = e);
    if cardinality(rto) = 0 then rto := array[me]; end if;
  end if;
  foreach rec in array rto loop
    insert into ws_reminders (kind, recipient, created_by, remind_at, label, note, target_type, target_id)
    values ('note', rec, me, p_remind_at, v_lbl, v_note, v_tt, nullif(v_tid, ''))
    returning * into r;
    out := out || jsonb_build_array(jsonb_build_object(
      'id', r.id, 'kind', 'note', 'to', r.recipient, 'by', r.created_by,
      'at', r.remind_at, 'label', r.label, 'note', r.note,
      'target_type', r.target_type, 'target_id', r.target_id));
  end loop;
  return out;
end $$;

create or replace function public.ws_message_reminders_list(p_group uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if p_group is not null and not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'g', r.group_id, 'm', r.message_id, 'p', msg.parent_id,
    'to', r.recipient, 'by', r.created_by, 'at', r.remind_at, 'label', r.label, 'note', r.note
  ) order by r.remind_at), '[]')
  from ws_reminders r join ws_messages msg on msg.id = r.message_id and not msg.deleted
  where r.kind = 'message' and r.sent_at is null
    and (p_group is null or r.group_id = p_group)
    and (r.recipient = me or r.created_by = me)
    and ws_in(r.group_id, me));
end $$;

create or replace function public.ws_react(p_id uuid, p_emoji text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages;
begin
  select * into m from ws_messages where id = p_id and kind = 'message' and not deleted;
  if not found or not ws_in(m.group_id) then raise exception 'That message is not here any more'; end if;
  if exists (select 1 from ws_groups where id = m.group_id and closed_at is not null) then raise exception 'This project is closed'; end if;
  delete from ws_reactions where message_id = p_id and email = me and emoji = p_emoji;
  if not found then
    if (select count(distinct emoji) from ws_reactions where message_id = p_id) >= 20 then raise exception 'That is enough reactions'; end if;
    insert into ws_reactions (message_id, email, emoji) values (p_id, me, p_emoji);
    update ws_reach set state = 'dropped', answered_at = now() where message_id = p_id and email = me and state = 'asked';
  end if;
  perform ws_tell(ws_members_of(m.group_id), 'message', ws_message_json(m));
end $$;

-- opened a group: everything in it is read, and urgent messages show as seen
create or replace function public.ws_read(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages;
begin
  if not ws_in(p_group) then return; end if;
  update ws_members set last_read = clock_timestamp(), opened = true, last_digest_at = null where group_id = p_group and email = me;
  update ws_mention_alerts set seen_at = now() where recipient = me and group_id = p_group and target_type in ('chat','message') and seen_at is null;
  for m in select x.* from ws_messages x where x.group_id = p_group and x.urgent and x.author <> me and not x.deleted
           and not exists (select 1 from ws_seen s where s.message_id = x.id and s.email = me) loop
    insert into ws_seen (message_id, email) values (m.id, me) on conflict do nothing;
    perform ws_tell(ws_members_of(p_group), 'message', ws_message_json(m));
  end loop;
  perform ws_tell(array[me], 'read', jsonb_build_object('g', p_group));
  if exists (select 1 from ws_groups where id = p_group and kind = 'dm') then
    perform ws_tell(ws_members_of(p_group), 'dm_read', jsonb_build_object('g', p_group, 'by', me, 'at', clock_timestamp()));
  end if;
end $$;
create or replace function public.ws_got(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); m ws_messages;
begin
  select * into m from ws_messages where id = p_id and urgent;
  if not found or not ws_in(m.group_id) then return; end if;
  insert into ws_seen (message_id, email) values (p_id, me) on conflict do nothing;
  perform ws_tell(ws_members_of(m.group_id), 'message', ws_message_json(m));
end $$;

-- ── Groups ──────────────────────────────────────────────────────────────────────────────────
create or replace function public.ws_names(p_who text[]) returns text language sql stable security definer set search_path = public as $$
  select case when count(*) < 2 then max(x) else string_agg(x, ', ' order by i) filter (where i < c) || ' and ' || max(x) filter (where i = c) end
  from (select '@[' || e || ']' x, i, cardinality(p_who) c from unnest(p_who) with ordinality q (e, i)) z
$$;
create or replace function public.ws_group_save(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_groups; who text[]; was text[]; plus text[]; minus text[]; nm text := trim(p ->> 'name'); k text; sv text[];
  v_stage text; v_lead text; v_mgr text; v_mgrs text[]; v_start date; v_end date; v_tpl text;
begin
  if not is_line_manager() then raise exception 'Only line managers can create or change groups'; end if;
  select coalesce(array_agg(distinct e), '{}') into who from jsonb_array_elements_text(coalesce(p -> 'who', '[]')) e where e <> me and exists (select 1 from ws_team t where t.email = e);
  select coalesce(array_agg(x), '{}') into sv from jsonb_array_elements_text(coalesce(p -> 'services', '[]')) x where length(x) < 60;
  if coalesce(nm, '') = '' then raise exception 'Give the group a name'; end if;
  if exists (select 1 from ws_groups where kind <> 'dm' and lower(name) = lower(nm) and id is distinct from p_id) then raise exception 'There is already a group with this name'; end if;
  v_stage := coalesce(nullif(trim(coalesce(p ->> 'stage', '')), ''), 'in_progress');
  if v_stage not in ('idea','planning','in_progress','pending','completed','archived') then raise exception 'Choose a valid project stage'; end if;
  v_lead := nullif(trim(coalesce(p ->> 'lead', '')), '');
  if v_lead is not null and not exists (select 1 from ws_team t where t.email = v_lead) then v_lead := null; end if;
  if p ? 'mgrs' and jsonb_typeof(p -> 'mgrs') = 'array' then
    select coalesce(array_agg(distinct e), '{}') into v_mgrs from jsonb_array_elements_text(p -> 'mgrs') e where exists (select 1 from ws_team t where t.email = e);
    v_mgr := v_mgrs[1];
  else
    v_mgr := nullif(trim(coalesce(p ->> 'mgr', '')), '');
    if v_mgr is not null and not exists (select 1 from ws_team t where t.email = v_mgr) then v_mgr := null; end if;
    v_mgrs := case when v_mgr is not null then array[v_mgr] else '{}'::text[] end;
  end if;
  v_start := nullif(trim(coalesce(p ->> 'start', '')), '')::date;
  v_end := nullif(trim(coalesce(p ->> 'end', '')), '')::date;
  v_tpl := nullif(trim(coalesce(p ->> 'tpl', '')), '');
  if v_tpl is not null and v_tpl not in ('chorus','smm','brand') then v_tpl := null; end if;
  if p_id is null then
    k := case when p ->> 'kind' = 'team' then 'team' else 'project' end;
    if k = 'project' and sv = '{}' then raise exception 'Choose at least one service'; end if;
    if who = '{}' then raise exception 'Add at least one person'; end if;
    if coalesce(trim(p ->> 'role'), '') = '' then raise exception 'Choose your role'; end if;
    insert into ws_groups (kind, name, client, services, about, stage, project_lead, manager_assigned, managers_assigned, timeline_start, timeline_end, template, created_by)
    values (k, nm, case when k = 'project' then trim(coalesce(p ->> 'client', '')) else '' end, case when k = 'project' then sv else '{}' end, trim(coalesce(p ->> 'about', '')),
      case when k = 'project' then v_stage else 'in_progress' end,
      case when k = 'project' then coalesce(v_lead, me) end,
      case when k = 'project' then coalesce(v_mgr, me) end,
      case when k = 'project' then case when cardinality(v_mgrs) > 0 then v_mgrs else array[coalesce(v_mgr, me)] end else '{}'::text[] end,
      case when k = 'project' then v_start end,
      case when k = 'project' then v_end end,
      case when k = 'project' then v_tpl end, me) returning * into g;
    insert into ws_members (group_id, email, role, added_by, opened) values (g.id, me, trim(p ->> 'role'), me, true);
    insert into ws_members (group_id, email, added_by) select g.id, e, me from unnest(who) e;
    perform ws_event(g.id, me, '@[' || me || '] created this group and added ' || ws_names(who) || '.');
    -- Seed starter tasks & deliverables when a Project Template is chosen
    if k = 'project' and v_tpl = 'chorus' then
      insert into ws_tasks (group_id, title, status, priority, responsible, plain, created_by, updated_by, position) values
        (g.id, 'Campaign brief & creator criteria', 'not_started', 'high', array[coalesce(v_lead, me)], ws_plain('Campaign brief & creator criteria'), me, me, 1),
        (g.id, 'Creator shortlist & vetting', 'not_started', 'high', array[coalesce(v_lead, me)], ws_plain('Creator shortlist & vetting'), me, me, 2),
        (g.id, 'Contracts & fee approvals', 'not_started', 'medium', array[coalesce(v_mgr, me)], ws_plain('Contracts & fee approvals'), me, me, 3),
        (g.id, 'Content review & client sign-off', 'not_started', 'medium', array[coalesce(v_lead, me)], ws_plain('Content review & client sign-off'), me, me, 4),
        (g.id, 'Post-campaign performance report', 'not_started', 'medium', array[coalesce(v_lead, me)], ws_plain('Post-campaign performance report'), me, me, 5);
      insert into ws_deliverables (group_id, assigned, subject, deliverable, content_status, approval_stage, position, created_by, updated_by) values
        (g.id, array[coalesce(v_lead, me)], 'Hero creator batch', 'Shortlist, scripts & launch reels', 'not_started', 'not_submitted', 1, me, me),
        (g.id, array[coalesce(v_lead, me)], 'Paid amplification assets', 'Whitelisting codes & cutdowns', 'not_started', 'not_submitted', 2, me, me),
        (g.id, array[coalesce(v_lead, me)], 'Weekly campaign report', 'Reach, engagement & creator tracker', 'not_started', 'not_submitted', 3, me, me);
    elsif k = 'project' and v_tpl = 'smm' then
      insert into ws_tasks (group_id, title, status, priority, responsible, plain, created_by, updated_by, position) values
        (g.id, 'Monthly content calendar', 'not_started', 'high', array[coalesce(v_lead, me)], ws_plain('Monthly content calendar'), me, me, 1),
        (g.id, 'Shoot & creative production', 'not_started', 'high', array[coalesce(v_lead, me)], ws_plain('Shoot & creative production'), me, me, 2),
        (g.id, 'Community management & daily engagement', 'not_started', 'medium', array[coalesce(v_lead, me)], ws_plain('Community management & daily engagement'), me, me, 3),
        (g.id, 'Monthly analytics report', 'not_started', 'medium', array[coalesce(v_mgr, me)], ws_plain('Monthly analytics report'), me, me, 4);
      insert into ws_deliverables (group_id, assigned, subject, deliverable, content_status, approval_stage, position, created_by, updated_by) values
        (g.id, array[coalesce(v_lead, me)], 'Monthly content grid', '16 static & carousel posts', 'not_started', 'not_submitted', 1, me, me),
        (g.id, array[coalesce(v_lead, me)], 'Reels & TikTok batch', '8 short-form video edits', 'not_started', 'not_submitted', 2, me, me),
        (g.id, array[coalesce(v_lead, me)], 'Monthly SMM report', 'Follower growth & top posts deck', 'not_started', 'not_submitted', 3, me, me);
    elsif k = 'project' and v_tpl = 'brand' then
      insert into ws_tasks (group_id, title, status, priority, responsible, plain, created_by, updated_by, position) values
        (g.id, 'Discovery & brand audit', 'not_started', 'high', array[coalesce(v_lead, me)], ws_plain('Discovery & brand audit'), me, me, 1),
        (g.id, 'Moodboards & visual direction', 'not_started', 'high', array[coalesce(v_lead, me)], ws_plain('Moodboards & visual direction'), me, me, 2),
        (g.id, 'Primary identity & typography system', 'not_started', 'high', array[coalesce(v_lead, me)], ws_plain('Primary identity & typography system'), me, me, 3),
        (g.id, 'Brand guidelines handoff', 'not_started', 'medium', array[coalesce(v_mgr, me)], ws_plain('Brand guidelines handoff'), me, me, 4);
      insert into ws_deliverables (group_id, assigned, subject, deliverable, content_status, approval_stage, position, created_by, updated_by) values
        (g.id, array[coalesce(v_lead, me)], 'Brand strategy deck', 'Positioning, audience & tone of voice', 'not_started', 'not_submitted', 1, me, me),
        (g.id, array[coalesce(v_lead, me)], 'Logo & visual identity suite', 'Primary marks, palette & mockups', 'not_started', 'not_submitted', 2, me, me),
        (g.id, array[coalesce(v_lead, me)], 'Brand guidelines PDF', 'Final usage manual & asset kit', 'not_started', 'not_submitted', 3, me, me);
    end if;
    plus := who;
  else
    select * into g from ws_groups where id = p_id and kind <> 'dm';
    if not found or not ws_in(p_id) then raise exception 'You are not in this group'; end if;
    if g.kind = 'project' and sv = '{}' then raise exception 'Choose at least one service'; end if;
    update ws_groups set name = case when auto is null then nm else name end, about = trim(coalesce(p ->> 'about', '')),
      client = case when kind = 'project' then trim(coalesce(p ->> 'client', '')) else '' end,
      services = case when kind = 'project' then sv else '{}' end,
      stage = case when kind = 'project' and p ? 'stage' then v_stage else stage end,
      project_lead = case when kind = 'project' and p ? 'lead' then v_lead else project_lead end,
      manager_assigned = case when kind = 'project' and (p ? 'mgr' or p ? 'mgrs') then v_mgr else manager_assigned end,
      managers_assigned = case when kind = 'project' and (p ? 'mgr' or p ? 'mgrs') then v_mgrs else managers_assigned end,
      timeline_start = case when kind = 'project' and p ? 'start' then v_start else timeline_start end,
      timeline_end = case when kind = 'project' and p ? 'end' then v_end else timeline_end end
    where id = p_id;
    if g.auto is null then
      was := ws_members_of(p_id);
      select coalesce(array_agg(e), '{}') into plus from unnest(who) e where e <> all (was);
      select coalesce(array_agg(e), '{}') into minus from unnest(was) e where e <> all (who) and e <> me;
      insert into ws_members (group_id, email, added_by) select p_id, e, me from unnest(plus) e on conflict do nothing;
      if plus <> '{}' then perform ws_event(p_id, me, '@[' || me || '] added ' || ws_names(plus) || '.'); end if;
      if minus <> '{}' then
        perform ws_event(p_id, me, '@[' || me || '] removed ' || ws_names(minus) || '.');
        delete from ws_members where group_id = p_id and email = any (minus);
        delete from ws_holler where group_id = p_id and email = any (minus);
        delete from ws_holler_rings where group_id = p_id and email = any (minus) and emailed_at is null;
        delete from ws_alerts a using ws_messages x where x.id = a.message_id and x.group_id = p_id and a.email = any (minus);
        perform ws_tell(minus, 'boot', '{}');
      end if;
    end if;
  end if;
  perform ws_tell(ws_members_of(g.id), 'boot', '{}');
  if coalesce(plus, '{}') <> '{}' then perform ws_job(jsonb_build_object('job', 'added', 'group', g.id, 'to', to_jsonb(plus), 'by', me)); end if;
  return g.id;
end $$;

create or replace function public.ws_role(p_group uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); had text; r text := trim(coalesce(p_role, ''));
begin
  if not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  if r = '' then raise exception 'Choose your role, or write your own'; end if;
  select role into had from ws_members where group_id = p_group and email = me;
  if had is not distinct from r then return; end if;
  update ws_members set role = r, opened = true where group_id = p_group and email = me;
  if had is null and exists (select 1 from ws_groups where id = p_group and auto is null) then perform ws_event(p_group, me, '@[' || me || '] joined as ' || r || '.'); end if;
  perform ws_tell(ws_members_of(p_group), 'boot', '{}');
end $$;

create or replace function public.ws_close(p_group uuid, p_closed boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
begin
  if not is_line_manager() then raise exception 'Only line managers can close or reopen a project'; end if;
  if not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  update ws_groups set closed_at = case when p_closed then now() end, closed_by = case when p_closed then me end
    where id = p_group and kind = 'project' and (closed_at is null) = p_closed;
  if not found then return; end if;
  if p_closed then
    delete from ws_holler where group_id = p_group;
    delete from ws_holler_rings where group_id = p_group and emailed_at is null;
  end if;
  perform ws_event(p_group, me, '@[' || me || case when p_closed then '] closed this project.' else '] reopened this project.' end);
  perform ws_tell(ws_members_of(p_group), 'boot', '{}');
end $$;

create or replace function public.ws_dm(p_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); k text; i uuid;
begin
  if p_email = me or not exists (select 1 from ws_team where email = p_email) then raise exception 'They are not in the workspace'; end if;
  k := least(me, p_email) || '|' || greatest(me, p_email);
  select id into i from ws_groups where dm_key = k;
  if i is null then
    insert into ws_groups (kind, dm_key, created_by) values ('dm', k, me) on conflict (dm_key) do update set dm_key = excluded.dm_key returning id into i;
    insert into ws_members (group_id, email, opened) values (i, me, true), (i, p_email, true) on conflict do nothing;
    perform ws_tell(array[me, p_email], 'boot', '{}');
  end if;
  return i;
end $$;

-- ── Profile and status ──────────────────────────────────────────────────────────────────────
create or replace function public.ws_tell_person(p_email text) returns void language sql security definer set search_path = public as $$
  select ws_tell(ws_everyone(), 'person', (select ws_person_json(p) from ws_people p where p.email = p_email))
$$;
create or replace function public.ws_profile(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); r record;
begin
  if coalesce(trim(p ->> 'name'), '') = '' then raise exception 'Enter your name'; end if;
  if coalesce(trim(p ->> 'job'), '') = '' then raise exception 'Enter your job title'; end if;
  update ws_people set name = trim(p ->> 'name'), job = trim(p ->> 'job'), phone = trim(coalesce(p ->> 'phone', '')), about = trim(coalesce(p ->> 'about', '')), photo = nullif(p ->> 'photo', '')
    where email = me;
  for r in select key::uuid g, value v from jsonb_each_text(coalesce(p -> 'roles', '{}')) loop
    if trim(r.v) <> '' then perform ws_role(r.g, r.v); end if;
  end loop;
  perform ws_tell_person(me);
end $$;

create or replace function public.ws_set_status(p_email text, p_status text, p_site boolean, p_auto boolean, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare had ws_people; d date := (p_at at time zone 'Africa/Lagos')::date;
begin
  select * into had from ws_people where email = p_email for update;
  if p_status <> 'off' then
    -- back early from leave
    update ws_leave set day_to = d - 1 where email = p_email and day_from < d and day_to >= d;
    delete from ws_leave where email = p_email and day_from >= d and day_from <= d;
  end if;
  update ws_people set status = p_status, site = p_status <> 'off' and p_site, since = p_at, back = null, back_at = null,
    day_start = case when p_status <> 'off' and (day_start is null or (day_start at time zone 'Africa/Lagos')::date <> d) then p_at else day_start end,
    leave_from = case when p_status <> 'off' then null else leave_from end, leave_to = case when p_status <> 'off' then null else leave_to end
    where email = p_email;
  if ws_workday(d) and (had.status is distinct from p_status or had.site is distinct from (p_status <> 'off' and p_site)) then
    insert into ws_log (email, at, status, site, auto) values (p_email, p_at, p_status, p_site, p_auto);
  end if;
  perform ws_tell_person(p_email);
end $$;
create or replace function public.ws_status(p_status text, p_site boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ws_set_status(ws_me(), p_status, p_site, false, now());
end $$;
create or replace function public.ws_go_on_leave(p_to date) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); d date := ws_today();
begin
  if p_to < d or p_to > d + 120 then raise exception 'Choose the last day of your leave'; end if;
  if (select status from ws_people where email = me) <> 'off' then perform ws_set_status(me, 'off', false, false, now()); end if;
  -- someone who already worked today starts their leave tomorrow
  if exists (select 1 from ws_people where email = me and (day_start at time zone 'Africa/Lagos')::date = d) then d := d + 1; end if;
  if d > p_to then return; end if;
  delete from ws_leave where email = me and day_to >= d;
  insert into ws_leave (email, day_from, day_to) values (me, d, p_to);
  update ws_people set leave_from = d, leave_to = p_to where email = me;
  perform ws_tell_person(me);
end $$;

-- ── Online history: your own, or the whole team's for the admin and people they allow ───────
create or replace function public.ws_history(p_from date, p_to date, p_email text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if p_email is distinct from me and not is_team_admin() and not exists (select 1 from ws_history_access where email = me) then
    raise exception 'You can only see your own online history'; end if;
  if p_to - p_from > 62 then raise exception 'Too many days at once'; end if;
  return jsonb_build_object(
    'log', (select coalesce(jsonb_agg(jsonb_build_object('e', email, 'at', at, 's', status, 'site', site, 'auto', auto) order by at, id), '[]') from ws_log
            where (at at time zone 'Africa/Lagos')::date between p_from and p_to and (p_email is null or email = p_email)),
    'leave', (select coalesce(jsonb_agg(jsonb_build_object('e', email, 'from', day_from, 'to', day_to)), '[]') from ws_leave
              where day_from <= p_to and day_to >= p_from and (p_email is null or email = p_email)),
    'access', (select coalesce(jsonb_agg(h.email), '[]') from ws_history_access h),
    'admins', (select coalesce(jsonb_agg(t.email), '[]') from ws_team t where t.is_admin),
    'started', (select min(at) from ws_log));
end $$;
create or replace function public.ws_history_allow(p_email text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if ws_me() is null or not is_team_admin() then raise exception 'Only the app admin can change this'; end if;
  if p_on and exists (select 1 from ws_team where email = p_email) then insert into ws_history_access (email, added_by) values (p_email, current_email()) on conflict do nothing;
  else delete from ws_history_access where email = p_email; end if;
  perform ws_tell(array[p_email], 'boot', '{}');
end $$;

-- ── Activity: what is waiting for me ────────────────────────────────────────────────────────
-- Stays until I reply, react or mark it done. Urgent ones move down once opened.
create or replace function public.ws_activity() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  return (with mine as (
    select g.id, g.kind from ws_groups g join ws_members m on m.group_id = g.id and m.email = me where g.closed_at is null
  ), msgs as (
    select x.*, mine.kind gk, coalesce(x.parent_id, x.id) root from ws_messages x join mine on mine.id = x.group_id
    where x.kind = 'message' and not x.deleted and x.created_at > now() - interval '30 days'
  ), threads as ( -- threads I am in, and when I last wrote in them
    select root, max(created_at) filter (where author = me) my_last, min(created_at) filter (where author = me) my_first from msgs where gk <> 'dm' group by root having bool_or(author = me)
  ), items as (
    select m.id, m.root, m.group_id, case when m.urgent then 'urgent' else 'tag' end kind, array[m.author] from_, m.created_at at
      from msgs m where m.gk <> 'dm' and m.author <> me and (m.urgent or ((me = any (m.mentions) or m.everyone) and not (m.parent_id is not null and m.root in (select root from threads))))
    union all
    select (array_agg(m.id order by m.created_at desc))[1], m.root, m.group_id, 'reply', array_agg(distinct m.author), max(m.created_at)
      from msgs m join threads t on t.root = m.root where m.parent_id is not null and m.author <> me and not m.urgent and m.created_at > t.my_last group by m.root, m.group_id
    union all -- threads and direct messages I have already answered: the last thing the other person said
    (select distinct on (m.root) m.id, m.root, m.group_id, 'reply', array[m.author], m.created_at from msgs m join threads t on t.root = m.root
      where m.parent_id is not null and m.author <> me and not m.urgent and m.created_at > t.my_first
        and not exists (select 1 from msgs o where o.root = m.root and o.parent_id is not null and o.author <> me and not o.urgent and o.created_at > t.my_last)
      order by m.root, m.created_at desc)
    union all
    (select distinct on (m.group_id) m.id, m.root, m.group_id, 'dm', array[m.author], m.created_at from msgs m
      where m.gk = 'dm' and m.author <> me
        and not exists (select 1 from msgs o where o.group_id = m.group_id and o.author <> me and o.created_at > coalesce((select max(i.created_at) from msgs i where i.group_id = m.group_id and i.author = me), '-infinity'))
      order by m.group_id, m.created_at desc)
    union all
    select (array_agg(m.id order by m.created_at desc))[1], (array_agg(m.root order by m.created_at desc))[1], m.group_id, 'dm', array[max(m.author)], max(m.created_at)
      from msgs m where m.gk = 'dm' and m.author <> me
        and m.created_at > coalesce((select max(o.created_at) from msgs o where o.group_id = m.group_id and o.author = me), '-infinity') group by m.group_id
  ), judged as (
    select i.*, case
      when i.kind = 'urgent' and exists (select 1 from ws_seen s where s.message_id = i.id and s.email = me) then 'Seen'
      when i.kind = 'dm' and exists (select 1 from msgs o where o.group_id = i.group_id and o.author = me and o.created_at > i.at) then 'You replied'
      when i.kind in ('tag', 'urgent', 'reply') and exists (select 1 from msgs o where o.root = i.root and o.parent_id is not null and o.author = me and o.created_at > i.at) then 'You replied'
      when i.kind = 'tag' and exists (select 1 from msgs o where o.group_id = i.group_id and o.parent_id is null and o.author = me and o.created_at > i.at and i.from_[1] = any (o.mentions)) then 'You replied'
      when exists (select 1 from ws_reactions r where r.message_id = i.id and r.email = me) then 'You reacted'
      when exists (select 1 from ws_done d where d.message_id = i.id and d.email = me) then 'Marked done' end done
    from items i
  ), kept as (select * from judged order by (done is null) desc, at desc limit 120)
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'root', k.root, 'g', k.group_id, 'kind', k.kind, 'from', to_jsonb(k.from_), 'at', k.at, 'done', k.done,
      'say', (select ws_message_json(m) from ws_messages m where m.id = k.id),
      'on', (select case when m.author = me then m.body end from ws_messages m where m.id = k.root and k.kind = 'reply'),
      -- a tag often comes right after the message it is about
      'before', (select p.body from ws_messages m, lateral (select * from ws_messages o where o.group_id = m.group_id and o.parent_id is not distinct from m.parent_id
          and o.kind = 'message' and not o.deleted and o.created_at < m.created_at order by o.created_at desc limit 1) p
        where m.id = k.id and k.kind = 'tag' and p.author = m.author and p.created_at > m.created_at - interval '10 minutes' and not me = any (p.mentions)),
      'two', case when k.kind = 'reply' and cardinality(k.from_) > 1 then (select jsonb_agg(jsonb_build_object('u', z.author, 'x', z.body) order by z.created_at) from
        (select * from ws_messages m where m.parent_id = k.root and m.author <> me and not m.deleted order by m.created_at desc limit 2) z) end
    ) order by (k.done is null) desc, (k.done is null and k.kind = 'urgent') desc, k.at desc), '[]') from kept k);
end $$;
create or replace function public.ws_mark_done(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
begin
  if not exists (select 1 from ws_messages m where m.id = p_id and ws_in(m.group_id)) then return; end if;
  if p_on then
    insert into ws_done (message_id, email) values (p_id, me) on conflict do nothing;
    update ws_reach set state = 'dropped', answered_at = now() where message_id = p_id and email = me and state = 'asked';
  else delete from ws_done where message_id = p_id and email = me; end if;
  perform ws_tell(array[me], 'activity', '{}');
end $$;

-- ── Search and files ────────────────────────────────────────────────────────────────────────
create or replace function public.ws_search(p_q text, p_from text default null, p_group uuid default null, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me(); w text[];
begin
  select coalesce(array_agg(x), '{}') into w from regexp_split_to_table(ws_plain(p_q), '\s+') x where x <> '';
  if length(array_to_string(w, '')) < 2 then return '{"n":0,"list":[]}'; end if;
  return (with hit as (
    select x.* from ws_messages x join ws_members m on m.group_id = x.group_id and m.email = me
    where x.kind = 'message' and not x.deleted and (p_from is null or x.author = p_from) and (p_group is null or x.group_id = p_group)
      and not exists (select 1 from unnest(w) t where position(t in x.plain) = 0))
    select jsonb_build_object('n', (select count(*) from hit), 'list', coalesce((select jsonb_agg(ws_message_json(h) order by h.created_at desc)
      from (select * from hit order by created_at desc limit least(p_limit, 200)) h), '[]')));
end $$;
create or replace function public.ws_files(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if ws_me() is null or not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  return (select coalesce(jsonb_agg(ws_message_json(m) order by m.created_at desc), '[]') from
    (select * from ws_messages where group_id = p_group and not deleted and kind = 'message' and (files <> '[]' or body ~ 'https?://') order by created_at desc limit 1000) m);
end $$;

-- ── Can't reach ─────────────────────────────────────────────────────────────────────────────
create or replace function public.ws_tell_reach(r public.ws_reach) returns void language sql security definer set search_path = public as $$
  -- the reason only goes to the person who sent the message and line managers
  select ws_tell((select array_agg(distinct e) from unnest(array[r.sender, r.email] || case when r.state = 'said' then ws_managers() else '{}' end) e), 'reach', ws_reach_json(r))
$$;
create or replace function public.ws_drop_reach(p_email text, p_group uuid, p_parent uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r ws_reach;
begin
  for r in update ws_reach q set state = 'dropped', answered_at = now() from ws_messages m
    where q.email = p_email and q.state = 'asked' and m.id = q.message_id and m.group_id = p_group returning q.* loop
    perform ws_tell_reach(r);
  end loop;
end $$;
create or replace function public.ws_answer(p_id uuid, p_why text default null, p_back text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); r ws_reach; t timestamptz;
begin
  if p_why is not null then
    p_why := left(trim(p_why), 60);
    if p_why = '' then raise exception 'Choose a reason, or write your own'; end if;
    if p_back <> 'Not today' then
      if p_back !~ '^\d{1,2}:\d{2}$' then raise exception 'Choose when you will be back'; end if;
      t := (ws_today() + p_back::time) at time zone 'Africa/Lagos';
      -- times are shown on a 12-hour clock
      if t < now() then t := t + interval '12 hours'; end if;
    end if;
  end if;
  update ws_reach set state = case when p_why is null then 'here' else 'said' end, why = p_why, back = p_back, answered_at = now()
    where id = p_id and email = me and state = 'asked' returning * into r;
  if not found then return; end if;
  if p_back = 'Not today' then perform ws_set_status(me, 'off', false, false, now()); end if;
  if p_back is not null then
    update ws_people set back = p_back, back_at = coalesce(t, (ws_today() + 1)::timestamp at time zone 'Africa/Lagos') where email = me;
    perform ws_tell_person(me);
  end if;
  perform ws_tell_reach(r);
end $$;

-- ── Holler ──────────────────────────────────────────────────────────────────────────────────
create or replace function public.ws_holler_tell(p_group uuid) returns void language sql security definer set search_path = public as $$
  select ws_tell(ws_members_of(p_group), 'holler', jsonb_build_object('g', p_group, 'who', (select coalesce(jsonb_agg(jsonb_build_object('e', email, 'at', joined_at) order by joined_at), '[]')
    from ws_holler where group_id = p_group and beat_at > now() - interval '70 seconds')))
$$;
create or replace function public.ws_holler_record_missed(p_ring_id uuid, p_reason text default 'missed') returns void
language plpgsql security definer set search_path = public as $$
declare
  r ws_holler_rings;
  g ws_groups;
  m ws_messages;
  v_target uuid;
  v_is_dm boolean;
  v_k text;
  v_body text;
begin
  update ws_holler_rings
     set missed_posted_at = now()
   where id = p_ring_id and missed_posted_at is null
   returning * into r;
  if not found then return; end if;

  -- Callee actually joined — do not log a missed Holler
  if exists (
    select 1 from ws_holler
    where group_id = r.group_id and email = r.email and beat_at > now() - interval '70 seconds'
  ) then return; end if;

  select * into g from ws_groups where id = r.group_id;
  if not found or g.closed_at is not null then return; end if;

  if g.kind = 'holler' then
    -- Upgraded/standalone Holler rooms are hidden from the Chats sidebar: log into caller<->callee DM
    v_k := least(r.caller, r.email) || '|' || greatest(r.caller, r.email);
    select id into v_target from ws_groups where dm_key = v_k;
    if v_target is null then
      insert into ws_groups (kind, dm_key, created_by)
      values ('dm', v_k, r.caller)
      on conflict (dm_key) do update set dm_key = excluded.dm_key
      returning id into v_target;
      insert into ws_members (group_id, email, opened)
      values (v_target, r.caller, true), (v_target, r.email, true)
      on conflict do nothing;
      perform ws_tell(array[r.caller, r.email], 'boot', '{}');
    end if;
    v_is_dm := true;
  else
    v_target := g.id;
    v_is_dm := (g.kind = 'dm');
  end if;

  if v_is_dm then
    if g.kind = 'holler' then
      v_body := 'Missed Holler · Tried to holler you in ' || coalesce(nullif(g.name, ''), 'a group Holler');
    elsif p_reason = 'declined' then
      v_body := 'Missed Holler · Not available right now';
    else
      v_body := 'Missed Holler · Tried to holler you — no answer';
    end if;
  else
    if p_reason = 'declined' then
      v_body := 'Tried to holler @[' || r.email || '] — not available right now';
    else
      v_body := 'Tried to holler @[' || r.email || '] — no answer';
    end if;
  end if;

  insert into ws_messages (group_id, author, kind, body, mentions, plain, holler_meta)
  values (
    v_target,
    r.caller,
    'message',
    v_body,
    case when v_is_dm then '{}'::text[] else array[r.email] end,
    ws_plain(v_body),
    jsonb_build_object(
      'status', case when p_reason = 'declined' then 'declined' else 'missed' end,
      'from', r.caller,
      'to', r.email,
      'source_group', r.group_id,
      'source_name', case when g.kind = 'dm' then '' else coalesce(g.name, '') end
    )
  )
  returning * into m;

  perform ws_tell(ws_members_of(v_target), 'message', ws_message_json(m));
  perform ws_tell(array[r.email], 'activity', '{}');
end $$;
create or replace function public.ws_holler_join(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); first boolean; n int; o uuid; mr record;
begin
  if not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  if exists (select 1 from ws_groups where id = p_group and closed_at is not null) then raise exception 'This project is closed'; end if;
  delete from ws_holler where group_id = p_group and beat_at < now() - interval '70 seconds';
  for o in delete from ws_holler where email = me and group_id <> p_group returning group_id loop
    for mr in select id from ws_holler_rings where group_id = o and caller = me and missed_posted_at is null and created_at > now() - interval '15 minutes' loop
      perform ws_holler_record_missed(mr.id, 'missed');
    end loop;
    perform ws_holler_tell(o);
  end loop;
  select count(*) into n from ws_holler where group_id = p_group and email <> me;
  if n >= 8 then raise exception 'This Holler is full. Up to 8 people can join.'; end if;
  insert into ws_holler (group_id, email) values (p_group, me) on conflict (group_id, email) do update set beat_at = now(), joined_at = clock_timestamp();
  delete from ws_holler_rings where group_id = p_group and email = me and emailed_at is null;
  perform ws_holler_tell(p_group);
  -- a Holler in a direct chat rings the other person
  if n = 0 and exists (select 1 from ws_groups where id = p_group and kind = 'dm') then
    perform ws_holler_call(p_group, (select email from ws_members where group_id = p_group and email <> me));
  end if;
end $$;
create or replace function public.ws_holler_beat(p_group uuid) returns void language sql security definer set search_path = public as $$
  update ws_holler set beat_at = now() where group_id = p_group and email = ws_me()
$$;
create or replace function public.ws_holler_leave(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); mr record;
begin
  delete from ws_holler where group_id = p_group and email = me;
  if found then
    for mr in select id from ws_holler_rings where group_id = p_group and caller = me and missed_posted_at is null and created_at > now() - interval '15 minutes' loop
      perform ws_holler_record_missed(mr.id, 'missed');
    end loop;
    perform ws_holler_tell(p_group);
  end if;
end $$;
create or replace function public.ws_holler_decline(p_group uuid, p_declined boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); mr record;
begin
  for mr in
    select id from ws_holler_rings
    where group_id = p_group and email = me and missed_posted_at is null and created_at > now() - interval '15 minutes'
  loop
    if p_declined then
      update ws_holler_rings set emailed_at = coalesce(emailed_at, now()) where id = mr.id;
    end if;
    perform ws_holler_record_missed(mr.id, case when p_declined then 'declined' else 'missed' end);
  end loop;
end $$;
create or replace function public.ws_holler_call(p_group uuid, p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_groups;
begin
  if not exists (select 1 from ws_holler where group_id = p_group and email = me) then raise exception 'Join the Holler first'; end if;
  if not ws_in(p_group, p_email) then raise exception 'They are not in this group'; end if;
  select * into g from ws_groups where id = p_group;
  if not exists (select 1 from ws_holler where group_id = p_group and email = p_email and beat_at > now() - interval '70 seconds')
     and not exists (select 1 from ws_holler_rings where group_id = p_group and email = p_email and emailed_at is null and created_at > now() - interval '5 minutes') then
    insert into ws_holler_rings (group_id, caller, email) values (p_group, me, p_email);
  end if;
  perform ws_tell(array[p_email], 'ring', jsonb_build_object('g', p_group, 'by', me, 'group', case when g.id is not null then ws_group_json(g, p_email) else null end));
  perform ws_job(jsonb_build_object('job', 'ring', 'group', p_group, 'to', jsonb_build_array(p_email), 'by', me));
end $$;
create or replace function public.ws_holler_ring_all(p_group uuid) returns int
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); rec record; n int := 0;
begin
  if not exists (select 1 from ws_holler where group_id = p_group and email = me) then raise exception 'Join the Holler first'; end if;
  for rec in
    select m.email
    from ws_members m
    join ws_team t on t.email = m.email
    where m.group_id = p_group
      and m.email <> me
      and not exists (
        select 1 from ws_holler h
        where h.group_id = p_group and h.email = m.email and h.beat_at > now() - interval '70 seconds'
      )
    order by m.email
    limit 15
  loop
    perform ws_holler_call(p_group, rec.email);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ── Holler Complete: add anyone mid-call (upgrades DM → multi-person room), save meeting notes & guest link ──
create or replace function public.ws_holler_invite_member(p_group uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_groups; new_g ws_groups; v_email text := lower(trim(coalesce(p_email, '')));
  v_here text[]; v_rec text;
begin
  if not exists (select 1 from ws_holler where group_id = p_group and email = me) then
    raise exception 'Join the Holler first'; end if;
  if not exists (select 1 from ws_team where email = v_email) then
    raise exception 'That person is not active in the workspace'; end if;
  select * into g from ws_groups where id = p_group;
  if not found then raise exception 'Holler room not found'; end if;

  if ws_in(p_group, v_email) then
    perform ws_holler_call(p_group, v_email);
    return jsonb_build_object('upgraded', false, 'group', ws_group_json(g, me));
  end if;

  if g.kind = 'holler' then
    insert into ws_members (group_id, email, role, added_by, opened)
    values (p_group, v_email, 'Participant', me, true)
    on conflict (group_id, email) do update set opened = true;
    perform ws_tell(array[v_email], 'boot', '{}'::jsonb);
    perform ws_holler_call(p_group, v_email);
    return jsonb_build_object('upgraded', false, 'group', ws_group_json(g, me));
  end if;

  -- Upgrade DM/Team/Project call into a fresh multi-person Holler room without touching group membership
  select coalesce(array_agg(distinct h.email), array[me]) into v_here
  from ws_holler h where h.group_id = p_group and h.beat_at > now() - interval '70 seconds';

  insert into ws_groups (kind, name, created_by)
  values ('holler', left(case when g.kind = 'dm' then 'Group Holler' else g.name || ' Holler' end, 60), me)
  returning * into new_g;

  foreach v_rec in array v_here loop
    insert into ws_members (group_id, email, role, added_by, opened)
    values (new_g.id, v_rec, 'Participant', me, true)
    on conflict do nothing;
  end loop;
  insert into ws_members (group_id, email, role, added_by, opened)
  values (new_g.id, v_email, 'Participant', me, true)
  on conflict do nothing;

  delete from ws_holler where group_id = p_group and email = me;
  insert into ws_holler (group_id, email) values (new_g.id, me) on conflict (group_id, email) do update set beat_at = now();
  perform ws_holler_tell(p_group);
  perform ws_holler_tell(new_g.id);

  foreach v_rec in array v_here loop
    if v_rec <> me then
      perform ws_tell(array[v_rec], 'holler_move', jsonb_build_object('from_g', p_group, 'group', ws_group_json(new_g, v_rec)));
    end if;
  end loop;
  perform ws_tell(array[v_email], 'boot', '{}'::jsonb);
  perform ws_holler_call(new_g.id, v_email);
  return jsonb_build_object('upgraded', true, 'group', ws_group_json(new_g, me));
end $$;

create or replace function public.ws_holler_save_notes(
  p_group uuid, p_title text, p_notes text default '', p_transcript text default '',
  p_recording jsonb default null, p_duration_secs int default 0, p_attendees text[] default '{}'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_groups; pg ws_pages; v_title text; v_html text; v_att text[]; v_names text; v_dur text; v_msg text;
begin
  if not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  select * into g from ws_groups where id = p_group;
  v_title := left(trim(coalesce(p_title, '')), 180);
  if v_title = '' then v_title := coalesce(g.name, 'Holler') || ' — Notes'; end if;
  select coalesce(array_agg(distinct e), array[me]) into v_att
  from unnest(coalesce(p_attendees, '{}') || array[me]) e
  where exists (select 1 from ws_people p where p.email = e);
  select coalesce(string_agg(p.name, ', ' order by p.name), me) into v_names from ws_people p where p.email = any (v_att);
  v_dur := case when coalesce(p_duration_secs, 0) >= 60 then (p_duration_secs / 60)::text || 'm ' || lpad((p_duration_secs % 60)::text, 2, '0') || 's'
    when coalesce(p_duration_secs, 0) > 0 then p_duration_secs::text || 's' else '—' end;

  v_html := '<p><strong>Date:</strong> ' || to_char(now() at time zone 'Africa/Lagos', 'FMDD Mon YYYY, HH24:MI') || ' WAT'
    || ' &middot; <strong>Duration:</strong> ' || v_dur
    || ' &middot; <strong>Attendees:</strong> ' || replace(replace(replace(v_names, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</p>';
  if trim(coalesce(p_notes, '')) <> '' then
    v_html := v_html || '<h2>Notes &amp; action items</h2><p>' || replace(replace(replace(replace(trim(p_notes), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), E'\n', '<br>') || '</p>';
  end if;
  if p_recording is not null and coalesce(p_recording ->> 'name', '') <> '' then
    v_html := v_html || '<h2>Recording</h2><p>Saved file: <strong>' || replace(replace(replace(p_recording ->> 'name', '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</strong></p>';
  end if;
  if trim(coalesce(p_transcript, '')) <> '' then
    v_html := v_html || '<h2>Transcript</h2><pre>' || replace(replace(replace(trim(p_transcript), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</pre>';
  end if;

  insert into ws_pages (scope, group_id, chat_id, title, icon, content_html, plain, meeting_date, attendees, created_by, updated_by)
  values (
    'meeting',
    case when g.kind = 'project' then g.id else null end,
    g.id,
    v_title, '📝', v_html,
    ws_plain(v_title || ' ' || coalesce(p_notes, '') || ' ' || coalesce(p_transcript, '')),
    ws_today(), v_att, me, me
  ) returning * into pg;
  perform ws_tell(ws_page_watchers(pg), 'page', ws_page_meta(pg));

  if g.kind <> 'holler' then
    v_msg := '📝 **Meeting notes saved:** [' || v_title || '](/team?view=workspace&v=docs&pg=' || pg.id::text || ')';
    perform ws_send(gen_random_uuid(), p_group, v_msg, null,
      case when p_recording is not null and (p_recording ->> 'path') like p_group::text || '/%' then jsonb_build_array(p_recording) else '[]'::jsonb end,
      false, null, null, null);
  end if;
  return jsonb_build_object('page', ws_page_meta(pg), 'url_pg', pg.id);
end $$;

create or replace function public.ws_holler_guest_link(p_group uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h ws_scheduled_hollers; v_tok text;
begin
  if not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  select * into h from ws_scheduled_hollers where group_id = p_group and not cancelled order by starts_at desc limit 1;
  if found then
    if h.guest_token is null or h.guest_token = '' then
      v_tok := 'bot-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
      update ws_scheduled_hollers set guest_token = v_tok where id = h.id;
    else
      v_tok := h.guest_token;
    end if;
    return jsonb_build_object('code', h.code, 'guest_token', v_tok);
  end if;
  v_tok := 'bot-' || left(replace(p_group::text, '-', ''), 12);
  return jsonb_build_object('code', left(replace(p_group::text, '-', ''), 10), 'guest_token', v_tok);
end $$;

-- ── Scheduled Hollers (Google Meet-style calls ahead of time & instant links) ──
create or replace function public.ws_scheduled_holler_json(h public.ws_scheduled_hollers) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', h.id,
    'code', h.code,
    'g', h.group_id,
    'title', h.title,
    'notes', h.notes,
    'starts_at', h.starts_at,
    'duration_mins', h.duration_mins,
    'invitees', to_jsonb(coalesce(h.invitees, '{}')),
    'open_to_team', h.open_to_team,
    'calendar_event_id', h.calendar_event_id,
    'by', h.created_by,
    'at', h.created_at,
    'cancelled', h.cancelled,
    'live', case when h.group_id is null then 0 else (select count(*)::int from ws_holler x where x.group_id = h.group_id and x.beat_at > now() - interval '70 seconds') end
  )
$$;

create or replace function public.ws_hollers_scheduled_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  return (
    select coalesce(jsonb_agg(ws_scheduled_holler_json(h) order by h.starts_at asc), '[]')
    from ws_scheduled_hollers h
    where not h.cancelled
      and (h.starts_at > now() - interval '6 hours' or h.created_at > now() - interval '24 hours')
      and (h.created_by = me or me = any(coalesce(h.invitees, '{}')) or h.open_to_team or (h.group_id is not null and ws_in(h.group_id, me)) or is_team_admin())
  );
end $$;

create or replace function public.ws_holler_schedule_save(p_id uuid default null, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
  r ws_scheduled_hollers;
  old ws_scheduled_hollers;
  v_title text;
  v_notes text;
  v_starts timestamptz;
  v_dur int;
  v_open boolean;
  v_inv text[];
  v_gid uuid;
  v_code text;
  v_rec text;
  v_rem_at timestamptz;
  v_targets text[];
  v_j jsonb;
begin
  if p_id is null then
    v_title := left(trim(coalesce(p ->> 'title', '')), 140);
    if v_title = '' then v_title := 'Vernacular Holler'; end if;
    v_notes := left(coalesce(p ->> 'notes', ''), 2000);
    v_starts := coalesce(nullif(trim(coalesce(p ->> 'starts_at', '')), '')::timestamptz, now());
    v_dur := greatest(5, least(480, coalesce(nullif(p ->> 'duration_mins', '')::int, 30)));
    v_open := coalesce((p ->> 'open_to_team')::boolean, true);

    if jsonb_typeof(p -> 'invitees') = 'array' then
      select coalesce(array_agg(distinct e), '{}') into v_inv
      from jsonb_array_elements_text(p -> 'invitees') e
      where exists (select 1 from ws_team t where t.email = e);
    else
      v_inv := '{}'::text[];
    end if;

    v_gid := nullif(trim(coalesce(p ->> 'g', '')), '')::uuid;
    if v_gid is not null then
      if not ws_in(v_gid, me) then raise exception 'You are not in this group'; end if;
    else
      insert into ws_groups (kind, name, created_by) values ('holler', left(v_title, 60), me) returning id into v_gid;
      insert into ws_members (group_id, email, added_by, opened) values (v_gid, me, me, true) on conflict do nothing;
      foreach v_rec in array coalesce(v_inv, '{}') loop
        insert into ws_members (group_id, email, added_by, opened) values (v_gid, v_rec, me, false) on conflict do nothing;
      end loop;
    end if;

    v_code := 'vern-' || left(replace(gen_random_uuid()::text, '-', ''), 6);
    while exists (select 1 from ws_scheduled_hollers where code = v_code) loop
      v_code := 'vern-' || left(replace(gen_random_uuid()::text, '-', ''), 6);
    end loop;

    insert into ws_scheduled_hollers (code, group_id, title, notes, starts_at, duration_mins, invitees, open_to_team, created_by)
    values (v_code, v_gid, v_title, v_notes, v_starts, v_dur, coalesce(v_inv, '{}'), v_open, me)
    returning * into r;

    -- Schedule 10-minute-before Workspace + Email reminder if call is > 12 mins out
    if r.starts_at > now() + interval '12 minutes' then
      v_rem_at := r.starts_at - interval '10 minutes';
      select coalesce(array_agg(distinct e), '{}') into v_targets
        from unnest(array[me] || coalesce(r.invitees, '{}')) e
        where exists (select 1 from ws_team t where t.email = e);
      foreach v_rec in array coalesce(v_targets, '{}') loop
        insert into ws_reminders (kind, recipient, created_by, remind_at, label, note, target_type, target_id)
        values ('note', v_rec, me, v_rem_at, 'Holler starting in 10 min', r.title, 'holler', r.code);
      end loop;
    end if;

    v_j := ws_scheduled_holler_json(r);
    if r.open_to_team then
      v_targets := ws_everyone();
    else
      select coalesce(array_agg(distinct e), '{}') into v_targets
        from unnest(array[me] || coalesce(r.invitees, '{}') || ws_admins()) e
        where exists (select 1 from ws_team t where t.email = e);
    end if;
    perform ws_tell(v_targets, 'scheduled_holler', v_j);

    select coalesce(array_agg(distinct e), '{}') into v_targets
      from unnest(coalesce(r.invitees, '{}')) e
      where e <> me and exists (select 1 from ws_team t where t.email = e);
    if cardinality(v_targets) > 0 then
      perform ws_tell(v_targets, 'holler_invite', jsonb_build_object(
        'id', r.id, 'code', r.code, 'title', r.title, 'starts_at', r.starts_at, 'by', me));
    end if;
    return v_j;
  end if;

  select * into old from ws_scheduled_hollers where id = p_id and not cancelled;
  if not found then raise exception 'Scheduled Holler not found'; end if;
  if old.created_by <> me and not is_team_admin() then raise exception 'Only the host or an admin can edit this Holler'; end if;

  v_title := case when p ? 'title' then left(trim(coalesce(p ->> 'title', old.title)), 140) else old.title end;
  if v_title = '' then v_title := old.title; end if;
  v_notes := case when p ? 'notes' then left(coalesce(p ->> 'notes', ''), 2000) else old.notes end;
  v_starts := case when p ? 'starts_at' and nullif(trim(coalesce(p ->> 'starts_at', '')), '') is not null then (p ->> 'starts_at')::timestamptz else old.starts_at end;
  v_dur := case when p ? 'duration_mins' then greatest(5, least(480, coalesce(nullif(p ->> 'duration_mins', '')::int, old.duration_mins))) else old.duration_mins end;
  v_open := case when p ? 'open_to_team' then coalesce((p ->> 'open_to_team')::boolean, old.open_to_team) else old.open_to_team end;
  v_inv := old.invitees;
  if p ? 'invitees' and jsonb_typeof(p -> 'invitees') = 'array' then
    select coalesce(array_agg(distinct e), '{}') into v_inv
    from jsonb_array_elements_text(p -> 'invitees') e
    where exists (select 1 from ws_team t where t.email = e);
  end if;

  update ws_scheduled_hollers set
    title = v_title, notes = v_notes, starts_at = v_starts, duration_mins = v_dur,
    invitees = coalesce(v_inv, '{}'), open_to_team = v_open
  where id = p_id returning * into r;

  v_j := ws_scheduled_holler_json(r);
  if r.open_to_team then v_targets := ws_everyone();
  else
    select coalesce(array_agg(distinct e), '{}') into v_targets
      from unnest(array[r.created_by] || coalesce(r.invitees, '{}') || ws_members_of(r.group_id) || ws_admins()) e
      where exists (select 1 from ws_team t where t.email = e);
    -- it leaves the list of anyone who could see it before
    perform ws_tell(array(select e from unnest(ws_everyone()) e where not (e = any (v_targets))), 'scheduled_holler', jsonb_build_object('id', r.id, 'cancelled', true));
  end if;
  perform ws_tell(v_targets, 'scheduled_holler', v_j);
  return v_j;
end $$;

create or replace function public.ws_holler_schedule_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); h ws_scheduled_hollers;
begin
  select * into h from ws_scheduled_hollers where id = p_id and not cancelled;
  if not found then raise exception 'Scheduled Holler not found'; end if;
  if h.created_by <> me and not is_team_admin() then raise exception 'Only the host or an admin can cancel this Holler'; end if;
  update ws_scheduled_hollers set cancelled = true where id = p_id;
  delete from ws_reminders where target_type = 'holler' and target_id = h.code and sent_at is null;
  perform ws_tell(ws_everyone(), 'scheduled_holler', jsonb_build_object('id', p_id, 'cancelled', true));
end $$;

create or replace function public.ws_holler_schedule_join(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
  h ws_scheduled_hollers;
  g ws_groups;
  v_code text := lower(trim(coalesce(p_code, '')));
begin
  select * into h from ws_scheduled_hollers where code = v_code and not cancelled for update;
  if not found then raise exception 'That Holler link was cancelled or does not exist'; end if;
  if not (h.open_to_team or h.created_by = me or me = any(coalesce(h.invitees, '{}')) or is_team_admin()) then
    raise exception 'You are not invited to this Holler';
  end if;
  select * into g from ws_groups where id = h.group_id;
  -- being in a group's chat opens its messages and files, so a call that people outside the group can join
  -- gets a room of its own. Nobody is ever added to a project, team or direct chat by a call link.
  if g.id is null or (g.kind <> 'holler' and (not ws_in(g.id, me)
      or exists (select 1 from unnest(h.invitees) e where not (e = any (ws_members_of(g.id))))
      or (h.open_to_team and exists (select 1 from ws_team t where not (t.email = any (ws_members_of(g.id))))))) then
    insert into ws_groups (kind, name, created_by) values ('holler', left(h.title, 60), h.created_by) returning * into g;
    update ws_scheduled_hollers set group_id = g.id where id = h.id returning * into h;
  end if;
  if g.kind = 'holler' then
    insert into ws_members (group_id, email, added_by, opened) values (g.id, me, h.created_by, true) on conflict do nothing;
  end if;
  return jsonb_build_object('holler', ws_scheduled_holler_json(h), 'group', ws_group_json(g, me));
end $$;

create or replace function public.ws_holler_schedule_cal_link(p_id uuid, p_event_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); h ws_scheduled_hollers;
begin
  select * into h from ws_scheduled_hollers where id = p_id and not cancelled;
  if not found then raise exception 'Scheduled Holler not found'; end if;
  if h.created_by <> me and not is_team_admin() then raise exception 'Only the host or an admin can link a calendar event'; end if;
  update ws_scheduled_hollers set calendar_event_id = nullif(trim(coalesce(p_event_id, '')), '') where id = p_id returning * into h;
  return ws_scheduled_holler_json(h);
end $$;

-- ── Integrations & Live Calendar Feed (.ics) + Google OAuth Token Helpers ──
create or replace function public.ws_integrations_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); v_tok text;
begin
  insert into ws_integrations (email, provider, status, account_label, calendar_token)
  values (me, 'ical_feed', 'connected', 'Personal calendar feed', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (email, provider) do nothing;
  select calendar_token into v_tok from ws_integrations where email = me and provider = 'ical_feed';
  if v_tok is null or v_tok = '' then
    v_tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update ws_integrations set calendar_token = v_tok where email = me and provider = 'ical_feed';
  end if;
  return jsonb_build_object(
    'ical_token', v_tok,
    'mine', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'provider', i.provider, 'status', i.status,
      'account_label', i.account_label, 'scopes', to_jsonb(i.scopes),
      'config', i.config, 'connected_at', i.connected_at, 'updated_at', i.updated_at
    ) order by i.provider), '[]') from ws_integrations i where i.email = me),
    'workspace', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'provider', i.provider, 'status', i.status,
      -- the address works like a password, so only admins see it
      'account_label', i.account_label, 'config', case when is_team_admin() then i.config else i.config - 'url' end,
      'connected_at', i.connected_at, 'updated_at', i.updated_at
    ) order by i.provider), '[]') from ws_integrations i where i.email = 'workspace')
  );
end $$;

create or replace function public.ws_integration_save(
  p_provider text,
  p_config jsonb default '{}'::jsonb,
  p_label text default '',
  p_status text default 'connected',
  p_workspace boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
  v_owner text;
  v_status text := case when p_status in ('connected','disconnected','error') then p_status else 'connected' end;
  r ws_integrations;
begin
  if p_workspace and not is_team_admin() then raise exception 'Only admins can configure workspace integrations'; end if;
  if p_provider not in ('google_calendar','google_drive','gmail','ical_feed','zapier','slack','make','meeting_notes','figma','webhook') then
    raise exception 'Unknown integration provider';
  end if;
  v_owner := case when p_workspace then 'workspace' else me end;
  insert into ws_integrations (email, provider, status, account_label, config, updated_at)
  values (v_owner, p_provider, v_status, left(trim(coalesce(p_label, '')), 120), coalesce(p_config, '{}'::jsonb), now())
  on conflict (email, provider) do update set
    status = excluded.status,
    account_label = case when excluded.account_label <> '' then excluded.account_label else ws_integrations.account_label end,
    config = coalesce(ws_integrations.config, '{}'::jsonb) || coalesce(excluded.config, '{}'::jsonb),
    updated_at = now()
  returning * into r;
  return jsonb_build_object(
    'id', r.id, 'provider', r.provider, 'status', r.status,
    'account_label', r.account_label, 'config', r.config,
    'connected_at', r.connected_at, 'updated_at', r.updated_at, 'workspace', p_workspace);
end $$;

create or replace function public.ws_integration_disconnect(p_provider text, p_workspace boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); v_owner text;
begin
  if p_workspace and not is_team_admin() then raise exception 'Only admins can disconnect workspace integrations'; end if;
  v_owner := case when p_workspace then 'workspace' else me end;
  update ws_integrations set status = 'disconnected', tokens = '{}'::jsonb, updated_at = now()
  where email = v_owner and provider = p_provider;
end $$;

create or replace function public.ws_job_ics_feed(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_email text; v_name text;
begin
  select i.email into v_email from ws_integrations i
  join ws_team t on t.email = i.email
  where i.provider = 'ical_feed' and i.calendar_token = p_token and i.status = 'connected' limit 1;
  if v_email is null then return null; end if;
  select name into v_name from ws_people where email = v_email;
  return jsonb_build_object(
    'email', v_email,
    'name', coalesce(v_name, split_part(v_email, '@', 1)),
    'hollers', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', h.id, 'code', h.code, 'title', h.title, 'notes', h.notes,
      'starts_at', h.starts_at, 'duration_mins', h.duration_mins
    ) order by h.starts_at asc), '[]')
      from ws_scheduled_hollers h
      where not h.cancelled and h.starts_at > now() - interval '7 days'
        and (h.created_by = v_email or v_email = any(coalesce(h.invitees, '{}')) or h.open_to_team)),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'title', t.title, 'desc', t.description,
      'due', t.due_date, 'due_time', t.due_time, 'status', t.status
    ) order by t.due_date asc), '[]')
      from ws_tasks t
      where not t.archived and t.status <> 'done' and t.due_date is not null
        and (v_email = any(t.responsible) or v_email = any(t.informed) or t.created_by = v_email))
  );
end $$;

create or replace function public.ws_job_oauth_save(
  p_email text, p_provider text, p_label text, p_scopes text[], p_tokens jsonb
) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(coalesce(p_email, '')));
begin
  insert into ws_integrations (email, provider, status, account_label, scopes, tokens, updated_at)
  values (e, p_provider, 'connected', left(trim(coalesce(p_label, '')), 120), coalesce(p_scopes, '{}'), coalesce(p_tokens, '{}'::jsonb), now())
  on conflict (email, provider) do update set
    status = 'connected',
    account_label = excluded.account_label,
    scopes = excluded.scopes,
    tokens = coalesce(ws_integrations.tokens, '{}'::jsonb) || coalesce(excluded.tokens, '{}'::jsonb),
    updated_at = now();
end $$;

create or replace function public.ws_job_oauth_get(p_email text, p_provider text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'status', status, 'account_label', account_label, 'scopes', to_jsonb(scopes), 'config', config, 'tokens', tokens)
  from ws_integrations where email = lower(trim(coalesce(p_email, ''))) and provider = p_provider and status = 'connected' limit 1
$$;

-- ── Alerts on a phone or computer ───────────────────────────────────────────────────────────
create or replace function public.ws_push_save(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
begin
  insert into ws_push (endpoint, email, keys) values (p ->> 'endpoint', me, p -> 'keys') on conflict (endpoint) do update set email = me, keys = excluded.keys, added_at = now();
end $$;
create or replace function public.ws_push_drop(p_endpoint text) returns void language sql security definer set search_path = public as $$
  delete from ws_push where endpoint = p_endpoint and email = ws_me()
$$;

-- ── Tasks, subtasks, accountability and recurring rules ─────────────────────────────────────
create or replace function public.ws_can_all_tasks(p_email text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select ws_has_space('all_tasks', p_email)
$$;
create or replace function public.ws_all_tasks_users() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(email), '{}') from ws_team where is_admin or can_all_tasks or 'all_tasks' = any (ws_spaces)
$$;
create or replace function public.ws_task_ok(t public.ws_tasks, p_email text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select ws_ok() and (
    ws_can_all_tasks(coalesce(p_email, public.current_email()))
    or coalesce(p_email, public.current_email()) = any (t.responsible)
    or coalesce(p_email, public.current_email()) = any (t.informed)
    or t.created_by = coalesce(p_email, public.current_email())
    or (t.parent_id is not null and exists (
      select 1 from ws_tasks p where p.id = t.parent_id and not p.archived and (
        coalesce(p_email, public.current_email()) = any (p.responsible)
        or coalesce(p_email, public.current_email()) = any (p.informed)
        or p.created_by = coalesce(p_email, public.current_email())))))
$$;
create or replace function public.ws_task_watchers(t public.ws_tasks) returns text[]
language sql stable security definer set search_path = public as $$
  select (select coalesce(array_agg(distinct e), '{}')
    from unnest(ws_all_tasks_users() || t.responsible || t.informed || array[t.created_by]) e
    where exists (select 1 from ws_team x where x.email = e))
$$;
create or replace function public.ws_compute_remind_at(p_due date, p_time text, p_remind text) returns timestamptz
language plpgsql immutable as $$
declare base timestamptz;
begin
  if p_due is null or coalesce(p_remind, 'none') = 'none' then return null; end if;
  if p_remind = 'on_day' then return (p_due + time '09:00') at time zone 'Africa/Lagos'; end if;
  if p_remind = '1d' then return ((p_due - 1) + time '09:00') at time zone 'Africa/Lagos'; end if;
  if p_remind = '2d' then return ((p_due - 2) + time '09:00') at time zone 'Africa/Lagos'; end if;
  if p_remind = '1w' then return ((p_due - 7) + time '09:00') at time zone 'Africa/Lagos'; end if;
  base := (p_due + coalesce(nullif(p_time, '')::time, time '09:00')) at time zone 'Africa/Lagos';
  return case p_remind
    when 'at_time' then base
    when '5m'  then base - interval '5 minutes'
    when '10m' then base - interval '10 minutes'
    when '15m' then base - interval '15 minutes'
    when '30m' then base - interval '30 minutes'
    when '1h'  then base - interval '1 hour'
    when '2h'  then base - interval '2 hours'
    else null
  end;
end $$;
create or replace function public.ws_remind_label(p_remind text) returns text
language sql immutable as $$
  select case coalesce(p_remind, 'none')
    when 'at_time' then 'At time of event'
    when '5m'      then '5 minutes before'
    when '10m'     then '10 minutes before'
    when '15m'     then '15 minutes before'
    when '30m'     then '30 minutes before'
    when '1h'      then '1 hour before'
    when '2h'      then '2 hours before'
    when 'on_day'  then 'On day of event (9:00 am)'
    when '1d'      then '1 day before (9:00 am)'
    when '2d'      then '2 days before (9:00 am)'
    when '1w'      then '1 week before (9:00 am)'
    else ''
  end
$$;
create or replace function public.ws_sync_task_reminders(t public.ws_tasks) returns void
language plpgsql security definer set search_path = public as $$
declare ra timestamptz; rec text; targets text[];
begin
  delete from ws_reminders where task_id = t.id and kind = 'due' and sent_at is null;
  if t.archived or t.status = 'done' or t.due_date is null or coalesce(t.remind, 'none') = 'none' then return; end if;
  ra := ws_compute_remind_at(t.due_date, t.due_time, t.remind);
  if ra is null then return; end if;
  select coalesce(array_agg(distinct e), '{}') into targets
    from unnest(case when cardinality(t.responsible) + cardinality(t.informed) > 0 then t.responsible || t.informed else array[t.created_by] end) e
    where exists (select 1 from ws_team x where x.email = e);
  foreach rec in array targets loop
    insert into ws_reminders (task_id, kind, recipient, created_by, remind_at, label, note)
    values (t.id, 'due', rec, t.updated_by, ra, ws_remind_label(t.remind), t.title);
  end loop;
end $$;
create or replace function public.ws_task_json(t public.ws_tasks) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', t.id, 'g', t.group_id, 'p', t.parent_id, 'src', t.source_msg, 'mtg', t.meeting_id,
    'title', t.title, 'desc', t.description, 'status', t.status, 'priority', t.priority,
    'due', t.due_date, 'due_time', t.due_time, 'remind', t.remind, 'remind_at', ws_compute_remind_at(t.due_date, t.due_time, t.remind),
    'cal_id', t.calendar_event_id,
    'done_at', t.completed_at, 'who', to_jsonb(t.responsible), 'inf', to_jsonb(t.informed),
    'tags', to_jsonb(t.desk_tags), 'ext_why', t.extension_reason, 'pos', t.position,
    'by', t.created_by, 'at', t.created_at, 'upd', t.updated_at, 'upd_by', t.updated_by,
    'archived', t.archived,
    'ext', (select count(*)::int from ws_task_due_log l where l.task_id = t.id),
    'comments', (select count(*)::int from ws_task_comments c where c.task_id = t.id and not c.deleted),
    'sub_total', (select count(*)::int from ws_tasks s where s.parent_id = t.id and not s.archived),
    'sub_done', (select count(*)::int from ws_tasks s where s.parent_id = t.id and not s.archived and s.status = 'done'),
    'days_late', case when t.due_date is null then null
      when t.status = 'done' and t.completed_at is not null then greatest(0, ((t.completed_at at time zone 'Africa/Lagos')::date - t.due_date))
      else greatest(0, (ws_today() - t.due_date)) end,
    'days_to_done', case when t.completed_at is not null then greatest(0, ((t.completed_at at time zone 'Africa/Lagos')::date - (t.created_at at time zone 'Africa/Lagos')::date)) end,
    'on_time', case when t.due_date is not null and t.status = 'done' and t.completed_at is not null then ((t.completed_at at time zone 'Africa/Lagos')::date <= t.due_date) end)
$$;
create or replace function public.ws_task_cal_link(p_id uuid, p_event_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); tk ws_tasks;
begin
  select * into tk from ws_tasks where id = p_id and not archived;
  if not found or not ws_task_ok(tk, me) then raise exception 'Task not found'; end if;
  update ws_tasks set calendar_event_id = nullif(trim(coalesce(p_event_id, '')), '') where id = p_id returning * into tk;
  return ws_task_json(tk);
end $$;

create or replace function public.ws_tasks_list(p_group uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if p_group is not null and not ws_in(p_group) then raise exception 'You are not in this group'; end if;
  return (select coalesce(jsonb_agg(ws_task_json(t) order by (t.status = 'done'), t.due_date nulls last, t.position, t.created_at desc), '[]')
    from ws_tasks t where not t.archived and (p_group is null or t.group_id = p_group) and ws_task_ok(t, me));
end $$;
create or replace function public.ws_task_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me(); t ws_tasks;
begin
  select * into t from ws_tasks where id = p_id and not archived;
  if not found or not ws_task_ok(t, me) then raise exception 'That task is not here any more'; end if;
  return jsonb_build_object(
    'task', ws_task_json(t),
    'due_log', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'old', l.old_due, 'new', l.new_due, 'reason', l.reason, 'by', l.changed_by, 'at', l.changed_at) order by l.changed_at desc), '[]')
      from ws_task_due_log l where l.task_id = p_id),
    'reminders', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'to', r.recipient, 'by', r.created_by, 'at', r.remind_at, 'label', r.label, 'note', r.note, 'sent', r.sent_at is not null) order by r.remind_at), '[]')
      from ws_reminders r where r.task_id = p_id and r.sent_at is null and (r.recipient = me or r.created_by = me or ws_can_all_tasks(me))),
    'comments', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'u', c.author, 'x', c.body, 'at', c.created_at, 'edited', c.edited_at) order by c.created_at), '[]')
      from ws_task_comments c where c.task_id = p_id and not c.deleted));
end $$;
create or replace function public.ws_task_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); t ws_tasks; had ws_tasks;
  v_title text; v_desc text; v_status text; v_pri text; v_due date; v_due_time text; v_remind text; v_group uuid; v_parent uuid; v_src uuid; v_mtg uuid;
  v_who text[]; v_inf text[]; v_tags text[]; v_why text; v_pos double precision;
  added text[]; added_inf text[]; j jsonb;
begin
  if p_id is not null then
    select * into had from ws_tasks where id = p_id and not archived;
    if not found or not ws_task_ok(had, me) then raise exception 'That task is not here any more'; end if;
  end if;
  v_title := trim(coalesce(p ->> 'title', had.title, ''));
  if v_title = '' then raise exception 'Give the task a name'; end if;
  if length(v_title) > 200 then raise exception 'Task name is too long'; end if;
  v_desc := coalesce(p ->> 'desc', had.description, '');
  v_status := coalesce(p ->> 'status', had.status, 'not_started');
  if v_status not in ('not_started','up_next','on_hold','in_progress','in_review','done') then raise exception 'Invalid task status'; end if;
  v_pri := coalesce(p ->> 'priority', had.priority, 'medium');
  if v_pri not in ('high','medium','low') then raise exception 'Invalid priority'; end if;
  v_group := case when p ? 'g' then nullif(p ->> 'g', '')::uuid else had.group_id end;
  if v_group is not null then
    if not exists (select 1 from ws_groups where id = v_group and kind = 'project' and closed_at is null) then
      raise exception 'Attach the task to an ongoing project, or keep it as a personal task';
    end if;
    if not ws_can_all_tasks(me) and not ws_in(v_group) then raise exception 'You are not in that project'; end if;
  end if;
  v_parent := case when p ? 'p' then nullif(p ->> 'p', '')::uuid else had.parent_id end;
  if v_parent is not null then
    if v_parent = p_id then raise exception 'A task cannot be its own subtask'; end if;
    if not exists (select 1 from ws_tasks x where x.id = v_parent and not x.archived and ws_task_ok(x, me)) then raise exception 'Parent task not found'; end if;
    if p_id is not null and exists (
      with recursive up as (select id, parent_id from ws_tasks where id = v_parent union all select x.id, x.parent_id from ws_tasks x join up on x.id = up.parent_id)
      select 1 from up where id = p_id) then raise exception 'Subtask loop is not allowed'; end if;
  end if;
  v_src := case when p_id is null and p ? 'src' then nullif(p ->> 'src', '')::uuid else had.source_msg end;
  v_mtg := case when p ? 'mtg' then nullif(p ->> 'mtg', '')::uuid else had.meeting_id end;
  v_due := case when p ? 'due' then nullif(p ->> 'due', '')::date else had.due_date end;
  v_due_time := case when v_due is null then null when p ? 'due_time' then nullif(trim(coalesce(p ->> 'due_time', '')), '') else had.due_time end;
  if v_due_time is not null and v_due_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Enter a valid time (HH:MM)'; end if;
  v_remind := case when v_due is null then 'none' when p ? 'remind' then coalesce(nullif(trim(coalesce(p ->> 'remind', '')), ''), 'none') else coalesce(had.remind, 'none') end;
  if v_remind not in ('none','at_time','5m','10m','15m','30m','1h','2h','on_day','1d','2d','1w') then raise exception 'Choose a valid reminder time'; end if;
  v_why := case when p ? 'ext_why' then nullif(trim(coalesce(p ->> 'ext_why', '')), '') else had.extension_reason end;
  if v_why is not null and v_why not in ('Client delay','Scope change','Dependency','Owner delay') then raise exception 'Choose a valid extension reason'; end if;
  v_who := case when p ? 'who' then coalesce((select array_agg(distinct e) from jsonb_array_elements_text(coalesce(p -> 'who', '[]')) e where exists (select 1 from ws_team x where x.email = e)), '{}') else coalesce(had.responsible, '{}') end;
  v_inf := case when p ? 'inf' then coalesce((select array_agg(distinct e) from jsonb_array_elements_text(coalesce(p -> 'inf', '[]')) e where exists (select 1 from ws_team x where x.email = e)), '{}') else coalesce(had.informed, '{}') end;
  v_tags := case when p ? 'tags' then coalesce((select array_agg(distinct lower(trim(x))) from jsonb_array_elements_text(coalesce(p -> 'tags', '[]')) x where trim(x) <> '' and length(trim(x)) <= 24), '{}') else coalesce(had.desk_tags, '{}') end;
  v_pos := case when p ? 'pos' then (p ->> 'pos')::double precision else coalesce(had.position, 0) end;

  if p_id is null then
    if v_group is null and cardinality(v_who) = 0 then
      v_who := array[me];
    elsif not ws_can_all_tasks(me) and cardinality(v_who) = 0 and cardinality(v_inf) = 0 then
      v_who := array[me];
    end if;
    insert into ws_tasks (group_id, parent_id, source_msg, meeting_id, title, description, status, priority, due_date, due_time, remind, completed_at, responsible, informed, desk_tags, extension_reason, position, plain, created_by, updated_by)
    values (v_group, v_parent, v_src, v_mtg, v_title, v_desc, v_status, v_pri, v_due, v_due_time, v_remind, case when v_status = 'done' then now() end, v_who, v_inf, v_tags, v_why, v_pos, ws_plain(v_title || ' ' || v_desc), me, me)
    returning * into t;
    added := array(select e from unnest(v_who) e where e <> me);
    added_inf := array(select e from unnest(v_inf) e where e <> me and not (e = any (v_who)));
  else
    -- log deadline extensions automatically
    if had.due_date is not null and v_due is not null and v_due > had.due_date then
      insert into ws_task_due_log (task_id, old_due, new_due, reason, changed_by) values (p_id, had.due_date, v_due, v_why, me);
    end if;
    update ws_tasks set
      group_id = v_group, parent_id = v_parent, meeting_id = v_mtg, title = v_title, description = v_desc,
      status = v_status, priority = v_pri, due_date = v_due, due_time = v_due_time, remind = v_remind,
      completed_at = case when v_status = 'done' and had.status <> 'done' then now() when v_status <> 'done' then null else had.completed_at end,
      responsible = v_who, informed = v_inf, desk_tags = v_tags, extension_reason = v_why,
      position = v_pos, plain = ws_plain(v_title || ' ' || v_desc), updated_at = clock_timestamp(), updated_by = me
    where id = p_id returning * into t;
    added := array(select e from unnest(v_who) e where e <> me and not (e = any (had.responsible)));
    added_inf := array(select e from unnest(v_inf) e where e <> me and not (e = any (had.informed)) and not (e = any (v_who)));
  end if;

  perform ws_sync_task_reminders(t);
  j := ws_task_json(t);
  perform ws_tell(
    (select coalesce(array_agg(distinct e), '{}') from unnest(ws_task_watchers(t) || coalesce(had.responsible, '{}') || coalesce(had.informed, '{}')) e where exists (select 1 from ws_team x where x.email = e)),
    'task', j);
  if cardinality(added) > 0 then
    perform ws_tell(added, 'task_ping', jsonb_build_object('id', t.id, 'title', t.title, 'by', me, 'kind', 'assigned'));
    perform ws_job(jsonb_build_object('job', 'task', 'id', t.id, 'title', t.title, 'to', to_jsonb(added), 'by', me, 'kind', 'assigned'));
  end if;
  if cardinality(added_inf) > 0 then
    perform ws_tell(added_inf, 'task_ping', jsonb_build_object('id', t.id, 'title', t.title, 'by', me, 'kind', 'informed'));
  end if;
  -- fire expressive task automations (with recursion depth guard inside ws_auto_fire)
  if p_id is null then
    perform ws_auto_fire('tasks', null, 'item_created', '{}'::jsonb, j, me);
  else
    perform ws_auto_fire('tasks', null, 'item_updated', ws_task_json(had), j, me);
    if t.parent_id is not null and t.status = 'done' and had.status <> 'done' then
      if not exists (select 1 from ws_tasks x where x.parent_id = t.parent_id and not x.archived and x.status <> 'done') then
        perform ws_auto_fire('tasks', null, 'all_subtasks_done', '{}'::jsonb,
          (select ws_task_json(pt) from ws_tasks pt where pt.id = t.parent_id), me);
      end if;
    end if;
  end if;
  return j;
end $$;
create or replace function public.ws_task_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); t ws_tasks; w text[];
begin
  select * into t from ws_tasks where id = p_id and not archived;
  if not found or not ws_task_ok(t, me) then raise exception 'That task is not here any more'; end if;
  w := ws_task_watchers(t);
  with recursive tree as (select id from ws_tasks where id = p_id union all select x.id from ws_tasks x join tree on x.parent_id = tree.id)
  update ws_tasks set archived = true, updated_at = now(), updated_by = me where id in (select id from tree);
  delete from ws_reminders where task_id = p_id and sent_at is null;
  perform ws_tell(w, 'task', jsonb_build_object('id', p_id, 'archived', true));
end $$;
drop function if exists public.ws_task_comment(uuid, text);
create or replace function public.ws_task_comment(p_task uuid, p_body text, p_reminders jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); t ws_tasks; c ws_task_comments; m text[]; notify text[]; j jsonb;
  rem jsonb; ra timestamptz; rto text[]; rec text;
begin
  select * into t from ws_tasks where id = p_task and not archived;
  if not found or not ws_task_ok(t, me) then raise exception 'That task is not here any more'; end if;
  p_body := trim(both E' \n\t' from coalesce(p_body, ''));
  if p_body = '' then raise exception 'Write something first'; end if;
  select coalesce(array_agg(distinct x[1]), '{}') into m from regexp_matches(p_body, '@\[([^\]\s]+)\]', 'g') x where exists (select 1 from ws_team z where z.email = x[1]) and x[1] <> me;
  insert into ws_task_comments (task_id, author, body, mentions) values (p_task, me, p_body, m) returning * into c;
  -- schedule any inline @date reminders attached to this comment (supports explicit recipients for Remind me vs Remind us)
  if jsonb_typeof(coalesce(p_reminders, '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(p_reminders, '[]'::jsonb)) > 0 then
    for rem in select * from jsonb_array_elements(p_reminders) loop
      ra := nullif(trim(coalesce(rem ->> 'remind_at', '')), '')::timestamptz;
      if ra is not null then
        if rem ? 'recipients' and jsonb_typeof(rem -> 'recipients') = 'array' and jsonb_array_length(rem -> 'recipients') > 0 then
          select coalesce(array_agg(distinct e), '{}') into rto from jsonb_array_elements_text(rem -> 'recipients') e where exists (select 1 from ws_team z where z.email = e);
        else
          select coalesce(array_agg(distinct e), '{}') into rto from unnest(array[me] || m) e where exists (select 1 from ws_team z where z.email = e);
        end if;
        if cardinality(rto) = 0 then rto := array[me]; end if;
        foreach rec in array rto loop
          insert into ws_reminders (task_id, comment_id, kind, recipient, created_by, remind_at, label, note)
          values (p_task, c.id, 'comment', rec, me, ra, left(coalesce(rem ->> 'label', 'Comment reminder'), 120), left(ws_words(p_body), 400));
        end loop;
      end if;
    end loop;
  end if;
  update ws_tasks set updated_at = clock_timestamp(), updated_by = me where id = p_task returning * into t;
  j := jsonb_build_object('id', c.id, 'task', p_task, 'u', c.author, 'x', c.body, 'at', c.created_at);
  perform ws_tell(ws_task_watchers(t), 'task_comment', j);
  perform ws_tell(ws_task_watchers(t), 'task', ws_task_json(t));
  select coalesce(array_agg(distinct e), '{}') into notify from unnest(m || t.responsible || t.informed) e where e <> me and exists (select 1 from ws_team z where z.email = e);
  if cardinality(notify) > 0 then
    perform ws_tell(notify, 'task_ping', jsonb_build_object('id', t.id, 'title', t.title, 'by', me, 'kind', 'comment', 'text', left(ws_words(p_body), 160)));
    perform ws_job(jsonb_build_object('job', 'task', 'id', t.id, 'title', t.title, 'to', to_jsonb(notify), 'by', me, 'kind', 'comment', 'text', left(ws_words(p_body), 300)));
  end if;
  perform ws_auto_fire('tasks', null, 'comment_added', '{}'::jsonb, ws_task_json(t), me, jsonb_build_object('comment', left(ws_words(p_body), 300)));
  return j;
end $$;
create or replace function public.ws_reminder_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); r ws_reminders;
begin
  delete from ws_reminders
  where id = p_id and (recipient = me or created_by = me or (task_id is not null and ws_can_all_tasks(me)))
  returning * into r;
  if not found then raise exception 'Reminder not found'; end if;
  if r.message_id is not null then
    perform ws_tell((select coalesce(array_agg(distinct e), '{}') from unnest(array[r.recipient, r.created_by]) e),
      'message_reminders', jsonb_build_object('g', r.group_id, 'm', r.message_id));
  end if;
end $$;
create or replace function public.ws_task_comment_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); c ws_task_comments; t ws_tasks;
begin
  update ws_task_comments set deleted = true where id = p_id and author = me returning * into c;
  if not found then raise exception 'You can only delete your own comments'; end if;
  select * into t from ws_tasks where id = c.task_id;
  if found then
    perform ws_tell(ws_task_watchers(t), 'task_comment', jsonb_build_object('id', p_id, 'task', c.task_id, 'gone', true));
    perform ws_tell(ws_task_watchers(t), 'task', ws_task_json(t));
  end if;
end $$;
create or replace function public.ws_task_rules_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if not ws_can_all_tasks(me) then raise exception 'Only people with All Tasks access can view automations'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'title', r.title, 'desc', r.description, 'g', r.group_id,
    'who', to_jsonb(r.responsible), 'inf', to_jsonb(r.informed), 'tags', to_jsonb(r.desk_tags),
    'priority', r.priority, 'cadence', r.cadence, 'dow', r.day_of_week, 'dom', r.day_of_month,
    'hour', r.hour_lagos, 'due_offset', r.due_offset, 'active', r.active, 'last', r.last_run_at, 'by', r.created_by
  ) order by r.created_at desc), '[]') from ws_task_rules r);
end $$;
create or replace function public.ws_task_rule_save(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); r ws_task_rules; v_title text := trim(coalesce(p ->> 'title', '')); v_g uuid := nullif(p ->> 'g', '')::uuid;
  v_who text[]; v_inf text[]; v_tags text[];
begin
  if not ws_can_all_tasks(me) then raise exception 'Only admins or people with All Tasks access can manage automations'; end if;
  if v_title = '' then raise exception 'Give the recurring task a name'; end if;
  if v_g is not null and not exists (select 1 from ws_groups where id = v_g and kind = 'project' and closed_at is null) then
    raise exception 'Attach the automation to an ongoing project, or keep it as a personal task';
  end if;
  v_who := coalesce((select array_agg(distinct e) from jsonb_array_elements_text(coalesce(p -> 'who', '[]')) e where exists (select 1 from ws_team x where x.email = e)), '{}');
  v_inf := coalesce((select array_agg(distinct e) from jsonb_array_elements_text(coalesce(p -> 'inf', '[]')) e where exists (select 1 from ws_team x where x.email = e)), '{}');
  v_tags := coalesce((select array_agg(distinct lower(trim(x))) from jsonb_array_elements_text(coalesce(p -> 'tags', '[]')) x where trim(x) <> ''), '{}');
  if p_id is null then
    insert into ws_task_rules (title, description, group_id, responsible, informed, desk_tags, priority, cadence, day_of_week, day_of_month, hour_lagos, due_offset, active, created_by)
    values (v_title, coalesce(p ->> 'desc', ''), v_g, v_who, v_inf, v_tags, coalesce(p ->> 'priority', 'medium'),
      coalesce(p ->> 'cadence', 'weekly'), coalesce((p ->> 'dow')::int, 1), coalesce((p ->> 'dom')::int, 1),
      coalesce((p ->> 'hour')::int, 9), coalesce((p ->> 'due_offset')::int, 0), coalesce((p ->> 'active')::boolean, true), me)
    returning * into r;
  else
    update ws_task_rules set title = v_title, description = coalesce(p ->> 'desc', ''), group_id = v_g,
      responsible = v_who, informed = v_inf, desk_tags = v_tags, priority = coalesce(p ->> 'priority', 'medium'),
      cadence = coalesce(p ->> 'cadence', 'weekly'), day_of_week = coalesce((p ->> 'dow')::int, 1),
      day_of_month = coalesce((p ->> 'dom')::int, 1), hour_lagos = coalesce((p ->> 'hour')::int, 9),
      due_offset = coalesce((p ->> 'due_offset')::int, 0), active = coalesce((p ->> 'active')::boolean, true)
    where id = p_id returning * into r;
    if not found then raise exception 'Recurring rule not found'; end if;
  end if;
  return r.id;
end $$;
create or replace function public.ws_task_rule_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me();
begin
  if not ws_can_all_tasks(me) then raise exception 'Only admins or people with All Tasks access can manage automations'; end if;
  delete from ws_task_rules where id = p_id;
end $$;
-- ── Phase 2: Project inline metadata & Deliverables tracker ─────────────────────────────────
create or replace function public.ws_project_meta(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_groups; v_stage text; v_lead text; v_mgr text; v_mgrs text[]; v_start date; v_end date;
begin
  select * into g from ws_groups where id = p_id and kind = 'project';
  if not found or (not ws_in(p_id) and not ws_can_all_tasks(me)) then raise exception 'Project not found'; end if;
  if not is_line_manager() and not is_team_admin() and g.project_lead is distinct from me and not (me = any (g.managers_assigned)) then
    raise exception 'Only line managers or the project lead can update project details';
  end if;
  v_stage := case when p ? 'stage' then coalesce(nullif(trim(coalesce(p ->> 'stage', '')), ''), 'in_progress') else g.stage end;
  if v_stage not in ('idea','planning','in_progress','pending','completed','archived') then raise exception 'Choose a valid project stage'; end if;
  v_lead := case when p ? 'lead' then nullif(trim(coalesce(p ->> 'lead', '')), '') else g.project_lead end;
  if v_lead is not null and not exists (select 1 from ws_team t where t.email = v_lead) then v_lead := null; end if;
  if p ? 'mgrs' and jsonb_typeof(p -> 'mgrs') = 'array' then
    select coalesce(array_agg(distinct e), '{}') into v_mgrs from jsonb_array_elements_text(p -> 'mgrs') e where exists (select 1 from ws_team t where t.email = e);
    v_mgr := v_mgrs[1];
  elsif p ? 'mgr' then
    v_mgr := nullif(trim(coalesce(p ->> 'mgr', '')), '');
    if v_mgr is not null and not exists (select 1 from ws_team t where t.email = v_mgr) then v_mgr := null; end if;
    v_mgrs := case when v_mgr is not null then array[v_mgr] else '{}'::text[] end;
  else
    v_mgr := g.manager_assigned;
    v_mgrs := g.managers_assigned;
  end if;
  v_start := case when p ? 'start' then nullif(trim(coalesce(p ->> 'start', '')), '')::date else g.timeline_start end;
  v_end := case when p ? 'end' then nullif(trim(coalesce(p ->> 'end', '')), '')::date else g.timeline_end end;
  update ws_groups set stage = v_stage, project_lead = v_lead, manager_assigned = v_mgr, managers_assigned = v_mgrs, timeline_start = v_start, timeline_end = v_end
  where id = p_id returning * into g;
  perform ws_tell(ws_members_of(p_id), 'boot', '{}');
  return ws_group_json(g, me);
end $$;
create or replace function public.ws_project_page_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_groups; v_checks jsonb; v_info text; v_agendas text;
begin
  select * into g from ws_groups where id = p_id and kind = 'project';
  if not found or (not ws_in(p_id) and not ws_can_all_tasks(me)) then raise exception 'Project not found'; end if;
  if g.closed_at is not null then raise exception 'This project is closed'; end if;
  v_checks := case when p ? 'checks' and jsonb_typeof(p -> 'checks') = 'array' then p -> 'checks' else g.studio_checklist end;
  v_info := case when p ? 'info' then left(coalesce(p ->> 'info', ''), 4000) else g.studio_info end;
  v_agendas := case when p ? 'agendas' then left(coalesce(p ->> 'agendas', ''), 4000) else g.studio_agendas end;
  update ws_groups set studio_checklist = v_checks, studio_info = v_info, studio_agendas = v_agendas where id = p_id returning * into g;
  perform ws_tell(ws_members_of(p_id), 'boot', '{}');
  return ws_group_json(g, me);
end $$;
create or replace function public.ws_deliverable_json(d public.ws_deliverables) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', d.id, 'g', d.group_id, 'who', to_jsonb(d.assigned), 'subject', d.subject, 'deliv', d.deliverable,
    'update', d.latest_update, 'next', d.next_steps, 'due', d.deadline,
    'status', d.content_status, 'approval', d.approval_stage, 'live', d.live, 'url', d.live_url,
    'pos', d.position, 'archived', d.archived, 'by', d.created_by, 'at', d.created_at, 'upd', d.updated_at, 'upd_by', d.updated_by)
$$;
create or replace function public.ws_deliverables_list(p_group uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if p_group is not null and not ws_in(p_group) and not ws_can_all_tasks(me) then raise exception 'You are not in this project'; end if;
  return (select coalesce(jsonb_agg(ws_deliverable_json(d) order by d.live, d.deadline nulls last, d.position, d.created_at desc), '[]')
    from ws_deliverables d join ws_groups g on g.id = d.group_id and g.kind = 'project'
    where not d.archived and (p_group is null or d.group_id = p_group) and (ws_in(d.group_id, me) or ws_can_all_tasks(me)));
end $$;
create or replace function public.ws_deliverable_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); d ws_deliverables; had ws_deliverables;
  v_group uuid; v_who text[]; v_subject text; v_deliv text; v_upd text; v_next text; v_due date;
  v_status text; v_appr text; v_live boolean; v_url text; v_pos double precision; j jsonb;
begin
  if p_id is not null then
    select * into had from ws_deliverables where id = p_id and not archived;
    if not found or (not ws_in(had.group_id, me) and not ws_can_all_tasks(me)) then raise exception 'Deliverable not found'; end if;
  end if;
  v_group := case when p ? 'g' then nullif(p ->> 'g', '')::uuid else had.group_id end;
  if v_group is null or not exists (select 1 from ws_groups where id = v_group and kind = 'project' and closed_at is null) then
    raise exception 'Attach the deliverable to an ongoing project';
  end if;
  if not ws_in(v_group, me) and not ws_can_all_tasks(me) then raise exception 'You are not in this project'; end if;
  v_subject := trim(coalesce(p ->> 'subject', had.subject, ''));
  if v_subject = '' then raise exception 'Enter an influencer, contractor, or action point'; end if;
  if length(v_subject) > 200 then raise exception 'Name is too long'; end if;
  v_deliv := coalesce(p ->> 'deliv', had.deliverable, '');
  v_upd := coalesce(p ->> 'update', had.latest_update, '');
  v_next := coalesce(p ->> 'next', had.next_steps, '');
  v_due := case when p ? 'due' then nullif(p ->> 'due', '')::date else had.deadline end;
  v_status := coalesce(p ->> 'status', had.content_status, 'not_started');
  if v_status not in ('not_started','briefed','in_production','editing','ready','posted','on_hold') then raise exception 'Choose a valid content status'; end if;
  v_appr := coalesce(p ->> 'approval', had.approval_stage, 'not_submitted');
  if v_appr not in ('not_submitted','internal_review','client_review','revisions','approved') then raise exception 'Choose a valid approval stage'; end if;
  v_live := case when p ? 'live' then coalesce((p ->> 'live')::boolean, false) else coalesce(had.live, false) end;
  v_url := trim(coalesce(p ->> 'url', had.live_url, ''));
  v_pos := case when p ? 'pos' then (p ->> 'pos')::double precision else coalesce(had.position, 0) end;
  v_who := case when p ? 'who' then coalesce((select array_agg(distinct e) from jsonb_array_elements_text(coalesce(p -> 'who', '[]')) e where exists (select 1 from ws_team x where x.email = e)), '{}') else coalesce(had.assigned, '{}') end;
  if p_id is null then
    insert into ws_deliverables (group_id, assigned, subject, deliverable, latest_update, next_steps, deadline, content_status, approval_stage, live, live_url, position, created_by, updated_by)
    values (v_group, v_who, v_subject, v_deliv, v_upd, v_next, v_due, v_status, v_appr, v_live, v_url, v_pos, me, me)
    returning * into d;
  else
    update ws_deliverables set group_id = v_group, assigned = v_who, subject = v_subject, deliverable = v_deliv,
      latest_update = v_upd, next_steps = v_next, deadline = v_due, content_status = v_status, approval_stage = v_appr,
      live = v_live, live_url = v_url, position = v_pos, updated_at = clock_timestamp(), updated_by = me
    where id = p_id returning * into d;
  end if;
  j := ws_deliverable_json(d);
  perform ws_tell((select coalesce(array_agg(distinct e), '{}') from unnest(ws_members_of(v_group) || ws_all_tasks_users()) e where exists (select 1 from ws_team x where x.email = e)), 'deliverable', j);
  return j;
end $$;
create or replace function public.ws_deliverable_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); d ws_deliverables;
begin
  select * into d from ws_deliverables where id = p_id and not archived;
  if not found or (not ws_in(d.group_id, me) and not ws_can_all_tasks(me)) then raise exception 'Deliverable not found'; end if;
  update ws_deliverables set archived = true, updated_at = now(), updated_by = me where id = p_id;
  perform ws_tell((select coalesce(array_agg(distinct e), '{}') from unnest(ws_members_of(d.group_id) || ws_all_tasks_users()) e where exists (select 1 from ws_team x where x.email = e)), 'deliverable', jsonb_build_object('id', p_id, 'archived', true));
end $$;

-- ── Phase 3: Collaborative Page-in-a-Page Docs, Playbook, Meeting Notes & Vernacular HQ ────
create or replace function public.ws_scope_space(p_scope text) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_scope = 'private' then 'shared'
    else (select id from ws_spaces where doc_scope = p_scope limit 1)
  end
$$;
create or replace function public.ws_page_ok(p public.ws_pages, p_email text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select ws_ok() and case
    when p.chat_id is not null then ws_in(p.chat_id, coalesce(p_email, public.current_email())) or p.created_by = coalesce(p_email, public.current_email())
      or coalesce(p_email, public.current_email()) = any (p.attendees) or (p.group_id is not null and ws_can_all_tasks(coalesce(p_email, public.current_email())))
    -- notes saved from a call before chat_id existed: the people who were in it
    when p.scope = 'meetings' then p.created_by = coalesce(p_email, public.current_email()) or coalesce(p_email, public.current_email()) = any (p.attendees)
      or (p.group_id is not null and (ws_in(p.group_id, coalesce(p_email, public.current_email())) or ws_can_all_tasks(coalesce(p_email, public.current_email()))))
    when p.scope = 'private' then p.created_by = coalesce(p_email, public.current_email()) and ws_has_space('shared', coalesce(p_email, public.current_email()))
    when p.scope = 'project' and p.group_id is not null then ws_in(p.group_id, coalesce(p_email, public.current_email())) or ws_can_all_tasks(coalesce(p_email, public.current_email()))
    when p.scope = 'meeting' and p.group_id is not null then ws_has_space('meetings', coalesce(p_email, public.current_email())) or ws_in(p.group_id, coalesce(p_email, public.current_email()))
    when ws_scope_space(p.scope) is not null then ws_has_space(ws_scope_space(p.scope), coalesce(p_email, public.current_email()))
    else true
  end
$$;
create or replace function public.ws_page_in_text(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then exists (select 1 from ws_pages x where x.id = p::uuid and not x.archived and ws_page_ok(x))
    else false end
$$;
create or replace function public.ws_page_watchers(p public.ws_pages) returns text[]
language sql stable security definer set search_path = public as $$
  select case
    when p.chat_id is not null or p.scope = 'meetings' then (select coalesce(array_agg(distinct e), '{}')
      from unnest(array[p.created_by] || p.attendees || ws_members_of(coalesce(p.chat_id, p.group_id)) || case when p.group_id is not null then ws_all_tasks_users() else '{}' end) e
      where exists (select 1 from ws_team x where x.email = e))
    when p.scope = 'private' then array[p.created_by]
    when p.scope = 'project' and p.group_id is not null then (select coalesce(array_agg(distinct e), '{}') from unnest(ws_members_of(p.group_id) || ws_all_tasks_users()) e where exists (select 1 from ws_team x where x.email = e))
    when ws_scope_space(p.scope) is not null then (select coalesce(array_agg(t.email), '{}') from ws_team t where ws_has_space(ws_scope_space(p.scope), t.email))
    else ws_everyone()
  end
$$;
create or replace function public.ws_page_meta(p public.ws_pages) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'p', p.parent_id, 'g', p.group_id, 'scope', p.scope, 'kind', p.kind, 'title', p.title, 'icon', p.icon,
    'mdate', p.meeting_date, 'att', to_jsonb(p.attendees), 'pin', p.pinned, 'pos', p.position,
    'schema', p.db_schema, 'views', p.db_views, 'props', p.db_props,
    'is_row', exists (select 1 from ws_pages par where par.id = p.parent_id and par.kind = 'database' and not par.archived),
    'subs', (select count(*)::int from ws_pages c where c.parent_id = p.id and not c.archived),
    'coms', (select count(*)::int from ws_page_comments c where c.page_id = p.id and not c.deleted),
    'by', p.created_by, 'at', p.created_at, 'upd', p.updated_at, 'upd_by', p.updated_by, 'archived', p.archived)
$$;
create or replace function public.ws_db_row_json(p public.ws_pages) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'db', p.parent_id, 'g', p.group_id, 'scope', p.scope, 'title', p.title, 'icon', p.icon,
    'props', p.db_props, 'pos', p.position,
    'subs', (select count(*)::int from ws_pages c where c.parent_id = p.id and not c.archived),
    'coms', (select count(*)::int from ws_page_comments c where c.page_id = p.id and not c.deleted),
    'has_body', length(trim(coalesce(p.content_html, ''))) > 12 or length(coalesce(p.ydoc_b64, '')) > 0,
    'by', p.created_by, 'at', p.created_at, 'upd', p.updated_at, 'upd_by', p.updated_by, 'archived', p.archived)
$$;
create or replace function public.ws_pages_list(p_scope text default null, p_group uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if p_group is not null and not ws_in(p_group, me) and not ws_can_all_tasks(me) then raise exception 'You are not in this project'; end if;
  return (select coalesce(jsonb_agg(ws_page_meta(p) order by p.pinned desc, p.meeting_date desc nulls last, p.position, p.updated_at desc), '[]')
    from ws_pages p where not p.archived
      and (p_scope is null or p.scope = p_scope)
      and (p_group is null or p.group_id = p_group)
      and ws_page_ok(p, me));
end $$;
create or replace function public.ws_page_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me(); p ws_pages; par ws_pages;
begin
  select * into p from ws_pages where id = p_id and not archived;
  if not found or not ws_page_ok(p, me) then raise exception 'That page is not here any more'; end if;
  if p.parent_id is not null then select * into par from ws_pages where id = p.parent_id and not archived; end if;
  return jsonb_build_object(
    'page', ws_page_meta(p) || jsonb_build_object('html', p.content_html, 'ydoc', p.ydoc_b64),
    'parent_db', case when par.id is not null and par.kind = 'database' then jsonb_build_object('id', par.id, 'title', par.title, 'schema', par.db_schema) else null end,
    'rows', case when p.kind = 'database' then (
      select coalesce(jsonb_agg(ws_db_row_json(c) order by c.position, c.created_at), '[]')
      from ws_pages c where c.parent_id = p_id and not c.archived and ws_page_ok(c, me)
    ) else '[]'::jsonb end,
    'crumbs', (
      with recursive up as (
        select id, parent_id, title, icon, kind, 0 as d from ws_pages where id = p_id
        union all
        select x.id, x.parent_id, x.title, x.icon, x.kind, up.d + 1 from ws_pages x join up on x.id = up.parent_id where up.d < 12
      )
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'icon', icon, 'kind', kind) order by d desc), '[]') from up
    ),
    'children', (select coalesce(jsonb_agg(ws_page_meta(c) order by c.pinned desc, c.position, c.updated_at desc), '[]') from ws_pages c where c.parent_id = p_id and not c.archived and ws_page_ok(c, me)),
    'comments', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'u', c.author, 'x', c.body, 'at', c.created_at) order by c.created_at), '[]') from ws_page_comments c where c.page_id = p_id and not c.deleted),
    'tasks', (select coalesce(jsonb_agg(ws_task_json(t) order by (t.status = 'done'), t.created_at), '[]') from ws_tasks t where t.meeting_id = p_id and not t.archived and ws_task_ok(t, me)));
end $$;
create or replace function public.ws_db_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me(); p ws_pages;
begin
  select * into p from ws_pages where id = p_id and kind = 'database' and not archived;
  if not found or not ws_page_ok(p, me) then raise exception 'Database not found'; end if;
  return jsonb_build_object(
    'db', ws_page_meta(p),
    'rows', (select coalesce(jsonb_agg(ws_db_row_json(c) order by c.position, c.created_at), '[]')
      from ws_pages c where c.parent_id = p_id and not c.archived and ws_page_ok(c, me)));
end $$;
create or replace function public.ws_db_row_save(p_db uuid, p_row uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); dbp ws_pages; r ws_pages; had ws_pages;
  v_title text; v_props jsonb; v_pos double precision; v_plain text; j jsonb;
begin
  select * into dbp from ws_pages where id = p_db and kind = 'database' and not archived;
  if not found or not ws_page_ok(dbp, me) then raise exception 'Database not found'; end if;
  if p_row is not null then
    select * into had from ws_pages where id = p_row and parent_id = p_db and not archived;
    if not found or not ws_page_ok(had, me) then raise exception 'Row not found'; end if;
  end if;
  v_title := coalesce(nullif(trim(coalesce(p ->> 'title', had.title, '')), ''), 'Untitled');
  if length(v_title) > 200 then v_title := left(v_title, 200); end if;
  v_props := case when p ? 'props' and jsonb_typeof(p -> 'props') = 'object'
    then coalesce(had.db_props, '{}'::jsonb) || (p -> 'props')
    else coalesce(had.db_props, '{}'::jsonb) end;
  v_pos := case when p ? 'pos' then (p ->> 'pos')::double precision
    else coalesce(had.position, (select coalesce(max(position), 0) + 1 from ws_pages where parent_id = p_db and not archived)) end;
  v_plain := ws_plain(v_title || ' ' || coalesce(v_props::text, ''));
  if p_row is null then
    insert into ws_pages (parent_id, group_id, scope, kind, title, db_props, plain, position, created_by, updated_by)
    values (p_db, dbp.group_id, dbp.scope, 'page', v_title, v_props, v_plain, v_pos, me, me)
    returning * into r;
  else
    update ws_pages set title = v_title, db_props = v_props, plain = v_plain, position = v_pos,
      updated_at = clock_timestamp(), updated_by = me
    where id = p_row returning * into r;
  end if;
  j := ws_db_row_json(r);
  perform ws_tell(ws_page_watchers(dbp), 'db_row', j);
  perform ws_tell(ws_page_watchers(r), 'page', ws_page_meta(r));
  if p_row is null then
    perform ws_auto_fire('database', p_db, 'item_created', '{}'::jsonb, j, me);
  else
    perform ws_auto_fire('database', p_db, 'item_updated', ws_db_row_json(had), j, me);
  end if;
  return j;
end $$;
create or replace function public.ws_page_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); r ws_pages; had ws_pages;
  v_parent uuid; v_group uuid; v_scope text; v_kind text; v_title text; v_icon text; v_html text; v_ydoc text; v_plain text;
  v_mdate date; v_att text[]; v_pin boolean; v_pos double precision; v_schema jsonb; v_views jsonb; v_props jsonb; j jsonb;
begin
  if p_id is not null then
    select * into had from ws_pages where id = p_id and not archived;
    if not found or not ws_page_ok(had, me) then raise exception 'That page is not here any more'; end if;
  end if;
  v_scope := coalesce(nullif(trim(coalesce(p ->> 'scope', '')), ''), had.scope, 'playbook');
  if v_scope not in ('hq','project','meeting','private') and not exists (select 1 from ws_spaces where doc_scope = v_scope)
     and v_scope is distinct from had.scope then
    raise exception 'Choose a valid page scope';
  end if;
  -- someone who can already open the page may change it without moving it to another space
  if v_scope is distinct from had.scope and ws_scope_space(v_scope) is not null and not ws_has_space(ws_scope_space(v_scope), me) then
    if not (v_scope = 'meeting' and nullif(p ->> 'g', '') is not null and ws_in((p ->> 'g')::uuid, me)) then
      raise exception 'You do not have access to this space. Request access from Vernacular HQ.';
    end if;
  end if;
  v_kind := coalesce(nullif(trim(coalesce(p ->> 'kind', '')), ''), had.kind, 'page');
  if v_kind not in ('page','database','file','link') then raise exception 'Invalid page kind'; end if;
  v_parent := case when p ? 'p' then nullif(p ->> 'p', '')::uuid else had.parent_id end;
  if v_parent is not null then
    if v_parent = p_id then raise exception 'A page cannot be inside itself'; end if;
    if not exists (select 1 from ws_pages x where x.id = v_parent and not x.archived and ws_page_ok(x, me)) then raise exception 'Parent page not found'; end if;
    if p_id is not null and exists (
      with recursive up as (select id, parent_id from ws_pages where id = v_parent union all select x.id, x.parent_id from ws_pages x join up on x.id = up.parent_id)
      select 1 from up where id = p_id) then raise exception 'Page nesting loop is not allowed'; end if;
  end if;
  v_group := case when p ? 'g' then nullif(p ->> 'g', '')::uuid else had.group_id end;
  if v_group is not null and not exists (select 1 from ws_groups where id = v_group and kind = 'project') then raise exception 'Project not found'; end if;
  if v_group is not null and not ws_in(v_group, me) and not ws_can_all_tasks(me) then raise exception 'You are not in that project'; end if;
  v_title := coalesce(
    nullif(trim(coalesce(p ->> 'title', had.title, '')), ''),
    case
      when v_kind = 'database' then 'Untitled database'
      when v_kind = 'file' then coalesce(nullif(trim(coalesce(p -> 'props' -> 'file' ->> 'name', '')), ''), 'Uploaded file')
      when v_kind = 'link' then coalesce(nullif(trim(coalesce(p -> 'props' -> 'link' ->> 'name', '')), ''), 'Attached link')
      else 'Untitled'
    end);
  if length(v_title) > 200 then v_title := left(v_title, 200); end if;
  v_icon := left(coalesce(p ->> 'icon', had.icon, ''), 24);
  v_html := coalesce(p ->> 'html', had.content_html, '');
  v_ydoc := coalesce(p ->> 'ydoc', had.ydoc_b64, '');
  v_mdate := case when p ? 'mdate' then nullif(p ->> 'mdate', '')::date else coalesce(had.meeting_date, case when v_scope = 'meeting' then ws_today() end) end;
  v_att := case when p ? 'att' then coalesce((select array_agg(distinct e) from jsonb_array_elements_text(coalesce(p -> 'att', '[]')) e where exists (select 1 from ws_team x where x.email = e)), '{}') else coalesce(had.attendees, '{}') end;
  v_pin := case when p ? 'pin' then coalesce((p ->> 'pin')::boolean, false) else coalesce(had.pinned, false) end;
  v_pos := case when p ? 'pos' then (p ->> 'pos')::double precision else coalesce(had.position, 0) end;
  v_schema := case when p ? 'schema' and jsonb_typeof(p -> 'schema') = 'array' then p -> 'schema'
    when had.id is not null then had.db_schema
    when v_kind = 'database' then '[
      {"id":"status","name":"Status","type":"status"},
      {"id":"tags","name":"Tags","type":"multi","options":[{"id":"priority","label":"Priority","color":"#F75115"},{"id":"client","label":"Client","color":"#025BE0"},{"id":"internal","label":"Internal","color":"#925CF8"}]},
      {"id":"owner","name":"Owner","type":"person"},
      {"id":"date","name":"Date","type":"date"}
    ]'::jsonb
    else '[]'::jsonb end;
  v_views := case when p ? 'views' and jsonb_typeof(p -> 'views') = 'array' then p -> 'views'
    when had.id is not null then had.db_views
    when v_kind = 'database' then '[
      {"id":"v_table","name":"Table","layout":"table","filters":[],"sorts":[],"hiddenCols":[]},
      {"id":"v_board","name":"Board","layout":"board","groupBy":"status","filters":[],"sorts":[],"hiddenCols":[]}
    ]'::jsonb
    else '[]'::jsonb end;
  v_props := case when p ? 'props' and jsonb_typeof(p -> 'props') = 'object' then coalesce(had.db_props, '{}'::jsonb) || (p -> 'props') else coalesce(had.db_props, '{}'::jsonb) end;
  if v_kind = 'file' then
    if coalesce(trim(v_props -> 'file' ->> 'path'), '') = '' then raise exception 'Upload a file first'; end if;
    if v_group is not null and not ((v_props -> 'file' ->> 'path') like v_group::text || '/%') then
      raise exception 'That file does not belong to this project';
    end if;
  elsif v_kind = 'link' then
    if coalesce(trim(v_props -> 'link' ->> 'url'), '') !~ '^https?://' then raise exception 'Paste a valid link starting with https://'; end if;
  end if;
  v_plain := ws_plain(v_title || ' ' || regexp_replace(v_html, '<[^>]+>', ' ', 'g') || ' ' || coalesce(v_props::text, ''));
  if p_id is null then
    insert into ws_pages (parent_id, group_id, scope, kind, title, icon, content_html, ydoc_b64, plain, meeting_date, attendees, pinned, position, db_schema, db_views, db_props, created_by, updated_by)
    values (v_parent, v_group, v_scope, v_kind, v_title, v_icon, v_html, v_ydoc, v_plain, v_mdate, v_att, v_pin, v_pos, v_schema, v_views, v_props, me, me)
    returning * into r;
  else
    update ws_pages set parent_id = v_parent, group_id = v_group, scope = v_scope, kind = v_kind, title = v_title, icon = v_icon,
      content_html = v_html, ydoc_b64 = v_ydoc, plain = v_plain, meeting_date = v_mdate, attendees = v_att,
      pinned = v_pin, position = v_pos, db_schema = v_schema, db_views = v_views, db_props = v_props,
      updated_at = clock_timestamp(), updated_by = me
    where id = p_id returning * into r;
  end if;
  j := ws_page_meta(r);
  perform ws_tell(ws_page_watchers(r), 'page', j);
  if r.parent_id is not null and exists (select 1 from ws_pages par where par.id = r.parent_id and par.kind = 'database') then
    perform ws_tell(ws_page_watchers(r), 'db_row', ws_db_row_json(r));
  end if;
  return j || jsonb_build_object('html', r.content_html, 'ydoc', r.ydoc_b64);
end $$;
create or replace function public.ws_page_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); r ws_pages; w text[];
begin
  select * into r from ws_pages where id = p_id and not archived;
  if not found or not ws_page_ok(r, me) then raise exception 'That page is not here any more'; end if;
  w := ws_page_watchers(r);
  with recursive tree as (select id from ws_pages where id = p_id union all select x.id from ws_pages x join tree on x.parent_id = tree.id)
  update ws_pages set archived = true, updated_at = now(), updated_by = me where id in (select id from tree);
  perform ws_tell(w, 'page', jsonb_build_object('id', p_id, 'archived', true));
  if r.parent_id is not null and exists (select 1 from ws_pages par where par.id = r.parent_id and par.kind = 'database') then
    perform ws_tell(w, 'db_row', jsonb_build_object('id', p_id, 'db', r.parent_id, 'archived', true));
  end if;
end $$;
create or replace function public.ws_page_comment(p_page uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); r ws_pages; c ws_page_comments; m text[]; j jsonb;
begin
  select * into r from ws_pages where id = p_page and not archived;
  if not found or not ws_page_ok(r, me) then raise exception 'That page is not here any more'; end if;
  p_body := trim(both E' \n\t' from coalesce(p_body, ''));
  if p_body = '' then raise exception 'Write something first'; end if;
  select coalesce(array_agg(distinct x[1]), '{}') into m from regexp_matches(p_body, '@\[([^\]\s]+)\]', 'g') x where exists (select 1 from ws_team z where z.email = x[1]) and x[1] <> me;
  insert into ws_page_comments (page_id, author, body, mentions) values (p_page, me, p_body, m) returning * into c;
  j := jsonb_build_object('id', c.id, 'page', p_page, 'u', c.author, 'x', c.body, 'at', c.created_at);
  perform ws_tell(ws_page_watchers(r), 'page_comment', j);
  if cardinality(m) > 0 then
    perform ws_tell(m, 'page_ping', jsonb_build_object('id', r.id, 'title', r.title, 'by', me, 'text', left(ws_words(p_body), 160)));
  end if;
  return j;
end $$;
create or replace function public.ws_page_comment_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); c ws_page_comments; r ws_pages;
begin
  update ws_page_comments set deleted = true where id = p_id and author = me returning * into c;
  if not found then raise exception 'You can only delete your own comments'; end if;
  select * into r from ws_pages where id = c.page_id;
  if found then perform ws_tell(ws_page_watchers(r), 'page_comment', jsonb_build_object('id', p_id, 'page', c.page_id, 'gone', true)); end if;
end $$;

-- ── Goal Tracker (Vernacular 2027 Company Goals, Assigned Goals & Strictly Private Personal Goals) ──
create or replace function public.ws_goal_is_admin(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ws_team t where t.email = p_email and t.is_admin)
$$;

create or replace function public.ws_goal_is_manager(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ws_team t where t.email = p_email and (t.is_line_manager or t.is_admin))
$$;

create or replace function public.ws_goal_can_view(g public.ws_goals, p_email text default null) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare e text := coalesce(p_email, public.current_email());
begin
  if g.archived then return false; end if;
  -- Personal goals are 100% strictly private to the individual (even CEO/Admin cannot see them)
  if g.kind = 'personal' then return g.owner_email = e; end if;
  -- Vernacular company-wide goals are visible to everyone on the workspace
  if g.kind = 'company' then return exists (select 1 from ws_team t where t.email = e); end if;
  -- Assigned goals are visible to the assignee, the assigner (upline), and CEO/Admin
  return g.owner_email = e or g.assigned_by = e or ws_goal_is_admin(e);
end $$;

create or replace function public.ws_goal_can_edit_target(g public.ws_goals, p_email text default null) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare e text := coalesce(p_email, public.current_email());
begin
  if g.archived then return false; end if;
  if g.kind = 'personal' then return g.owner_email = e; end if;
  if g.kind = 'company' then return ws_goal_is_admin(e); end if;
  -- Assigned goal targets (title, target numbers, due date, cadence, milestones) are locked to upline/assigner & CEO/Admin
  return g.assigned_by = e or ws_goal_is_admin(e);
end $$;

create or replace function public.ws_goal_can_update_progress(g public.ws_goals, p_email text default null) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare e text := coalesce(p_email, public.current_email());
begin
  if g.archived then return false; end if;
  if g.kind = 'personal' then return g.owner_email = e; end if;
  if g.kind = 'company' then return ws_goal_is_admin(e); end if;
  -- Teammate can update progress, tick milestones, and post check-ins; assigner & CEO/Admin can too
  return g.owner_email = e or g.assigned_by = e or ws_goal_is_admin(e);
end $$;

create or replace function public.ws_goal_watchers(g public.ws_goals) returns text[]
language plpgsql stable security definer set search_path = public as $$
begin
  if g.kind = 'personal' then return array[g.owner_email]; end if;
  if g.kind = 'company' then return ws_everyone(); end if;
  return (select coalesce(array_agg(distinct e), '{}')
    from unnest(array[g.owner_email, g.assigned_by] || ws_admins()) e
    where e is not null and exists (select 1 from ws_team t where t.email = e));
end $$;

create or replace function public.ws_goal_next_checkin(p_cadence text, p_from date default null) returns date
language plpgsql immutable as $$
declare base date := coalesce(p_from, current_date);
begin
  if p_cadence = 'weekly' then return base + 7;
  elsif p_cadence = 'biweekly' then return base + 14;
  elsif p_cadence = 'monthly' then return (base + interval '1 month')::date;
  elsif p_cadence = 'quarterly' then return (base + interval '3 months')::date;
  end if;
  return null;
end $$;

create or replace function public.ws_goal_json(g public.ws_goals, p_email text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e text := coalesce(p_email, public.current_email());
  v_chk_cnt int := 0;
  v_last jsonb := null;
  v_aligned_cnt int := 0;
begin
  select count(*)::int into v_chk_cnt from ws_goal_checkins where goal_id = g.id and not deleted;
  select jsonb_build_object('id', c.id, 'u', c.author, 'status', c.status, 'prev', c.prev_value, 'val', c.new_value, 'note', c.note, 'at', c.created_at)
    into v_last
    from ws_goal_checkins c
    where c.goal_id = g.id and not c.deleted
    order by c.created_at desc limit 1;
  if g.kind = 'company' then
    select count(*)::int into v_aligned_cnt from ws_goals ag where ag.parent_goal_id = g.id and not ag.archived and ws_goal_can_view(ag, e);
  end if;
  return jsonb_build_object(
    'id', g.id,
    'kind', g.kind,
    'cycle', g.cycle,
    'title', g.title,
    'desc', g.description,
    'owner', g.owner_email,
    'assigned_by', g.assigned_by,
    'parent', g.parent_goal_id,
    'status', g.status,
    'metric_type', g.metric_type,
    'start', g.start_value,
    'target', g.target_value,
    'current', g.current_value,
    'unit', g.unit,
    'due', g.due_date,
    'cadence', g.cadence,
    'milestones', coalesce(g.milestones, '[]'::jsonb),
    'last_checkin', g.last_checkin_at,
    'next_checkin', g.next_checkin_date,
    'checkins_count', v_chk_cnt,
    'latest_checkin', v_last,
    'aligned_count', v_aligned_cnt,
    'can_edit_target', ws_goal_can_edit_target(g, e),
    'can_update_progress', ws_goal_can_update_progress(g, e),
    'by', g.created_by,
    'at', g.created_at,
    'upd', g.updated_at
  );
end $$;

create or replace function public.ws_goal_checkin_json(c public.ws_goal_checkins) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', c.id, 'goal', c.goal_id, 'u', c.author, 'status', c.status,
    'prev', c.prev_value, 'val', c.new_value, 'note', c.note, 'at', c.created_at)
$$;

create or replace function public.ws_goals_list(p_cycle text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  return (
    select coalesce(jsonb_agg(ws_goal_json(g, me) order by
      case g.kind when 'company' then 0 when 'assigned' then 1 else 2 end,
      case g.status when 'behind' then 0 when 'at_risk' then 1 when 'on_track' then 2 when 'not_started' then 3 else 4 end,
      g.due_date asc nulls last,
      g.created_at desc), '[]')
    from ws_goals g
    where not g.archived
      and (p_cycle is null or p_cycle = '' or p_cycle = 'all' or g.cycle = p_cycle)
      and ws_goal_can_view(g, me)
  );
end $$;

create or replace function public.ws_goal_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me(); g ws_goals;
begin
  select * into g from ws_goals where id = p_id and not archived;
  if not found or not ws_goal_can_view(g, me) then raise exception 'Goal not found'; end if;
  return jsonb_build_object(
    'goal', ws_goal_json(g, me),
    'checkins', (select coalesce(jsonb_agg(ws_goal_checkin_json(c) order by c.created_at desc), '[]')
      from ws_goal_checkins c where c.goal_id = g.id and not c.deleted),
    'aligned', case when g.kind = 'company' then (
      select coalesce(jsonb_agg(ws_goal_json(ag, me) order by ag.due_date asc nulls last, ag.created_at desc), '[]')
      from ws_goals ag where ag.parent_goal_id = g.id and not ag.archived and ws_goal_can_view(ag, me)
    ) else '[]'::jsonb end
  );
end $$;

create or replace function public.ws_goal_save(p_id uuid default null, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me text := ws_me();
  old ws_goals;
  r ws_goals;
  v_kind text;
  v_cycle text;
  v_title text;
  v_desc text;
  v_owner text;
  v_assigned_by text;
  v_parent uuid;
  v_status text;
  v_metric text;
  v_start numeric;
  v_target numeric;
  v_current numeric;
  v_unit text;
  v_due date;
  v_cadence text;
  v_ms jsonb;
  v_ms_clean jsonb := '[]'::jsonb;
  v_next_chk date;
  v_can_target boolean;
  v_can_prog boolean;
  el jsonb;
  old_el jsonb;
  v_ms_id text;
  v_ms_title text;
  v_ms_done boolean;
  v_done_cnt int := 0;
  v_tot_cnt int := 0;
  v_watchers text[];
  v_w text;
begin
  if p_id is null then
    v_kind := coalesce(nullif(trim(p ->> 'kind'), ''), 'personal');
    if v_kind not in ('company','assigned','personal') then raise exception 'Invalid goal kind'; end if;
    if v_kind = 'company' and not ws_goal_is_admin(me) then
      raise exception 'Only the CEO or workspace admins can set Vernacular company goals';
    end if;
    if v_kind = 'assigned' and not ws_goal_is_manager(me) then
      raise exception 'Only the CEO, admins, or line managers can assign goals';
    end if;

    v_cycle := left(coalesce(nullif(trim(p ->> 'cycle'), ''), '2027'), 20);
    v_title := left(trim(coalesce(p ->> 'title', '')), 200);
    if v_title = '' then raise exception 'Goal title is required'; end if;
    v_desc := left(coalesce(p ->> 'desc', ''), 6000);

    if v_kind = 'personal' then
      v_owner := me;
      v_assigned_by := null;
    elsif v_kind = 'company' then
      v_owner := coalesce(nullif(lower(trim(p ->> 'owner')), ''), me);
      if not exists (select 1 from ws_team t where t.email = v_owner) then v_owner := me; end if;
      v_assigned_by := me;
    else
      v_owner := lower(trim(coalesce(p ->> 'owner', '')));
      if v_owner = '' or not exists (select 1 from ws_team t where t.email = v_owner) then
        raise exception 'Pick an active teammate to assign this goal to';
      end if;
      v_assigned_by := me;
    end if;

    v_parent := nullif(trim(coalesce(p ->> 'parent', '')), '')::uuid;
    if v_parent is not null then
      if v_kind = 'company' then
        v_parent := null;
      elsif not exists (select 1 from ws_goals pg where pg.id = v_parent and pg.kind = 'company' and not pg.archived) then
        raise exception 'Linked company goal not found';
      end if;
    end if;

    v_status := coalesce(nullif(trim(p ->> 'status'), ''), 'on_track');
    if v_status not in ('not_started','on_track','at_risk','behind','achieved') then v_status := 'on_track'; end if;

    v_metric := coalesce(nullif(trim(p ->> 'metric_type'), ''), 'percent');
    if v_metric not in ('percent','number','currency','milestone') then v_metric := 'percent'; end if;

    v_start := coalesce(nullif(p ->> 'start', '')::numeric, 0);
    v_target := coalesce(nullif(p ->> 'target', '')::numeric, case when v_metric = 'percent' then 100 else 100 end);
    v_current := coalesce(nullif(p ->> 'current', '')::numeric, v_start);
    v_unit := left(coalesce(nullif(trim(p ->> 'unit'), ''), case when v_metric = 'percent' then '%' when v_metric = 'currency' then '₦' else '' end), 24);
    v_due := nullif(trim(coalesce(p ->> 'due', '')), '')::date;
    v_cadence := coalesce(nullif(trim(p ->> 'cadence'), ''), 'monthly');
    if v_cadence not in ('weekly','biweekly','monthly','quarterly','none') then v_cadence := 'monthly'; end if;

    if jsonb_typeof(p -> 'milestones') = 'array' then
      for el in select value from jsonb_array_elements(p -> 'milestones') limit 30 loop
        v_ms_title := left(trim(coalesce(el ->> 'title', '')), 160);
        if v_ms_title <> '' then
          v_ms_id := coalesce(nullif(trim(el ->> 'id'), ''), 'ms_' || left(replace(gen_random_uuid()::text, '-', ''), 10));
          v_ms_done := coalesce((el ->> 'done')::boolean, false);
          v_ms_clean := v_ms_clean || jsonb_build_array(jsonb_build_object(
            'id', v_ms_id, 'title', v_ms_title, 'done', v_ms_done,
            'done_at', case when v_ms_done then now() else null end,
            'done_by', case when v_ms_done then me else null end
          ));
          v_tot_cnt := v_tot_cnt + 1;
          if v_ms_done then v_done_cnt := v_done_cnt + 1; end if;
        end if;
      end loop;
    end if;
    if v_metric = 'milestone' and v_tot_cnt > 0 then
      v_start := 0; v_target := v_tot_cnt; v_current := v_done_cnt; v_unit := 'milestones';
    end if;

    v_next_chk := ws_goal_next_checkin(v_cadence, ws_today());

    insert into ws_goals (
      kind, cycle, title, description, owner_email, assigned_by, parent_goal_id,
      status, metric_type, start_value, target_value, current_value, unit,
      due_date, cadence, milestones, next_checkin_date, created_by, updated_by
    ) values (
      v_kind, v_cycle, v_title, v_desc, v_owner, v_assigned_by, v_parent,
      v_status, v_metric, v_start, v_target, v_current, v_unit,
      v_due, v_cadence, v_ms_clean, v_next_chk, me, me
    ) returning * into r;

    v_watchers := ws_goal_watchers(r);
    foreach v_w in array coalesce(v_watchers, '{}') loop
      perform ws_tell(array[v_w], 'goal', ws_goal_json(r, v_w));
    end loop;

    if r.kind = 'assigned' and r.owner_email <> me then
      perform ws_tell(array[r.owner_email], 'goal_ping', jsonb_build_object(
        'id', r.id, 'kind', 'assigned', 'title', r.title, 'by', me, 'cadence', r.cadence, 'due', r.due_date));
    end if;
    return ws_goal_json(r, me);
  end if;

  -- Updating an existing goal
  select * into old from ws_goals where id = p_id and not archived;
  if not found or not ws_goal_can_view(old, me) then raise exception 'Goal not found'; end if;

  v_can_target := ws_goal_can_edit_target(old, me);
  v_can_prog := ws_goal_can_update_progress(old, me);
  if not v_can_prog and not v_can_target then raise exception 'You do not have permission to edit this goal'; end if;

  -- Enforce locked target fields for non-target-editors (e.g. teammate on an assigned goal)
  if not v_can_target then
    if (p ? 'title' and trim(coalesce(p ->> 'title', '')) <> old.title)
       or (p ? 'desc' and coalesce(p ->> 'desc', '') <> old.description)
       or (p ? 'target' and coalesce(nullif(p ->> 'target', '')::numeric, old.target_value) <> old.target_value)
       or (p ? 'start' and coalesce(nullif(p ->> 'start', '')::numeric, old.start_value) <> old.start_value)
       or (p ? 'metric_type' and coalesce(p ->> 'metric_type', old.metric_type) <> old.metric_type)
       or (p ? 'unit' and coalesce(p ->> 'unit', old.unit) <> old.unit)
       or (p ? 'due' and coalesce(nullif(trim(p ->> 'due'), '')::date, date '1900-01-01') <> coalesce(old.due_date, date '1900-01-01'))
       or (p ? 'cadence' and coalesce(p ->> 'cadence', old.cadence) <> old.cadence)
       or (p ? 'cycle' and coalesce(p ->> 'cycle', old.cycle) <> old.cycle)
       or (p ? 'owner' and lower(trim(coalesce(p ->> 'owner', old.owner_email))) <> old.owner_email)
       or (p ? 'parent' and coalesce(nullif(trim(p ->> 'parent'), '')::uuid, '00000000-0000-0000-0000-000000000000'::uuid) <> coalesce(old.parent_goal_id, '00000000-0000-0000-0000-000000000000'::uuid)) then
      raise exception 'Target details are locked — only your upline or CEO can edit the goal title, target, or due date';
    end if;
  end if;

  v_title := case when v_can_target and p ? 'title' then left(trim(coalesce(p ->> 'title', '')), 200) else old.title end;
  if v_title = '' then raise exception 'Goal title is required'; end if;
  v_desc := case when v_can_target and p ? 'desc' then left(coalesce(p ->> 'desc', ''), 6000) else old.description end;
  v_cycle := case when v_can_target and p ? 'cycle' then left(coalesce(nullif(trim(p ->> 'cycle'), ''), old.cycle), 20) else old.cycle end;
  v_owner := old.owner_email;
  if v_can_target and old.kind <> 'personal' and p ? 'owner' then
    v_owner := lower(trim(coalesce(p ->> 'owner', old.owner_email)));
    if not exists (select 1 from ws_team t where t.email = v_owner) then raise exception 'Teammate not found'; end if;
  end if;
  v_parent := old.parent_goal_id;
  if v_can_target and old.kind <> 'company' and p ? 'parent' then
    v_parent := nullif(trim(coalesce(p ->> 'parent', '')), '')::uuid;
    if v_parent is not null and not exists (select 1 from ws_goals pg where pg.id = v_parent and pg.kind = 'company' and not pg.archived) then
      raise exception 'Linked company goal not found';
    end if;
  end if;

  v_metric := case when v_can_target and p ? 'metric_type' then coalesce(nullif(trim(p ->> 'metric_type'), ''), old.metric_type) else old.metric_type end;
  if v_metric not in ('percent','number','currency','milestone') then v_metric := old.metric_type; end if;
  v_start := case when v_can_target and p ? 'start' then coalesce(nullif(p ->> 'start', '')::numeric, old.start_value) else old.start_value end;
  v_target := case when v_can_target and p ? 'target' then coalesce(nullif(p ->> 'target', '')::numeric, old.target_value) else old.target_value end;
  v_unit := case when v_can_target and p ? 'unit' then left(coalesce(p ->> 'unit', ''), 24) else old.unit end;
  v_due := case when v_can_target and p ? 'due' then nullif(trim(coalesce(p ->> 'due', '')), '')::date else old.due_date end;
  v_cadence := case when v_can_target and p ? 'cadence' then coalesce(nullif(trim(p ->> 'cadence'), ''), old.cadence) else old.cadence end;
  if v_cadence not in ('weekly','biweekly','monthly','quarterly','none') then v_cadence := old.cadence; end if;
  v_next_chk := case when v_cadence <> old.cadence then ws_goal_next_checkin(v_cadence, coalesce((old.last_checkin_at at time zone 'Africa/Lagos')::date, ws_today())) else old.next_checkin_date end;

  v_status := case when p ? 'status' then coalesce(nullif(trim(p ->> 'status'), ''), old.status) else old.status end;
  if v_status not in ('not_started','on_track','at_risk','behind','achieved') then v_status := old.status; end if;
  v_current := case when p ? 'current' then coalesce(nullif(p ->> 'current', '')::numeric, old.current_value) else old.current_value end;

  v_ms := old.milestones;
  if p ? 'milestones' and jsonb_typeof(p -> 'milestones') = 'array' then
    v_ms_clean := '[]'::jsonb;
    v_tot_cnt := 0; v_done_cnt := 0;
    if v_can_target then
      for el in select value from jsonb_array_elements(p -> 'milestones') limit 30 loop
        v_ms_title := left(trim(coalesce(el ->> 'title', '')), 160);
        if v_ms_title <> '' then
          v_ms_id := coalesce(nullif(trim(el ->> 'id'), ''), 'ms_' || left(replace(gen_random_uuid()::text, '-', ''), 10));
          v_ms_done := coalesce((el ->> 'done')::boolean, false);
          select x into old_el from jsonb_array_elements(coalesce(old.milestones, '[]'::jsonb)) x where x ->> 'id' = v_ms_id limit 1;
          v_ms_clean := v_ms_clean || jsonb_build_array(jsonb_build_object(
            'id', v_ms_id, 'title', v_ms_title, 'done', v_ms_done,
            'done_at', case when v_ms_done then coalesce(old_el -> 'done_at', to_jsonb(now())) else null end,
            'done_by', case when v_ms_done then coalesce(old_el ->> 'done_by', me) else null end
          ));
          v_tot_cnt := v_tot_cnt + 1;
          if v_ms_done then v_done_cnt := v_done_cnt + 1; end if;
        end if;
      end loop;
    else
      -- Non-target-editor (assignee): can ONLY tick/untick existing milestones (cannot add, delete, or rename)
      if jsonb_array_length(p -> 'milestones') <> jsonb_array_length(coalesce(old.milestones, '[]'::jsonb)) then
        raise exception 'Only your upline or CEO can add or remove milestones — you can tick them off as you complete them';
      end if;
      for old_el in select value from jsonb_array_elements(coalesce(old.milestones, '[]'::jsonb)) loop
        v_ms_id := old_el ->> 'id';
        select x into el from jsonb_array_elements(p -> 'milestones') x where x ->> 'id' = v_ms_id limit 1;
        if el is null or trim(coalesce(el ->> 'title', old_el ->> 'title')) <> (old_el ->> 'title') then
          raise exception 'Only your upline or CEO can rename milestones — you can tick them off as you complete them';
        end if;
        v_ms_done := coalesce((el ->> 'done')::boolean, false);
        v_ms_clean := v_ms_clean || jsonb_build_array(jsonb_build_object(
          'id', v_ms_id, 'title', old_el ->> 'title', 'done', v_ms_done,
          'done_at', case when v_ms_done then coalesce(old_el -> 'done_at', to_jsonb(now())) else null end,
          'done_by', case when v_ms_done then coalesce(old_el ->> 'done_by', me) else null end
        ));
        v_tot_cnt := v_tot_cnt + 1;
        if v_ms_done then v_done_cnt := v_done_cnt + 1; end if;
      end loop;
    end if;
    v_ms := v_ms_clean;
    if v_metric = 'milestone' and v_tot_cnt > 0 then
      v_start := 0; v_target := v_tot_cnt; v_current := v_done_cnt; v_unit := 'milestones';
    end if;
  end if;

  update ws_goals set
    cycle = v_cycle,
    title = v_title,
    description = v_desc,
    owner_email = v_owner,
    parent_goal_id = v_parent,
    status = v_status,
    metric_type = v_metric,
    start_value = v_start,
    target_value = v_target,
    current_value = v_current,
    unit = v_unit,
    due_date = v_due,
    cadence = v_cadence,
    milestones = v_ms,
    next_checkin_date = v_next_chk,
    updated_by = me,
    updated_at = clock_timestamp()
  where id = p_id
  returning * into r;

  v_watchers := ws_goal_watchers(r);
  foreach v_w in array coalesce(v_watchers, '{}') loop
    perform ws_tell(array[v_w], 'goal', ws_goal_json(r, v_w));
  end loop;
  -- If owner changed on an assigned goal, notify old owner so it drops from their view
  if old.owner_email <> r.owner_email and not (old.owner_email = any(coalesce(v_watchers, '{}'))) then
    perform ws_tell(array[old.owner_email], 'goal', jsonb_build_object('id', r.id, 'archived', true));
  end if;
  return ws_goal_json(r, me);
end $$;

create or replace function public.ws_goal_checkin(
  p_goal uuid,
  p_status text default null,
  p_value numeric default null,
  p_note text default ''
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me text := ws_me();
  g ws_goals;
  r ws_goals;
  c ws_goal_checkins;
  v_status text;
  v_val numeric;
  v_note text := left(trim(both E' \n\t' from coalesce(p_note, '')), 4000);
  v_m text[];
  v_watchers text[];
  v_w text;
  v_notify text[];
  cj jsonb;
begin
  select * into g from ws_goals where id = p_goal and not archived;
  if not found or not ws_goal_can_update_progress(g, me) then raise exception 'Goal not found'; end if;

  v_status := coalesce(nullif(trim(coalesce(p_status, '')), ''), g.status);
  if v_status not in ('not_started','on_track','at_risk','behind','achieved') then v_status := g.status; end if;
  v_val := coalesce(p_value, g.current_value);
  if v_note = '' and v_val = g.current_value and v_status = g.status then
    raise exception 'Add a check-in note or update your progress first';
  end if;

  select coalesce(array_agg(distinct x[1]), '{}') into v_m
  from regexp_matches(v_note, '@\[([^\]\s]+)\]', 'g') x
  where exists (select 1 from ws_team z where z.email = x[1]) and x[1] <> me and ws_goal_can_view(g, x[1]);

  insert into ws_goal_checkins (goal_id, author, status, prev_value, new_value, note, mentions)
  values (g.id, me, v_status, g.current_value, v_val, v_note, v_m)
  returning * into c;

  update ws_goals set
    status = v_status,
    current_value = v_val,
    last_checkin_at = c.created_at,
    next_checkin_date = ws_goal_next_checkin(g.cadence, ws_today()),
    updated_by = me,
    updated_at = clock_timestamp()
  where id = g.id
  returning * into r;

  cj := ws_goal_checkin_json(c);
  v_watchers := ws_goal_watchers(r);
  foreach v_w in array coalesce(v_watchers, '{}') loop
    perform ws_tell(array[v_w], 'goal', ws_goal_json(r, v_w));
    perform ws_tell(array[v_w], 'goal_checkin', cj);
  end loop;

  if r.kind <> 'personal' then
    select coalesce(array_agg(distinct e), '{}') into v_notify
    from unnest(
      v_m || case
        when r.kind = 'assigned' and me = r.owner_email then array[r.assigned_by]
        when r.kind = 'assigned' and me <> r.owner_email then array[r.owner_email]
        else '{}'::text[]
      end
    ) e
    where e is not null and e <> me and exists (select 1 from ws_team t where t.email = e) and ws_goal_can_view(r, e);

    if cardinality(v_notify) > 0 then
      perform ws_tell(v_notify, 'goal_ping', jsonb_build_object(
        'id', r.id, 'kind', 'checkin', 'title', r.title, 'by', me, 'status', v_status,
        'text', coalesce(nullif(left(ws_words(v_note), 160), ''), 'Posted a progress check-in')));
      perform ws_queue_mentions(
        v_notify, me, 'goal', r.id::text, null, r.title, '',
        coalesce(nullif(left(ws_words(v_note), 400), ''), 'Posted a progress check-in')
      );
    end if;
  end if;

  return jsonb_build_object('goal', ws_goal_json(r, me), 'checkin', cj);
end $$;

create or replace function public.ws_goal_checkin_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); c ws_goal_checkins; g ws_goals;
begin
  select * into c from ws_goal_checkins where id = p_id and not deleted;
  if not found then raise exception 'Check-in not found'; end if;
  select * into g from ws_goals where id = c.goal_id and not archived;
  if not found or not ws_goal_can_view(g, me) then raise exception 'Goal not found'; end if;
  if c.author <> me and not ws_goal_can_edit_target(g, me) then
    raise exception 'You can only delete your own check-ins';
  end if;
  update ws_goal_checkins set deleted = true where id = p_id;
  perform ws_tell(ws_goal_watchers(g), 'goal_checkin', jsonb_build_object('id', p_id, 'goal', g.id, 'gone', true));
end $$;

create or replace function public.ws_goal_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); g ws_goals;
begin
  select * into g from ws_goals where id = p_id and not archived;
  if not found or not ws_goal_can_edit_target(g, me) then
    raise exception 'Only the person who set this goal (or an admin) can delete it';
  end if;
  update ws_goals set archived = true, updated_by = me, updated_at = clock_timestamp() where id = p_id;
  perform ws_tell(ws_goal_watchers(g), 'goal', jsonb_build_object('id', p_id, 'archived', true));
end $$;

-- ── Universal Notion-style Highlight & Section Inline Comments (Anywhere: Docs, Projects, Checklists, HQ, Goals, Tasks & Chat) ──
create or replace function public.ws_inline_ok(p_type text, p_target text, p_email text default null) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare e text := coalesce(p_email, public.current_email()); p ws_pages; gl ws_goals; tk ws_tasks; mg ws_messages;
begin
  if not ws_ok() then return false; end if;
  if p_type = 'hq' then return p_target = 'hq'; end if;
  if p_target !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  if p_type = 'project' then
    return exists (select 1 from ws_groups g where g.id = p_target::uuid and g.kind = 'project')
      and (ws_in(p_target::uuid, e) or ws_can_all_tasks(e));
  elsif p_type = 'page' then
    select * into p from ws_pages where id = p_target::uuid and not archived;
    return found and ws_page_ok(p, e);
  elsif p_type = 'goal' then
    select * into gl from ws_goals where id = p_target::uuid and not archived;
    return found and ws_goal_can_view(gl, e);
  elsif p_type = 'task' then
    select * into tk from ws_tasks where id = p_target::uuid and not archived;
    return found and ws_task_ok(tk, e);
  elsif p_type = 'message' then
    select * into mg from ws_messages where id = p_target::uuid and not deleted;
    return found and ws_in(mg.group_id, e);
  end if;
  return false;
end $$;

create or replace function public.ws_inline_watchers(p_type text, p_target text) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare p ws_pages; gl ws_goals; tk ws_tasks; mg ws_messages;
begin
  if p_type = 'hq' then return ws_everyone(); end if;
  if p_type = 'project' then
    return (select coalesce(array_agg(distinct e), '{}') from unnest(ws_members_of(p_target::uuid) || ws_all_tasks_users()) e where exists (select 1 from ws_team x where x.email = e));
  elsif p_type = 'page' then
    select * into p from ws_pages where id = p_target::uuid;
    if found then return ws_page_watchers(p); end if;
  elsif p_type = 'goal' then
    select * into gl from ws_goals where id = p_target::uuid;
    if found then return ws_goal_watchers(gl); end if;
  elsif p_type = 'task' then
    select * into tk from ws_tasks where id = p_target::uuid;
    if found then return ws_task_watchers(tk); end if;
  elsif p_type = 'message' then
    select * into mg from ws_messages where id = p_target::uuid;
    if found then return ws_members_of(mg.group_id); end if;
  end if;
  return '{}';
end $$;

create or replace function public.ws_inline_comments_group(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if not ws_in(p_group, me) then raise exception 'You are not in this group'; end if;
  return (select coalesce(jsonb_agg(ws_inline_comment_json(c) order by c.created_at), '[]')
    from ws_inline_comments c
    join ws_messages m on m.id::text = c.target_id and m.group_id = p_group and not m.deleted
    where c.target_type = 'message' and not c.deleted);
end $$;

create or replace function public.ws_inline_comment_json(c public.ws_inline_comments) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', c.id, 'type', c.target_type, 'target', c.target_id,
    'anchor', c.anchor_id, 'kind', c.anchor_kind, 'quote', c.quote,
    'p', c.parent_id, 'u', c.author, 'x', c.body,
    'resolved', c.resolved_at, 'resolved_by', c.resolved_by, 'at', c.created_at)
$$;

create or replace function public.ws_inline_comments_list(p_type text, p_target text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if not ws_inline_ok(p_type, p_target, me) then raise exception 'You do not have access to comments here'; end if;
  return (select coalesce(jsonb_agg(ws_inline_comment_json(c) order by c.created_at), '[]')
    from ws_inline_comments c
    where c.target_type = p_type and c.target_id = p_target and not c.deleted);
end $$;

create or replace function public.ws_inline_comment_add(
  p_type text,
  p_target text,
  p_body text,
  p_anchor text default '',
  p_kind text default 'text',
  p_quote text default '',
  p_parent uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); par ws_inline_comments; c ws_inline_comments; m text[]; notify text[];
  v_anchor text := left(trim(coalesce(p_anchor, '')), 120);
  v_kind text := coalesce(nullif(trim(coalesce(p_kind, '')), ''), 'text');
  v_quote text := left(trim(coalesce(p_quote, '')), 400);
  v_title text := 'Vernacular HQ';
  v_page_g uuid := null;
  j jsonb;
begin
  if not ws_inline_ok(p_type, p_target, me) then raise exception 'You do not have access to comment here'; end if;
  p_body := trim(both E' \n\t' from coalesce(p_body, ''));
  if p_body = '' then raise exception 'Write something first'; end if;
  if v_kind not in ('text','checklist','section') then v_kind := 'text'; end if;
  if p_parent is not null then
    select * into par from ws_inline_comments where id = p_parent and target_type = p_type and target_id = p_target and parent_id is null and not deleted;
    if not found then raise exception 'Comment thread not found'; end if;
    v_anchor := par.anchor_id;
    v_kind := par.anchor_kind;
    v_quote := par.quote;
  elsif v_anchor = '' then
    v_anchor := 'hl_' || left(replace(gen_random_uuid()::text, '-', ''), 10);
  end if;
  select coalesce(array_agg(distinct x[1]), '{}') into m from regexp_matches(p_body, '@\[([^\]\s]+)\]', 'g') x where exists (select 1 from ws_team z where z.email = x[1]) and x[1] <> me;
  insert into ws_inline_comments (target_type, target_id, anchor_id, anchor_kind, quote, parent_id, author, body, mentions)
  values (p_type, p_target, v_anchor, v_kind, v_quote, p_parent, me, p_body, m)
  returning * into c;
  j := ws_inline_comment_json(c);
  perform ws_tell(ws_inline_watchers(p_type, p_target), 'inline_comment', j);

  if p_type = 'project' then
    select coalesce(name, 'Project') into v_title from ws_groups where id = p_target::uuid;
  elsif p_type = 'page' then
    select coalesce(title, 'Document'), group_id into v_title, v_page_g from ws_pages where id = p_target::uuid;
  elsif p_type = 'goal' then
    select coalesce(title, 'Goal') into v_title from ws_goals where id = p_target::uuid;
  elsif p_type = 'task' then
    select coalesce(title, 'Task') into v_title from ws_tasks where id = p_target::uuid;
  elsif p_type = 'message' then
    select case when g.kind = 'dm' then 'Direct message' else coalesce(g.name, 'Chat') end, m.group_id
      into v_title, v_page_g
      from ws_messages m left join ws_groups g on g.id = m.group_id where m.id = p_target::uuid;
  end if;

  -- Notify everyone @mentioned, plus thread participants on a reply (only if they have view access)
  select coalesce(array_agg(distinct e), '{}') into notify
  from unnest(
    m || case when p_parent is not null then (
      select coalesce(array_agg(distinct author), '{}') from ws_inline_comments where (id = p_parent or parent_id = p_parent) and not deleted
    ) else '{}'::text[] end
  ) e
  where e <> me and exists (select 1 from ws_team z where z.email = e) and ws_inline_ok(p_type, p_target, e);

  if cardinality(notify) > 0 then
    perform ws_tell(notify, 'inline_ping', jsonb_build_object(
      'id', c.id, 'type', p_type, 'target', p_target, 'g', v_page_g,
      'anchor', v_anchor, 'quote', left(v_quote, 120), 'title', v_title,
      'by', me, 'text', left(ws_words(p_body), 160)));
    perform ws_queue_mentions(notify, me, p_type, p_target, v_page_g, v_title, left(v_quote, 200), left(ws_words(p_body), 400));
  end if;
  return j;
end $$;

create or replace function public.ws_inline_comment_resolve(p_id uuid, p_resolved boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); c ws_inline_comments; j jsonb;
begin
  select * into c from ws_inline_comments where id = p_id and parent_id is null and not deleted;
  if not found or not ws_inline_ok(c.target_type, c.target_id, me) then raise exception 'Comment thread not found'; end if;
  update ws_inline_comments
  set resolved_at = case when p_resolved then now() else null end,
      resolved_by = case when p_resolved then me else null end
  where id = p_id returning * into c;
  j := ws_inline_comment_json(c);
  perform ws_tell(ws_inline_watchers(c.target_type, c.target_id), 'inline_comment', j);
  return j;
end $$;

create or replace function public.ws_inline_comment_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); c ws_inline_comments;
begin
  select * into c from ws_inline_comments where id = p_id and not deleted;
  if not found or not ws_inline_ok(c.target_type, c.target_id, me) then raise exception 'Comment not found'; end if;
  if c.author <> me and not is_team_admin() then raise exception 'You can only delete your own comments'; end if;
  update ws_inline_comments set deleted = true where id = p_id or parent_id = p_id;
  perform ws_tell(ws_inline_watchers(c.target_type, c.target_id), 'inline_comment',
    jsonb_build_object('id', p_id, 'type', c.target_type, 'target', c.target_id, 'gone', true));
end $$;
create or replace function public.ws_hq_get() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me(); admin boolean := is_team_admin();
begin
  return jsonb_build_object(
    'profile', (select jsonb_build_object(
      'tagline', s.tagline, 'welcome_title', s.welcome_title, 'welcome_body', s.welcome_body,
      'contact_email', s.contact_email, 'contact_phone', s.contact_phone, 'contact_address', s.contact_address,
      'updated_by', s.updated_by, 'updated_at', s.updated_at) from ws_hq_settings s where s.id = 1),
    'announcements', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'title', a.title, 'body', a.body, 'by', a.created_by, 'at', a.created_at) order by (a.kind = 'urgent') desc, a.created_at desc), '[]')
      from ws_hq_announcements a where a.active),
    'recent_pages', (select coalesce(jsonb_agg(ws_page_meta(p) order by p.updated_at desc), '[]')
      from (select * from ws_pages p where not p.archived and ws_page_ok(p, me) order by p.updated_at desc limit 8) p),
    'my_requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'note', r.note, 'status', r.status, 'at', r.created_at) order by r.created_at desc), '[]')
      from ws_access_requests r where r.requester = me and r.status = 'pending'),
    'access_requests', case when admin then (
      select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'who', r.requester, 'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'note', r.note, 'at', r.created_at) order by r.created_at desc), '[]')
      from ws_access_requests r where r.status = 'pending') else '[]'::jsonb end);
end $$;
create or replace function public.ws_hq_profile_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); s ws_hq_settings;
begin
  if not is_team_admin() then raise exception 'Only admins can edit the Vernacular HQ intro'; end if;
  update ws_hq_settings set
    tagline = coalesce(nullif(trim(p ->> 'tagline'), ''), tagline),
    welcome_title = coalesce(nullif(trim(p ->> 'welcome_title'), ''), welcome_title),
    welcome_body = case when p ? 'welcome_body' then left(coalesce(p ->> 'welcome_body', ''), 4000) else welcome_body end,
    contact_email = case when p ? 'contact_email' then left(trim(coalesce(p ->> 'contact_email', '')), 120) else contact_email end,
    contact_phone = case when p ? 'contact_phone' then left(trim(coalesce(p ->> 'contact_phone', '')), 60) else contact_phone end,
    contact_address = case when p ? 'contact_address' then left(trim(coalesce(p ->> 'contact_address', '')), 200) else contact_address end,
    updated_by = me, updated_at = now()
  where id = 1 returning * into s;
  perform ws_tell(ws_everyone(), 'hq', '{}');
  return jsonb_build_object('tagline', s.tagline, 'welcome_title', s.welcome_title, 'welcome_body', s.welcome_body,
    'contact_email', s.contact_email, 'contact_phone', s.contact_phone, 'contact_address', s.contact_address,
    'updated_by', s.updated_by, 'updated_at', s.updated_at);
end $$;
-- Works for any signed-in team member (even before can_workspace is enabled) so they can check pending requests
create or replace function public.ws_access_my_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := public.current_email();
begin
  if not public.is_team() then raise exception 'You are not on the team'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'note', r.note, 'status', r.status, 'at', r.created_at) order by r.created_at desc), '[]')
    from ws_access_requests r where r.requester = me and r.status = 'pending');
end $$;
create or replace function public.ws_access_request(p_type text, p_key text, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := public.current_email(); r ws_access_requests; lbl text; g ws_groups; v_note text := left(trim(coalesce(p_note, '')), 400); j jsonb;
begin
  if not public.is_team() then raise exception 'You are not on the team'; end if;
  if p_type not in ('workspace','space','project') then raise exception 'Invalid access request type'; end if;
  if p_type <> 'workspace' and not ws_ok() then raise exception 'You do not have access to the workspace yet'; end if;
  if p_type = 'workspace' then
    p_key := 'workspace'; lbl := 'Vernacular Workspace';
    if ws_ok() then raise exception 'You already have access to Vernacular Workspace'; end if;
  elsif p_type = 'space' then
    if not (p_key = any (ws_all_spaces())) then raise exception 'Unknown workspace space'; end if;
    if ws_has_space(p_key, me) then raise exception 'You already have access to this space'; end if;
    lbl := ws_space_label(p_key);
  elsif p_type = 'project' then
    select * into g from ws_groups where id = nullif(p_key, '')::uuid and kind = 'project' and closed_at is null;
    if not found then raise exception 'Project not found'; end if;
    if ws_in(g.id, me) then raise exception 'You are already in this project'; end if;
    lbl := g.name;
  end if;
  select * into r from ws_access_requests where requester = me and target_type = p_type and target_key = p_key and status = 'pending' limit 1;
  if found then
    if v_note <> '' and v_note <> r.note then
      update ws_access_requests set note = v_note where id = r.id returning * into r;
    end if;
  else
    insert into ws_access_requests (requester, target_type, target_key, target_label, note)
    values (me, p_type, p_key, lbl, v_note) returning * into r;
    perform ws_tell(ws_admins(), 'access_request', jsonb_build_object(
      'id', r.id, 'who', r.requester, 'name', coalesce((select name from ws_people where email = me), split_part(me, '@', 1)),
      'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'note', r.note, 'at', r.created_at));
    perform ws_job(jsonb_build_object('job', 'access_request', 'id', r.id, 'who', r.requester, 'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'note', r.note, 'to', to_jsonb(ws_admins())));
  end if;
  j := jsonb_build_object('id', r.id, 'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'note', r.note, 'status', r.status, 'at', r.created_at);
  return j;
end $$;
create or replace function public.ws_access_resolve(p_id uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); r ws_access_requests; cur text[];
begin
  if not is_team_admin() then raise exception 'Only admins can review access requests'; end if;
  select * into r from ws_access_requests where id = p_id and status = 'pending';
  if not found then raise exception 'Access request already handled'; end if;
  update ws_access_requests set status = case when p_approve then 'approved' else 'declined' end, reviewed_by = me, reviewed_at = now() where id = p_id returning * into r;
  if p_approve then
    if r.target_type = 'workspace' then
      update public.team_access set can_workspace = true where email = r.requester;
    elsif r.target_type = 'space' then
      select coalesce(ws_spaces, '{}') into cur from public.team_access where email = r.requester;
      if not (r.target_key = any (cur)) then cur := array_append(cur, r.target_key); end if;
      update public.team_access set ws_spaces = cur, can_all_tasks = case when r.target_key = 'all_tasks' then true else can_all_tasks end where email = r.requester;
    elsif r.target_type = 'project' then
      insert into ws_members (group_id, email, added_by) values (r.target_key::uuid, r.requester, me) on conflict do nothing;
    end if;
  end if;
  perform ws_tell(array[r.requester], 'access_resolved', jsonb_build_object('id', r.id, 'type', r.target_type, 'key', r.target_key, 'label', r.target_label, 'approved', p_approve, 'by', me));
  perform ws_tell(array[r.requester], 'boot', '{}');
  perform ws_tell(ws_admins(), 'boot', '{}');
  return jsonb_build_object('id', r.id, 'status', r.status, 'approved', p_approve, 'who', r.requester, 'key', r.target_key, 'label', r.target_label);
end $$;
create or replace function public.ws_space_access_set(p_email text, p_space text, p_allow boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); e text := lower(trim(coalesce(p_email, ''))); cur text[]; adm boolean;
begin
  if not is_team_admin() then raise exception 'Only admins can change space permissions'; end if;
  if not (p_space = any (ws_all_spaces())) then raise exception 'Unknown workspace space'; end if;
  select coalesce(ws_spaces, '{}'), is_admin into cur, adm from public.team_access where email = e;
  if not found then raise exception 'Person is not on the team'; end if;
  if adm then raise exception 'Admins always have access to every space'; end if;
  if p_allow then
    if not (p_space = any (cur)) then cur := array_append(cur, p_space); end if;
    update ws_access_requests set status = 'approved', reviewed_by = me, reviewed_at = now() where requester = e and target_type = 'space' and target_key = p_space and status = 'pending';
  else
    cur := array_remove(cur, p_space);
  end if;
  update public.team_access set ws_spaces = cur, can_all_tasks = case when p_space = 'all_tasks' then p_allow else can_all_tasks end where email = e;
  perform ws_tell(array[e], 'boot', '{}');
  perform ws_tell(ws_admins(), 'boot', '{}');
  return jsonb_build_object('email', e, 'space', p_space, 'allow', p_allow, 'spaces', to_jsonb(cur));
end $$;
create or replace function public.ws_space_access_bulk(p_email text, p_spaces text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); e text := lower(trim(coalesce(p_email, ''))); clean text[]; adm boolean;
begin
  if not is_team_admin() then raise exception 'Only admins can change space permissions'; end if;
  select is_admin into adm from public.team_access where email = e;
  if not found then raise exception 'Person is not on the team'; end if;
  if adm then raise exception 'Admins always have access to every space'; end if;
  select coalesce(array_agg(distinct s), '{}') into clean from unnest(coalesce(p_spaces, '{}')) s where s = any (ws_all_spaces());
  update public.team_access set ws_spaces = clean, can_all_tasks = ('all_tasks' = any (clean)) where email = e;
  update ws_access_requests set status = 'approved', reviewed_by = me, reviewed_at = now()
    where requester = e and target_type = 'space' and target_key = any (clean) and status = 'pending';
  perform ws_tell(array[e], 'boot', '{}');
  perform ws_tell(ws_admins(), 'boot', '{}');
  return jsonb_build_object('email', e, 'spaces', to_jsonb(clean));
end $$;
create or replace function public.ws_space_create(p_label text, p_desc text default '', p_accent text default '#F75115', p_icon text default 'file-text') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); v_label text := left(trim(coalesce(p_label, '')), 80);
  v_desc text := left(trim(coalesce(p_desc, '')), 240);
  v_accent text := coalesce(nullif(trim(coalesce(p_accent, '')), ''), '#F75115');
  v_icon text := coalesce(nullif(trim(coalesce(p_icon, '')), ''), 'file-text');
  v_base text; v_id text; v_i int := 2; v_pos int; sp ws_spaces;
begin
  if not is_team_admin() then raise exception 'Only admins can create studio spaces'; end if;
  if v_label = '' then raise exception 'Give the studio space a name'; end if;
  v_base := trim(both '_' from regexp_replace(lower(v_label), '[^a-z0-9]+', '_', 'g'));
  if length(v_base) < 2 then v_base := 'space_' || left(replace(gen_random_uuid()::text, '-', ''), 6); end if;
  if v_base in ('hq','project','projects','all_tasks','private','workspace','meeting','hr_legal') then v_base := v_base || '_space'; end if;
  v_base := left(v_base, 34);
  v_id := v_base;
  while exists (select 1 from ws_spaces where id = v_id or doc_scope = v_id) loop
    v_id := left(v_base, 34) || '_' || v_i::text;
    v_i := v_i + 1;
  end loop;
  if v_accent !~ '^#[0-9a-fA-F]{3,8}$' then v_accent := '#F75115'; end if;
  select coalesce(max(position), 100) + 10 into v_pos from ws_spaces;
  insert into ws_spaces (id, label, description, accent, icon, kind, doc_scope, core, position, created_by)
  values (v_id, v_label, v_desc, v_accent, left(v_icon, 40), 'docs', v_id, false, v_pos, me)
  returning * into sp;
  perform ws_tell(ws_everyone(), 'boot', '{}');
  return jsonb_build_object(
    'id', sp.id, 'label', sp.label, 'desc', sp.description, 'accent', sp.accent, 'icon', sp.icon,
    'kind', sp.kind, 'scope', sp.doc_scope, 'core', sp.core, 'pos', sp.position);
end $$;
create or replace function public.ws_space_delete(p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); sp ws_spaces;
begin
  if not is_team_admin() then raise exception 'Only admins can delete studio spaces'; end if;
  select * into sp from ws_spaces where id = p_id;
  if not found then raise exception 'Studio space not found'; end if;
  if sp.core then raise exception 'Core workspace spaces cannot be deleted'; end if;
  if sp.doc_scope is not null then
    update ws_pages set archived = true, updated_at = now(), updated_by = me where scope = sp.doc_scope and not archived;
  end if;
  update public.team_access set ws_spaces = array_remove(ws_spaces, p_id) where p_id = any (ws_spaces);
  delete from ws_access_requests where target_type = 'space' and target_key = p_id;
  delete from ws_spaces where id = p_id;
  perform ws_tell(ws_everyone(), 'boot', '{}');
end $$;
create or replace function public.ws_hq_announce(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); a ws_hq_announcements; v_kind text := coalesce(nullif(p ->> 'kind', ''), 'announcement'); v_title text := trim(coalesce(p ->> 'title', ''));
begin
  if not is_line_manager() and not is_team_admin() then raise exception 'Only managers or admins can post HQ announcements'; end if;
  if v_kind not in ('announcement','urgent') then raise exception 'Invalid announcement type'; end if;
  if v_title = '' then raise exception 'Give the announcement a headline'; end if;
  if p_id is null then
    insert into ws_hq_announcements (kind, title, body, created_by) values (v_kind, v_title, coalesce(p ->> 'body', ''), me) returning * into a;
  else
    update ws_hq_announcements set kind = v_kind, title = v_title, body = coalesce(p ->> 'body', ''), active = coalesce((p ->> 'active')::boolean, true) where id = p_id returning * into a;
    if not found then raise exception 'Announcement not found'; end if;
  end if;
  perform ws_tell(ws_everyone(), 'hq', '{}');
  return jsonb_build_object('id', a.id, 'kind', a.kind, 'title', a.title, 'body', a.body, 'by', a.created_by, 'at', a.created_at);
end $$;
create or replace function public.ws_hq_announce_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if ws_me() is null or (not is_line_manager() and not is_team_admin()) then raise exception 'Only managers or admins can remove HQ announcements'; end if;
  update ws_hq_announcements set active = false where id = p_id;
  perform ws_tell(ws_everyone(), 'hq', '{}');
end $$;

create or replace function public.ws_job_task_devices(p_to text[], p_by text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('from', (select name from ws_people where email = p_by),
    'emails', (select coalesce(jsonb_agg(jsonb_build_object('email', p.email, 'name', p.name)), '[]') from ws_people p join ws_team t on t.email = p.email where p.email = any (p_to)),
    'to', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'keys', d.keys)), '[]') from ws_push d where d.email = any (p_to)))
$$;
drop view if exists public.ws_reminder_mail_waiting;
create or replace view public.ws_reminder_mail_waiting as
  select r.id, r.task_id, r.group_id, r.message_id, r.kind, r.recipient, r.created_by, r.remind_at, r.label, r.note,
         tk.title as task_title, tk.due_date, tk.due_time, g.name as project_name,
         mg.name as msg_group_name, mg.kind as msg_group_kind, msg.parent_id as msg_parent
  from public.ws_reminders r
  join public.ws_team tm on tm.email = r.recipient
  left join public.ws_tasks tk on tk.id = r.task_id
  left join public.ws_groups g on g.id = tk.group_id
  left join public.ws_messages msg on msg.id = r.message_id
  left join public.ws_groups mg on mg.id = r.group_id
  where r.sent_at is not null and r.emailed_at is null and r.sent_at > now() - interval '24 hours'
    and (
      (r.task_id is not null and tk.id is not null and not tk.archived and tk.status <> 'done')
      or (r.message_id is not null and msg.id is not null and not msg.deleted and mg.id is not null)
      or r.kind = 'note'
    );
revoke all on public.ws_reminder_mail_waiting from anon, authenticated;
create or replace function public.ws_job_reminder_mail() returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  with took as (
    update ws_reminders r set emailed_at = now() from ws_reminder_mail_waiting w where w.id = r.id and r.emailed_at is null
    returning r.id, r.task_id, r.group_id, r.message_id, r.kind, r.recipient, r.created_by, r.remind_at, r.label, r.note, r.target_type, r.target_id)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'task', t.task_id, 'g', t.group_id, 'm', t.message_id, 'p', msg.parent_id,
    'target_type', t.target_type, 'target_id', t.target_id,
    'kind', t.kind, 'to', t.recipient, 'name', ws_first(t.recipient),
    'from', (select name from ws_people where email = t.created_by),
    'title', case
      when t.kind = 'message' then coalesce(nullif(t.note, ''), left(ws_words(msg.body), 160), 'Chat message')
      when t.kind = 'note' then coalesce(nullif(t.note, ''), nullif(t.label, ''), 'Workspace reminder')
      else tk.title end,
    'due', tk.due_date, 'due_time', tk.due_time,
    'project', coalesce(g.name, 'Personal'),
    'group', case when mg.kind = 'dm' then 'Direct message' else mg.name end,
    'group_kind', mg.kind,
    'label', t.label, 'note', t.note, 'at', t.remind_at,
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'keys', d.keys)), '[]') from ws_push d where d.email = t.recipient)
  ) order by t.remind_at), '[]') into out
  from took t
  left join ws_tasks tk on tk.id = t.task_id
  left join ws_groups g on g.id = tk.group_id
  left join ws_messages msg on msg.id = t.message_id
  left join ws_groups mg on mg.id = t.group_id;
  return out;
end $$;
create or replace function public.ws_job_reminder_mail_failed(p_ids uuid[]) returns void language sql security definer set search_path = public as $$
  update ws_reminders set emailed_at = null where id = any (p_ids)
$$;

-- Unseen @mentions across the entire Workspace waiting >= 5 minutes for email fallback
drop view if exists public.ws_mention_mail_waiting;
create or replace view public.ws_mention_mail_waiting as
  select a.id, a.recipient, a.sender, a.target_type, a.target_id, a.group_id, a.title, a.quote, a.body, a.created_at
  from public.ws_mention_alerts a
  join public.ws_team tm on tm.email = a.recipient
  left join public.ws_members mb on mb.group_id = a.group_id and mb.email = a.recipient
  where a.seen_at is null
    and a.emailed_at is null
    and a.created_at <= now() - interval '5 minutes'
    and a.created_at > now() - interval '24 hours'
    and not (a.target_type in ('chat','message') and mb.last_read is not null and mb.last_read >= a.created_at);
revoke all on public.ws_mention_mail_waiting from anon, authenticated;

create or replace function public.ws_job_mention_mail() returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  with took as (
    update ws_mention_alerts a set emailed_at = now()
    from ws_mention_mail_waiting w
    where w.id = a.id and a.emailed_at is null and a.seen_at is null
    returning a.id, a.recipient, a.sender, a.target_type, a.target_id, a.group_id, a.title, a.quote, a.body, a.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'to', t.recipient, 'name', ws_first(t.recipient),
    'from', coalesce((select name from ws_people where email = t.sender), split_part(t.sender, '@', 1)),
    'type', t.target_type, 'target', t.target_id, 'g', t.group_id,
    'title', t.title, 'quote', t.quote, 'text', t.body, 'at', t.created_at,
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'keys', d.keys)), '[]') from ws_push d where d.email = t.recipient)
  ) order by t.created_at), '[]') into out
  from took t;
  return out;
end $$;

create or replace function public.ws_job_mention_mail_failed(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update ws_mention_alerts set emailed_at = null where id = any (p_ids)
$$;

-- ── For the website's server only ───────────────────────────────────────────────────────────
-- devices to alert about a message, straight away. Only people who finished for today or are on leave are left for the
-- email, unless it is urgent or for everyone. Not having marked in yet does not stop alerts.
create or replace function public.ws_job_message(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'root', m.parent_id, 'g', g.id, 'kind', g.kind, 'group', g.name, 'from', (select name from ws_people where email = m.author),
    'urgent', m.urgent, 'text', left(ws_words(m.body), 180), 'files', jsonb_array_length(m.files),
    'to', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'keys', d.keys)), '[]') from ws_alerts a join ws_people p on p.email = a.email join ws_push d on d.email = a.email
           where a.message_id = m.id and (m.urgent or m.everyone or not (p.status = 'off' and (
             coalesce((p.day_start at time zone 'Africa/Lagos')::date = ws_today(), false) or coalesce(ws_today() between p.leave_from and p.leave_to, false))))))
  from ws_messages m join ws_groups g on g.id = m.group_id where m.id = p_id and not m.deleted
$$;
create or replace function public.ws_job_devices(p_group uuid, p_to text[], p_by text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('g', g.id, 'kind', g.kind, 'group', g.name, 'from', (select name from ws_people where email = p_by),
    'to', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'keys', d.keys)), '[]') from ws_push d where d.email = any (p_to)))
  from ws_groups g where g.id = p_group
$$;
-- who is out and has had a DM, urgent, @all or @tag waiting for more than 30 minutes
-- (normal untagged group chats use ws_group_digest_waiting instead, so nobody is spammed per message)
create or replace view public.ws_mail_waiting as
  select a.email, a.message_id from public.ws_alerts a
  join public.ws_people p on p.email = a.email and p.status = 'off'
  join public.ws_team t on t.email = a.email
  join public.ws_messages m on m.id = a.message_id and not m.deleted
  join public.ws_groups g on g.id = m.group_id
  join public.ws_members b on b.group_id = m.group_id and b.email = a.email
  where a.emailed_at is null and a.created_at < now() - interval '30 minutes' and a.created_at > now() - interval '3 days' and b.last_read < m.created_at
    and (g.kind = 'dm' or m.urgent or m.everyone or a.email = any (m.mentions));
revoke all on public.ws_mail_waiting from anon, authenticated;

-- busy-group catch-up digest: 5+ unread untagged messages aged >= 2 hours in a group/project chat
create or replace view public.ws_group_digest_waiting as
  select b.group_id, b.email, g.name as group_name, count(*)::int as msg_count, min(m.created_at) as oldest_at
  from public.ws_members b
  join public.ws_team t on t.email = b.email
  join public.ws_groups g on g.id = b.group_id and g.kind in ('team','project') and g.closed_at is null
  join public.ws_messages m on m.group_id = b.group_id
    and m.kind = 'message'
    and not m.deleted
    and m.author <> b.email
    and m.created_at > b.last_read
    and m.created_at > now() - interval '3 days'
  where (b.last_digest_at is null or b.last_digest_at < b.last_read or b.last_digest_at <= now() - interval '6 hours')
  group by b.group_id, b.email, g.name
  having count(*) >= 5 and min(m.created_at) <= now() - interval '2 hours';
revoke all on public.ws_group_digest_waiting from anon, authenticated;

create or replace function public.ws_job_group_digest() returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  with took as (
    update public.ws_members b set last_digest_at = now()
    from public.ws_group_digest_waiting w
    where w.group_id = b.group_id and w.email = b.email
    returning b.group_id, b.email, w.group_name, w.msg_count, b.last_read
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'to', tk.email,
    'name', ws_first(tk.email),
    'g', tk.group_id,
    'group', tk.group_name,
    'count', tk.msg_count,
    'senders', (select coalesce(jsonb_agg(distinct coalesce(p.name, split_part(m.author, '@', 1))), '[]')
                from ws_messages m left join ws_people p on p.email = m.author
                where m.group_id = tk.group_id and m.kind = 'message' and not m.deleted and m.author <> tk.email and m.created_at > tk.last_read),
    'preview', (select coalesce(jsonb_agg(jsonb_build_object('from', q.fn, 'text', q.txt, 'at', q.at) order by q.at desc), '[]')
                from (select coalesce(p.name, split_part(m.author, '@', 1)) as fn, left(ws_words(m.body), 160) as txt, m.created_at as at
                      from ws_messages m left join ws_people p on p.email = m.author
                      where m.group_id = tk.group_id and m.kind = 'message' and not m.deleted and m.author <> tk.email and m.created_at > tk.last_read
                      order by m.created_at desc limit 3) q)
  ) order by tk.msg_count desc), '[]') into out
  from took tk;
  return out;
end $$;

create or replace function public.ws_job_group_digest_failed(p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare el jsonb;
begin
  for el in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    update ws_members set last_digest_at = null where group_id = (el ->> 'g')::uuid and email = (el ->> 'to');
  end loop;
end $$;
-- hands over what to email, and marks it as sent so nobody is emailed twice
create or replace function public.ws_job_mail() returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  with took as (
    update ws_alerts a set emailed_at = now() from ws_mail_waiting w where w.email = a.email and w.message_id = a.message_id and a.emailed_at is null returning a.email, a.message_id)
  select coalesce(jsonb_agg(q), '[]') into out from (
    select jsonb_build_object('to', t.email, 'name', ws_first(t.email), 'list', jsonb_agg(jsonb_build_object('id', m.id, 'g', g.id, 'kind', g.kind, 'group', g.name,
      'from', (select name from ws_people where email = m.author), 'urgent', m.urgent, 'text', left(ws_words(m.body), 400), 'files', jsonb_array_length(m.files),
      'tag', t.email = any (m.mentions) or m.everyone, 'at', m.created_at) order by m.urgent desc, m.created_at)) q
    from took t join ws_messages m on m.id = t.message_id join ws_groups g on g.id = m.group_id group by t.email) z;
  return out;
end $$;
create or replace function public.ws_job_mail_failed(p_email text, p_ids uuid[]) returns void language sql security definer set search_path = public as $$
  update ws_alerts set emailed_at = null where email = p_email and message_id = any (p_ids)
$$;
-- who was called into a Holler and still has not joined after 2 minutes while the Holler is still live
create or replace view public.ws_holler_mail_waiting as
  select r.id, r.group_id, r.caller, r.email, r.created_at from public.ws_holler_rings r
  join public.ws_team t on t.email = r.email
  join public.ws_members b on b.group_id = r.group_id and b.email = r.email
  join public.ws_groups g on g.id = r.group_id and g.closed_at is null
  where r.emailed_at is null
    and r.created_at <= now() - interval '2 minutes'
    and r.created_at > now() - interval '30 minutes'
    and exists (select 1 from public.ws_holler h where h.group_id = r.group_id and h.beat_at > now() - interval '70 seconds')
    and not exists (select 1 from public.ws_holler h where h.group_id = r.group_id and h.email = r.email and h.beat_at > now() - interval '70 seconds');
revoke all on public.ws_holler_mail_waiting from anon, authenticated;
create or replace function public.ws_job_holler_mail() returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  with took as (
    update ws_holler_rings r set emailed_at = now() from ws_holler_mail_waiting w where w.id = r.id and r.emailed_at is null
    returning r.id, r.group_id, r.caller, r.email, r.created_at)
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'to', t.email, 'name', ws_first(t.email), 'g', g.id, 'kind', g.kind, 'group', g.name,
    'from', (select name from ws_people where email = t.caller), 'at', t.created_at) order by t.created_at), '[]') into out
  from took t join ws_groups g on g.id = t.group_id;
  return out;
end $$;
create or replace function public.ws_job_holler_mail_failed(p_ids uuid[]) returns void language sql security definer set search_path = public as $$
  update ws_holler_rings set emailed_at = null where id = any (p_ids)
$$;

-- ── Expressive Automations Engine (Monday.com × Airtable unified across Tasks & Custom Databases) ──
create or replace function public.ws_auto_can(p_scope text, p_target uuid, p_email text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare dbp ws_pages;
begin
  if p_scope = 'tasks' then return ws_can_all_tasks(p_email); end if;
  if p_scope = 'database' and p_target is not null then
    select * into dbp from ws_pages where id = p_target and kind = 'database' and not archived;
    return found and ws_page_ok(dbp, p_email);
  end if;
  return false;
end $$;

create or replace function public.ws_auto_json(a ws_automations) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'id', a.id, 'scope', a.scope, 'target_id', a.target_id, 'name', a.name, 'enabled', a.enabled,
    'trigger', a.trigger_cfg, 'conditions', a.conditions, 'actions', a.actions,
    'last_run', a.last_run_at, 'run_count', a.run_count, 'by', a.created_by, 'at', a.created_at, 'upd', a.updated_at
  )
$$;

create or replace function public.ws_auto_field_val(p_item jsonb, p_field text) returns text language plpgsql immutable as $$
declare v jsonb;
begin
  if p_item is null or p_field is null or p_field = '' then return ''; end if;
  if p_field in ('title','status','priority','due','g','due_time') then
    if p_item ? p_field then return coalesce(p_item ->> p_field, ''); end if;
    if (p_item -> 'props') ? p_field then return coalesce((p_item -> 'props') ->> p_field, ''); end if;
    return '';
  elsif p_field in ('who','inf','tags') then
    v := p_item -> p_field;
    if jsonb_typeof(v) = 'array' then
      return coalesce((select string_agg(x, ',') from jsonb_array_elements_text(v) x), '');
    end if;
    return coalesce(p_item ->> p_field, '');
  elsif (p_item -> 'props') ? p_field then
    v := (p_item -> 'props') -> p_field;
    if jsonb_typeof(v) = 'array' then
      return coalesce((select string_agg(x, ',') from jsonb_array_elements_text(v) x), '');
    elsif jsonb_typeof(v) = 'boolean' then
      return case when v::boolean then 'true' else 'false' end;
    end if;
    return coalesce((p_item -> 'props') ->> p_field, '');
  end if;
  return '';
end $$;

create or replace function public.ws_auto_token(p_tpl text, p_ctx jsonb) returns text
language plpgsql stable security definer set search_path = public as $$
declare out text := coalesce(p_tpl, '');
  v_item jsonb := coalesce(p_ctx -> 'item', '{}'::jsonb);
  v_actor text := coalesce(p_ctx ->> 'actor', '');
  v_actor_name text; v_proj text := ''; v_who text := ''; v_inf text := '';
  v_today text := to_char((now() at time zone 'Africa/Lagos')::date, 'DD Mon YYYY');
  k text; val text;
begin
  if out = '' or position('{{' in out) = 0 then return out; end if;
  select coalesce(name, split_part(v_actor, '@', 1)) into v_actor_name from ws_people where email = v_actor;
  v_actor_name := coalesce(v_actor_name, split_part(v_actor, '@', 1), 'Vernacular');
  if nullif(v_item ->> 'g', '') is not null then
    select coalesce(name, '') into v_proj from ws_groups where id = (v_item ->> 'g')::uuid;
  end if;
  if jsonb_typeof(v_item -> 'who') = 'array' then
    select coalesce(string_agg(coalesce(p.name, split_part(e, '@', 1)), ', '), '') into v_who
    from jsonb_array_elements_text(v_item -> 'who') e left join ws_people p on p.email = e;
  end if;
  if jsonb_typeof(v_item -> 'inf') = 'array' then
    select coalesce(string_agg(coalesce(p.name, split_part(e, '@', 1)), ', '), '') into v_inf
    from jsonb_array_elements_text(v_item -> 'inf') e left join ws_people p on p.email = e;
  end if;
  out := replace(out, '{{title}}', coalesce(v_item ->> 'title', 'Untitled'));
  out := replace(out, '{{status}}', replace(coalesce(v_item ->> 'status', (v_item -> 'props') ->> 'status', ''), '_', ' '));
  out := replace(out, '{{priority}}', coalesce(v_item ->> 'priority', ''));
  out := replace(out, '{{due}}', coalesce(v_item ->> 'due', (v_item -> 'props') ->> 'date', 'No due date'));
  out := replace(out, '{{project}}', coalesce(nullif(v_proj, ''), 'Personal'));
  out := replace(out, '{{actor}}', v_actor_name);
  out := replace(out, '{{today}}', v_today);
  out := replace(out, '{{responsible}}', v_who);
  out := replace(out, '{{informed}}', v_inf);
  out := replace(out, '{{comment}}', coalesce(p_ctx ->> 'comment', ''));
  if jsonb_typeof(v_item -> 'props') = 'object' then
    for k in select jsonb_object_keys(v_item -> 'props') loop
      val := ws_auto_field_val(v_item, k);
      out := replace(out, '{{prop.' || k || '}}', coalesce(val, ''));
    end loop;
  end if;
  return out;
end $$;

create or replace function public.ws_auto_match_conds(p_conds jsonb, p_item jsonb) returns boolean
language plpgsql immutable as $$
declare v_match text := coalesce(p_conds ->> 'match', 'all');
  v_rules jsonb := coalesce(p_conds -> 'rules', '[]'::jsonb);
  r jsonb; fv text; tv text; op text; hit boolean; n_fv numeric; n_tv numeric;
begin
  if jsonb_typeof(v_rules) <> 'array' or jsonb_array_length(v_rules) = 0 then return true; end if;
  for r in select * from jsonb_array_elements(v_rules) loop
    fv := lower(trim(ws_auto_field_val(p_item, r ->> 'field')));
    tv := lower(trim(coalesce(r ->> 'val', '')));
    op := coalesce(r ->> 'op', 'is');
    hit := false;
    if op = 'is' then hit := (fv = tv);
    elsif op = 'is_not' then hit := (fv <> tv);
    elsif op = 'contains' then hit := (tv = '' or position(tv in fv) > 0);
    elsif op = 'empty' then hit := (fv = '' or fv = 'false');
    elsif op = 'not_empty' then hit := (fv <> '' and fv <> 'false');
    elsif op in ('gt','lt') then
      begin
        n_fv := nullif(fv, '')::numeric; n_tv := nullif(tv, '')::numeric;
        hit := (n_fv is not null and n_tv is not null and ((op = 'gt' and n_fv > n_tv) or (op = 'lt' and n_fv < n_tv)));
      exception when others then hit := false; end;
    end if;
    if v_match = 'all' and not hit then return false; end if;
    if v_match = 'any' and hit then return true; end if;
  end loop;
  return v_match = 'all';
end $$;

create or replace function public.ws_auto_recipients(p_to text, p_people jsonb, p_ctx jsonb, p_actor text) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare v_item jsonb := coalesce(p_ctx -> 'item', '{}'::jsonb);
  res text[] := '{}'; v_gid uuid;
begin
  if p_to = 'everyone' then
    res := ws_everyone();
  elsif p_to = 'admins' then
    res := ws_admins();
  elsif p_to = 'responsible' then
    if jsonb_typeof(v_item -> 'who') = 'array' then
      select coalesce(array_agg(distinct e), '{}') into res from jsonb_array_elements_text(v_item -> 'who') e;
    elsif jsonb_typeof((v_item -> 'props') -> 'owner') = 'array' then
      select coalesce(array_agg(distinct e), '{}') into res from jsonb_array_elements_text((v_item -> 'props') -> 'owner') e;
    end if;
  elsif p_to = 'informed' then
    if jsonb_typeof(v_item -> 'inf') = 'array' then
      select coalesce(array_agg(distinct e), '{}') into res from jsonb_array_elements_text(v_item -> 'inf') e;
    end if;
  elsif p_to = 'project' then
    v_gid := nullif(v_item ->> 'g', '')::uuid;
    if v_gid is not null then res := ws_members_of(v_gid); end if;
  elsif p_to = 'actor' then
    if nullif(p_actor, '') is not null then res := array[p_actor]; end if;
  elsif p_to = 'people' and jsonb_typeof(p_people) = 'array' then
    select coalesce(array_agg(distinct e), '{}') into res from jsonb_array_elements_text(p_people) e;
  end if;
  return coalesce((select array_agg(distinct e) from unnest(res) e where exists (select 1 from ws_team x where x.email = e)), '{}');
end $$;

create or replace function public.ws_auto_exec(p_rule ws_automations, p_ctx jsonb, p_actor text, p_dry boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_depth int := coalesce(nullif(current_setting('app.ws_auto_depth', true), '')::int, 0);
  v_item jsonb := coalesce(p_ctx -> 'item', '{}'::jsonb);
  v_item_id uuid := nullif(v_item ->> 'id', '')::uuid;
  v_trig_lbl text := coalesce(p_ctx ->> 'trigger_label', p_rule.trigger_cfg ->> 'type', 'event');
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  act jsonb; atype text; v_steps jsonb := '[]'::jsonb; v_summary text := '';
  v_msg text; v_sub text; v_rec text[]; v_gid uuid; v_field text; v_val text; v_mode text; v_days int;
  m ws_messages; tk ws_tasks; dbp ws_pages; nr ws_pages; tc ws_task_comments; pc ws_page_comments;
  v_who text[]; v_t_title text; v_t_desc text; v_t_pri text; v_t_st text; v_t_g uuid; v_due date; v_target_db uuid; v_props jsonb;
  v_err text;
  -- the rule may only reach what the person who saved it could reach, whoever sets it off
  v_owner text := coalesce(p_rule.run_as, p_rule.created_by);
begin
  if not exists (select 1 from ws_team where email = v_owner) then
    return jsonb_build_object('status', 'skipped', 'reason', 'owner_left');
  end if;
  if (p_rule.scope = 'tasks' and not ws_can_all_tasks(v_owner)) or (p_rule.scope = 'database'
      and not exists (select 1 from ws_pages d where d.id = p_rule.target_id and not d.archived and v_owner = any (ws_page_watchers(d)))) then
    return jsonb_build_object('status', 'skipped', 'reason', 'owner_lost_access');
  end if;
  if v_depth >= 2 then
    return jsonb_build_object('status', 'skipped', 'reason', 'recursion_limit');
  end if;

  if not ws_auto_match_conds(p_rule.conditions, v_item) then
    if p_dry then
      return jsonb_build_object('status', 'skipped', 'summary', 'Conditions did not match this item', 'details', '[]'::jsonb);
    end if;
    return jsonb_build_object('status', 'skipped');
  end if;

  perform set_config('app.ws_auto_depth', (v_depth + 1)::text, true);

  begin
    for act in select * from jsonb_array_elements(coalesce(p_rule.actions, '[]'::jsonb)) loop
      atype := coalesce(act ->> 'type', '');

      if atype = 'update_field' and v_item_id is not null then
        v_field := coalesce(act ->> 'field', '');
        v_mode := coalesce(act ->> 'mode', 'set');
        v_val := ws_auto_token(coalesce(act ->> 'value', ''), p_ctx);
        v_days := coalesce(nullif(act ->> 'days', '')::int, 0);
        if p_dry then
          v_steps := v_steps || jsonb_build_array('Would update ' || v_field || ' (' || v_mode || case when v_val <> '' then ': ' || v_val else '' end || ')');
        elsif p_rule.scope = 'tasks' then
          select * into tk from ws_tasks where id = v_item_id and not archived;
          if found then
            if v_field = 'status' and v_val in ('not_started','up_next','on_hold','in_progress','in_review','done') then
              update ws_tasks set status = v_val,
                completed_at = case when v_val = 'done' then coalesce(completed_at, now()) else null end,
                updated_at = clock_timestamp(), updated_by = p_actor where id = tk.id returning * into tk;
            elsif v_field = 'priority' and v_val in ('high','medium','low') then
              update ws_tasks set priority = v_val, updated_at = clock_timestamp(), updated_by = p_actor where id = tk.id returning * into tk;
            elsif v_field = 'completed' then
              update ws_tasks set completed_at = case when v_mode = 'clear' then null else now() end,
                updated_at = clock_timestamp(), updated_by = p_actor where id = tk.id returning * into tk;
            elsif v_field = 'due' then
              v_due := case when v_mode = 'clear' then null when v_mode = 'today' then v_today when v_mode = 'shift_days' then coalesce(tk.due_date, v_today) + v_days else nullif(v_val, '')::date end;
              update ws_tasks set due_date = v_due, updated_at = clock_timestamp(), updated_by = p_actor where id = tk.id returning * into tk;
            elsif v_field in ('who','inf') then
              v_who := case when v_mode = 'clear' then '{}'::text[] else ws_auto_recipients('people', coalesce(act -> 'people', '[]'::jsonb), p_ctx, p_actor) end;
              if v_field = 'who' then update ws_tasks set responsible = v_who, updated_at = clock_timestamp(), updated_by = p_actor where id = tk.id returning * into tk;
              else update ws_tasks set informed = v_who, updated_at = clock_timestamp(), updated_by = p_actor where id = tk.id returning * into tk; end if;
            end if;
            perform ws_tell(ws_task_watchers(tk), 'task', ws_task_json(tk));
            v_steps := v_steps || jsonb_build_array('Updated task ' || v_field);
          end if;
        elsif p_rule.scope = 'database' and p_rule.target_id is not null then
          select * into dbp from ws_pages where id = p_rule.target_id and kind = 'database' and not archived;
          select * into nr from ws_pages where id = v_item_id and parent_id = p_rule.target_id and not archived;
          if found and dbp.id is not null then
            if v_mode = 'clear' then v_props := coalesce(nr.db_props, '{}'::jsonb) - v_field;
            elsif v_mode = 'today' then v_props := coalesce(nr.db_props, '{}'::jsonb) || jsonb_build_object(v_field, to_char(v_today, 'YYYY-MM-DD'));
            elsif v_mode = 'shift_days' then
              v_due := coalesce(nullif(nr.db_props ->> v_field, '')::date, v_today) + v_days;
              v_props := coalesce(nr.db_props, '{}'::jsonb) || jsonb_build_object(v_field, to_char(v_due, 'YYYY-MM-DD'));
            else
              v_props := coalesce(nr.db_props, '{}'::jsonb) || jsonb_build_object(v_field, to_jsonb(v_val));
            end if;
            update ws_pages set db_props = v_props, updated_at = clock_timestamp(), updated_by = p_actor where id = nr.id returning * into nr;
            perform ws_tell(ws_page_watchers(dbp), 'db_row', ws_db_row_json(nr));
            v_steps := v_steps || jsonb_build_array('Updated ' || v_field);
          end if;
        end if;

      elsif atype = 'notify' then
        v_rec := ws_auto_recipients(coalesce(act ->> 'to', 'informed'), act -> 'people', p_ctx, p_actor);
        v_msg := ws_auto_token(coalesce(nullif(trim(act ->> 'message'), ''), '{{title}} updated'), p_ctx);
        if p_dry then
          v_steps := v_steps || jsonb_build_array('Would notify ' || cardinality(v_rec) || ' people: ' || left(v_msg, 120));
        elsif cardinality(v_rec) > 0 then
          perform ws_tell(v_rec, 'auto_ping', jsonb_build_object(
            'id', p_rule.id, 'name', p_rule.name, 'scope', p_rule.scope, 'target', p_rule.target_id,
            'item', v_item_id, 'title', coalesce(v_item ->> 'title', p_rule.name), 'text', left(v_msg, 400), 'by', p_actor));
          perform ws_job(jsonb_build_object('job', 'task', 'id', coalesce(v_item_id, p_rule.id), 'title', p_rule.name, 'to', to_jsonb(v_rec), 'by', p_actor, 'kind', 'automation', 'text', left(v_msg, 300)));
          v_steps := v_steps || jsonb_build_array('Notified ' || cardinality(v_rec) || ' people');
        else
          v_steps := v_steps || jsonb_build_array('Notify skipped (no recipients)');
        end if;

      elsif atype = 'post_chat' then
        v_msg := ws_auto_token(coalesce(nullif(trim(act ->> 'message'), ''), '{{title}}'), p_ctx);
        v_gid := null;
        if coalesce(act ->> 'channel', 'general') = 'general' then
          select id into v_gid from ws_groups where auto = 'all' limit 1;
        elsif (act ->> 'channel') = 'project' then
          v_gid := nullif(v_item ->> 'g', '')::uuid;
          if v_gid is null then select id into v_gid from ws_groups where auto = 'all' limit 1; end if;
        elsif nullif(act ->> 'group_id', '') is not null then
          v_gid := (act ->> 'group_id')::uuid;
        end if;
        if p_dry then
          v_steps := v_steps || jsonb_build_array('Would post to chat: ' || left(v_msg, 120));
        elsif v_gid is not null and not exists (select 1 from ws_groups g where g.id = v_gid and g.closed_at is null
            and (v_owner = any (ws_members_of(v_gid)) or (g.kind = 'project' and ws_can_all_tasks(v_owner)))) then
          v_steps := v_steps || jsonb_build_array('Not posted: the owner of this automation is not in that chat');
        elsif v_gid is not null and trim(v_msg) <> '' then
          -- signed by the owner, not by whoever happened to set it off
          insert into ws_messages (group_id, author, kind, body, plain)
          values (v_gid, v_owner, 'message', left(v_msg, 4000), ws_plain(v_msg))
          returning * into m;
          perform ws_tell(ws_members_of(v_gid), 'message', ws_message_json(m));
          v_steps := v_steps || jsonb_build_array('Posted in chat');
        end if;

      elsif atype = 'send_email' then
        v_rec := ws_auto_recipients(coalesce(act ->> 'to', 'informed'), act -> 'people', p_ctx, p_actor);
        v_sub := ws_auto_token(coalesce(nullif(trim(act ->> 'subject'), ''), p_rule.name), p_ctx);
        v_msg := ws_auto_token(coalesce(nullif(trim(act ->> 'message'), ''), '{{title}}'), p_ctx);
        if p_dry then
          v_steps := v_steps || jsonb_build_array('Would email ' || cardinality(v_rec) || ' people: ' || left(v_sub, 80));
        elsif cardinality(v_rec) > 0 then
          perform ws_job(jsonb_build_object('job', 'task', 'id', coalesce(v_item_id, p_rule.id), 'title', v_sub, 'to', to_jsonb(v_rec), 'by', p_actor, 'kind', 'automation', 'text', left(v_msg, 600)));
          v_steps := v_steps || jsonb_build_array('Queued email to ' || cardinality(v_rec) || ' people');
        end if;

      elsif atype = 'create_task' then
        v_t_title := left(ws_auto_token(coalesce(nullif(trim(act ->> 'title'), ''), '{{title}}'), p_ctx), 200);
        v_t_desc := ws_auto_token(coalesce(act ->> 'desc', ''), p_ctx);
        v_t_pri := case when (act ->> 'priority') in ('high','medium','low') then act ->> 'priority' else 'medium' end;
        v_t_st := case when (act ->> 'status') in ('not_started','up_next','on_hold','in_progress','in_review','done') then act ->> 'status' else 'not_started' end;
        v_t_g := case when (act ->> 'g') = 'same' then nullif(v_item ->> 'g', '')::uuid else nullif(act ->> 'g', '')::uuid end;
        v_due := case when act ? 'due_offset' and nullif(act ->> 'due_offset', '') is not null then v_today + (act ->> 'due_offset')::int else null end;
        v_who := ws_auto_recipients(coalesce(act ->> 'who_mode', 'people'), act -> 'who', p_ctx, p_actor);
        if cardinality(v_who) = 0 and nullif(p_actor, '') is not null then v_who := array[p_actor]; end if;
        if p_dry then
          v_steps := v_steps || jsonb_build_array('Would create task "' || v_t_title || '"');
        elsif v_t_g is not null and not (v_owner = any (ws_members_of(v_t_g))) and not ws_can_all_tasks(v_owner) then
          v_steps := v_steps || jsonb_build_array('No task added: the owner of this automation is not in that project');
        else
          insert into ws_tasks (group_id, title, description, status, priority, due_date, responsible, plain, created_by, updated_by)
          values (v_t_g, v_t_title, v_t_desc, v_t_st, v_t_pri, v_due, v_who, ws_plain(v_t_title || ' ' || v_t_desc), coalesce(nullif(p_actor, ''), p_rule.created_by), coalesce(nullif(p_actor, ''), p_rule.created_by))
          returning * into tk;
          perform ws_tell(ws_task_watchers(tk), 'task', ws_task_json(tk));
          v_steps := v_steps || jsonb_build_array('Created task "' || v_t_title || '"');
        end if;

      elsif atype = 'create_subtask' and p_rule.scope = 'tasks' and v_item_id is not null then
        v_t_title := left(ws_auto_token(coalesce(nullif(trim(act ->> 'title'), ''), 'Follow-up step'), p_ctx), 200);
        if p_dry then
          v_steps := v_steps || jsonb_build_array('Would create subtask "' || v_t_title || '"');
        else
          select * into tk from ws_tasks where id = v_item_id and not archived;
          if found then
            v_who := case when coalesce(act ->> 'who_mode', 'parent') = 'parent' then tk.responsible
              else ws_auto_recipients(coalesce(act ->> 'who_mode', 'people'), act -> 'who', p_ctx, p_actor) end;
            insert into ws_tasks (group_id, parent_id, title, status, priority, responsible, plain, created_by, updated_by)
            values (tk.group_id, tk.id, v_t_title, 'not_started', tk.priority, v_who, ws_plain(v_t_title), coalesce(nullif(p_actor, ''), p_rule.created_by), coalesce(nullif(p_actor, ''), p_rule.created_by))
            returning * into tk;
            perform ws_tell(ws_task_watchers(tk), 'task', ws_task_json(tk));
            v_steps := v_steps || jsonb_build_array('Created subtask "' || v_t_title || '"');
          end if;
        end if;

      elsif atype = 'create_db_row' then
        v_target_db := nullif(act ->> 'db_id', '')::uuid;
        v_t_title := left(ws_auto_token(coalesce(nullif(trim(act ->> 'title'), ''), '{{title}}'), p_ctx), 200);
        if p_dry then
          v_steps := v_steps || jsonb_build_array('Would create database row "' || v_t_title || '"');
        elsif v_target_db is not null then
          select * into dbp from ws_pages where id = v_target_db and kind = 'database' and not archived;
          if found and v_owner = any (ws_page_watchers(dbp)) then
            v_props := '{}'::jsonb;
            if jsonb_typeof(act -> 'props') = 'object' then
              select coalesce(jsonb_object_agg(k, to_jsonb(ws_auto_token(v, p_ctx))), '{}'::jsonb) into v_props
              from jsonb_each_text(act -> 'props') as kv(k, v);
            end if;
            insert into ws_pages (parent_id, group_id, scope, kind, title, db_props, plain, position, created_by, updated_by)
            values (dbp.id, dbp.group_id, dbp.scope, 'page', v_t_title, v_props, ws_plain(v_t_title || ' ' || v_props::text),
              (select coalesce(max(position), 0) + 1 from ws_pages where parent_id = dbp.id and not archived),
              coalesce(nullif(p_actor, ''), p_rule.created_by), coalesce(nullif(p_actor, ''), p_rule.created_by))
            returning * into nr;
            perform ws_tell(ws_page_watchers(dbp), 'db_row', ws_db_row_json(nr));
            v_steps := v_steps || jsonb_build_array('Added row "' || v_t_title || '" to ' || dbp.title);
          end if;
        end if;

      elsif atype = 'add_comment' and v_item_id is not null then
        v_msg := ws_auto_token(coalesce(nullif(trim(act ->> 'message'), ''), 'Automated update'), p_ctx);
        if p_dry then
          v_steps := v_steps || jsonb_build_array('Would add comment: ' || left(v_msg, 120));
        elsif p_rule.scope = 'tasks' then
          insert into ws_task_comments (task_id, author, body) values (v_item_id, v_owner, left(v_msg, 4000)) returning * into tc;
          select * into tk from ws_tasks where id = v_item_id;
          if found then
            perform ws_tell(ws_task_watchers(tk), 'task_comment', jsonb_build_object('id', tc.id, 'task', tk.id, 'u', tc.author, 'x', tc.body, 'at', tc.created_at));
            perform ws_tell(ws_task_watchers(tk), 'task', ws_task_json(tk));
          end if;
          v_steps := v_steps || jsonb_build_array('Added task comment');
        elsif p_rule.scope = 'database' then
          insert into ws_page_comments (page_id, author, body) values (v_item_id, v_owner, left(v_msg, 4000)) returning * into pc;
          select * into nr from ws_pages where id = v_item_id;
          if found then
            perform ws_tell(ws_page_watchers(nr), 'page_comment', jsonb_build_object('id', pc.id, 'page', nr.id, 'u', pc.author, 'x', pc.body, 'at', pc.created_at));
          end if;
          v_steps := v_steps || jsonb_build_array('Added page comment');
        end if;
      end if;
    end loop;

    v_summary := coalesce((select string_agg(x, ' · ') from jsonb_array_elements_text(v_steps) x), 'Completed');
    if not p_dry then
      insert into ws_automation_runs (automation_id, scope, target_id, automation_name, status, trigger_label, summary, details)
      values (p_rule.id, p_rule.scope, p_rule.target_id, p_rule.name, 'ok', left(v_trig_lbl, 120), left(v_summary, 400), v_steps);
      update ws_automations set last_run_at = clock_timestamp(), run_count = run_count + 1 where id = p_rule.id;
    end if;
    perform set_config('app.ws_auto_depth', v_depth::text, true);
    return jsonb_build_object('status', 'ok', 'summary', v_summary, 'details', v_steps);
  exception when others then
    v_err := sqlerrm;
    perform set_config('app.ws_auto_depth', v_depth::text, true);
    if not p_dry then
      insert into ws_automation_runs (automation_id, scope, target_id, automation_name, status, trigger_label, summary, details)
      values (p_rule.id, p_rule.scope, p_rule.target_id, p_rule.name, 'error', left(v_trig_lbl, 120), left(v_err, 400), jsonb_build_array(v_err));
    end if;
    return jsonb_build_object('status', 'error', 'summary', v_err);
  end;
end $$;

create or replace function public.ws_auto_fire(p_scope text, p_target uuid, p_event text, p_before jsonb, p_after jsonb, p_actor text, p_extra jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r ws_automations; ttype text; fld text; bv text; av text; want_to text; want_from text; matched boolean;
  v_ctx jsonb;
begin
  if coalesce(nullif(current_setting('app.ws_auto_depth', true), '')::int, 0) >= 2 then return; end if;
  for r in select * from ws_automations where enabled and scope = p_scope and target_id is not distinct from p_target loop
    ttype := coalesce(r.trigger_cfg ->> 'type', '');
    matched := false;
    if p_event = 'item_created' and ttype = 'item_created' then
      matched := true;
    elsif p_event = 'all_subtasks_done' and ttype = 'all_subtasks_done' then
      matched := true;
    elsif p_event = 'comment_added' and ttype = 'comment_added' then
      matched := true;
    elsif p_event = 'item_updated' then
      if ttype = 'status_changed' then
        bv := ws_auto_field_val(p_before, 'status'); av := ws_auto_field_val(p_after, 'status');
        want_to := coalesce(r.trigger_cfg ->> 'to', ''); want_from := coalesce(r.trigger_cfg ->> 'from', '');
        matched := (bv <> av) and (want_to = '' or av = want_to) and (want_from = '' or bv = want_from);
      elsif ttype = 'field_changed' then
        fld := coalesce(r.trigger_cfg ->> 'field', '');
        bv := ws_auto_field_val(p_before, fld); av := ws_auto_field_val(p_after, fld);
        want_to := coalesce(r.trigger_cfg ->> 'to', '');
        matched := (fld <> '' and bv <> av) and (want_to = '' or lower(av) = lower(want_to));
      end if;
    end if;
    if matched then
      v_ctx := jsonb_build_object('item', p_after, 'before', p_before, 'actor', p_actor,
        'trigger_label', coalesce(p_after ->> 'title', p_event)) || coalesce(p_extra, '{}'::jsonb);
      perform ws_auto_exec(r, v_ctx, p_actor, false);
    end if;
  end loop;
end $$;

create or replace function public.ws_automations_list(p_scope text, p_target uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if p_scope not in ('tasks','database') then raise exception 'Invalid automation scope'; end if;
  if not ws_auto_can(p_scope, p_target, me) then raise exception 'You do not have access to automations here'; end if;
  return (select coalesce(jsonb_agg(ws_auto_json(a) order by a.created_at desc), '[]')
    from ws_automations a where a.scope = p_scope and a.target_id is not distinct from p_target);
end $$;

create or replace function public.ws_automation_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); a ws_automations; had ws_automations;
  v_scope text; v_target uuid; v_name text; v_en boolean; v_trig jsonb; v_cond jsonb; v_acts jsonb;
begin
  if p_id is not null then
    select * into had from ws_automations where id = p_id;
    if not found then raise exception 'Automation not found'; end if;
    if not ws_auto_can(had.scope, had.target_id, me) then raise exception 'You do not have permission to edit this automation'; end if;
  end if;
  v_scope := coalesce(had.scope, nullif(trim(coalesce(p ->> 'scope', '')), ''), 'tasks');
  if v_scope not in ('tasks','database') then raise exception 'Invalid automation scope'; end if;
  v_target := case when p_id is null then nullif(p ->> 'target_id', '')::uuid else had.target_id end;
  if v_scope = 'tasks' then v_target := null; end if;
  if not ws_auto_can(v_scope, v_target, me) then raise exception 'You do not have permission to edit automations here'; end if;
  v_name := trim(coalesce(p ->> 'name', had.name, ''));
  if v_name = '' then raise exception 'Give this automation a name'; end if;
  if length(v_name) > 140 then v_name := left(v_name, 140); end if;
  v_en := case when p ? 'enabled' then coalesce((p ->> 'enabled')::boolean, true) else coalesce(had.enabled, true) end;
  v_trig := case when p ? 'trigger' and jsonb_typeof(p -> 'trigger') = 'object' then p -> 'trigger' else coalesce(had.trigger_cfg, '{}'::jsonb) end;
  v_cond := case when p ? 'conditions' and jsonb_typeof(p -> 'conditions') = 'object' then p -> 'conditions' else coalesce(had.conditions, '{"match":"all","rules":[]}'::jsonb) end;
  v_acts := case when p ? 'actions' and jsonb_typeof(p -> 'actions') = 'array' then p -> 'actions' else coalesce(had.actions, '[]'::jsonb) end;
  if p_id is null then
    insert into ws_automations (scope, target_id, name, enabled, trigger_cfg, conditions, actions, created_by, run_as)
    values (v_scope, v_target, v_name, v_en, v_trig, v_cond, v_acts, me, me) returning * into a;
  else
    update ws_automations set name = v_name, enabled = v_en, trigger_cfg = v_trig, conditions = v_cond, actions = v_acts, run_as = me, updated_at = clock_timestamp()
    where id = p_id returning * into a;
  end if;
  return ws_auto_json(a);
end $$;

create or replace function public.ws_automation_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); a ws_automations;
begin
  select * into a from ws_automations where id = p_id;
  if not found then raise exception 'Automation not found'; end if;
  if not ws_auto_can(a.scope, a.target_id, me) then raise exception 'You do not have permission to delete this automation'; end if;
  delete from ws_automations where id = p_id;
end $$;

create or replace function public.ws_automation_runs_list(p_scope text, p_target uuid default null, p_limit int default 40) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := ws_me();
begin
  if p_scope not in ('tasks','database') then raise exception 'Invalid automation scope'; end if;
  if not ws_auto_can(p_scope, p_target, me) then raise exception 'You do not have access to run history here'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'auto', r.automation_id, 'name', r.automation_name, 'status', r.status,
    'trigger', r.trigger_label, 'summary', r.summary, 'details', r.details, 'at', r.ran_at
  ) order by r.ran_at desc), '[]')
    from (select * from ws_automation_runs where scope = p_scope and target_id is not distinct from p_target order by ran_at desc limit greatest(1, least(coalesce(p_limit, 40), 100))) r);
end $$;

create or replace function public.ws_automation_test(p_id uuid, p_item_id uuid default null, p_dry boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := ws_me(); a ws_automations; v_item jsonb := '{}'::jsonb; tk ws_tasks; nr ws_pages;
begin
  select * into a from ws_automations where id = p_id;
  if not found or not ws_auto_can(a.scope, a.target_id, me) then raise exception 'Automation not found'; end if;
  if p_item_id is not null then
    if a.scope = 'tasks' then
      select * into tk from ws_tasks where id = p_item_id and not archived;
      if found then v_item := ws_task_json(tk); end if;
    elsif a.scope = 'database' then
      select * into nr from ws_pages where id = p_item_id and parent_id = a.target_id and not archived;
      if found then v_item := ws_db_row_json(nr); end if;
    end if;
  elsif a.scope = 'tasks' then
    select * into tk from ws_tasks where not archived order by updated_at desc limit 1;
    if found then v_item := ws_task_json(tk); end if;
  elsif a.scope = 'database' and a.target_id is not null then
    select * into nr from ws_pages where parent_id = a.target_id and not archived order by updated_at desc limit 1;
    if found then v_item := ws_db_row_json(nr); end if;
  end if;
  return ws_auto_exec(a, jsonb_build_object('item', v_item, 'actor', me, 'trigger_label', 'Manual test · ' || coalesce(v_item ->> 'title', a.name)), me, p_dry);
end $$;

-- ── Every minute ────────────────────────────────────────────────────────────────────────────
-- settings typed by people, read without ever stopping the clock
create or replace function public.ws_safe_int(p text, p_or int) returns int
language sql immutable as $$ select case when p ~ '^-?[0-9]{1,6}$' then p::int else p_or end $$;
create or replace function public.ws_safe_date(p text) returns date
language plpgsql stable set search_path = public as $$ begin return nullif(p, '')::date; exception when others then return null; end $$;
create or replace function public.ws_tick() returns void
language plpgsql security definer set search_path = public as $$
declare t timestamp := now() at time zone 'Africa/Lagos'; p ws_people; r ws_reach; d date; h uuid; x record; rr ws_task_rules; nt ws_tasks; rem record; au ws_automations; dow int := extract(isodow from (now() at time zone 'Africa/Lagos')::date)::int; hr int := extract(hour from (now() at time zone 'Africa/Lagos'))::int; dr ws_pages; sm ws_scheduled_messages; mr record;
begin
  -- automatically mark someone out after 1 hour away/inactive from the workspace tab
  for p in select * from ws_people where (
      (status = 'in' and coalesce(active_at, since) < now() - interval '1 hour')
      or (status in ('busy', 'brk') and (since at time zone 'Africa/Lagos')::date < t::date and coalesce(active_at, since) < now() - interval '1 hour')
    ) loop
    perform ws_set_status(p.email, 'off', false, true, now());
  end loop;
  -- back from "Back by 11:30"
  for p in select * from ws_people where back is not null and back_at < now() loop
    update ws_people set back = null, back_at = null where email = p.email; perform ws_tell_person(p.email);
  end loop;
  -- people who left a Holler without pressing Leave
  for h in select distinct group_id from ws_holler where beat_at < now() - interval '70 seconds' loop
    delete from ws_holler where group_id = h and beat_at < now() - interval '70 seconds'; perform ws_holler_tell(h);
  end loop;
  -- marked in, but a direct message or a tag has not been opened or answered for 15 minutes: ask them, one at a time
  if ws_workday(t::date) and t::time between time '09:00' and time '17:00' then
    for x in select distinct on (a.email) a.email, m.id, m.author from ws_alerts a
        join ws_messages m on m.id = a.message_id and not m.deleted join ws_groups g on g.id = m.group_id and g.closed_at is null
        join ws_people q on q.email = a.email and q.status = 'in' and q.back is null and q.since < now() - interval '15 minutes'
        join ws_members b on b.group_id = m.group_id and b.email = a.email
      where (g.kind = 'dm' or a.email = any (m.mentions)) and m.created_at between now() - interval '2 hours' and now() - interval '15 minutes'
        and b.last_read < m.created_at
        and not exists (select 1 from ws_done z where z.message_id = m.id and z.email = a.email)
        and not exists (select 1 from ws_reactions z where z.message_id = m.id and z.email = a.email)
        and not exists (select 1 from ws_reach z where z.email = a.email and (z.state = 'asked' and z.asked_at > now() - interval '1 hour' or z.message_id = m.id or (z.sender = m.author and z.asked_at > now() - interval '1 hour')))
      order by a.email, m.created_at loop
      insert into ws_reach (message_id, sender, email) values (x.id, x.author, x.email) returning * into r;
      perform ws_tell_reach(r);
      perform ws_job(jsonb_build_object('job', 'reach', 'group', (select group_id from ws_messages where id = x.id), 'to', jsonb_build_array(x.email), 'by', x.author));
    end loop;
  end if;
  -- reasons are cleared at the end of the day
  update ws_reach set why = null where why is not null and (asked_at at time zone 'Africa/Lagos')::date < t::date;
  -- recurring tasks that are due this hour (Lagos time)
  for rr in select * from ws_task_rules where active and hour_lagos = extract(hour from t)::int
      and (last_run_at is null or (last_run_at at time zone 'Africa/Lagos')::date < t::date)
      and (cadence = 'daily'
        or (cadence = 'weekdays' and ws_workday(t::date))
        or (cadence = 'weekly' and extract(isodow from t::date)::int = day_of_week)
        or (cadence = 'monthly' and extract(day from t::date)::int = day_of_month)) loop
    insert into ws_tasks (group_id, title, description, status, priority, due_date, responsible, informed, desk_tags, plain, created_by, updated_by)
    values (rr.group_id, rr.title, rr.description, 'not_started', rr.priority, t::date + rr.due_offset, rr.responsible, rr.informed, rr.desk_tags, ws_plain(rr.title || ' ' || rr.description), rr.created_by, rr.created_by)
    returning * into nt;
    update ws_task_rules set last_run_at = now() where id = rr.id;
    perform ws_tell(ws_task_watchers(nt), 'task', ws_task_json(nt));
    if cardinality(rr.responsible) > 0 then
      perform ws_job(jsonb_build_object('job', 'task', 'id', nt.id, 'title', nt.title, 'to', to_jsonb(rr.responsible), 'by', rr.created_by, 'kind', 'recurring'));
    end if;
  end loop;
  -- expressive scheduled & due-date-arrives automations (Lagos WAT time)
  for au in select * from ws_automations where enabled
      and coalesce(trigger_cfg ->> 'type', '') in ('schedule','due_arrives')
      and ws_safe_int(trigger_cfg ->> 'hour_lagos', 9) = hr
      and (last_run_at is null or (last_run_at at time zone 'Africa/Lagos')::date < t::date) loop
    begin
    if (au.trigger_cfg ->> 'type') = 'schedule' then
      if (au.trigger_cfg ->> 'cadence') = 'daily'
        or ((au.trigger_cfg ->> 'cadence') = 'weekdays' and dow between 1 and 5)
        or ((au.trigger_cfg ->> 'cadence') = 'mon_sat' and dow between 1 and 6)
        or ((au.trigger_cfg ->> 'cadence') = 'weekly' and exists (select 1 from jsonb_array_elements_text(coalesce(au.trigger_cfg -> 'days', '[]'::jsonb)) d_el where ws_safe_int(d_el, 0) = dow))
        or ((au.trigger_cfg ->> 'cadence') = 'monthly' and extract(day from t::date)::int = ws_safe_int(au.trigger_cfg ->> 'day_of_month', 1)) then
        perform ws_auto_exec(au, jsonb_build_object('item', jsonb_build_object('title', au.name), 'actor', au.created_by, 'trigger_label', 'Scheduled · ' || to_char(t, 'Dy HH24:MI')), au.created_by, false);
      end if;
    elsif (au.trigger_cfg ->> 'type') = 'due_arrives' then
      if au.scope = 'tasks' then
        for nt in select * from ws_tasks where not archived and status <> 'done' and due_date is not null
            and ((coalesce((au.trigger_cfg ->> 'overdue')::boolean, false) and due_date < t::date)
              or (not coalesce((au.trigger_cfg ->> 'overdue')::boolean, false) and due_date = t::date + ws_safe_int(au.trigger_cfg ->> 'offset_days', 0))) loop
          perform ws_auto_exec(au, jsonb_build_object('item', ws_task_json(nt), 'actor', au.created_by, 'trigger_label', 'Due date · ' || nt.title), au.created_by, false);
        end loop;
        update ws_automations set last_run_at = clock_timestamp() where id = au.id;
      elsif au.scope = 'database' and au.target_id is not null then
        for dr in select * from ws_pages where parent_id = au.target_id and not archived
            and nullif(db_props ->> coalesce(au.trigger_cfg ->> 'field', 'date'), '') is not null
            and ws_safe_date(db_props ->> coalesce(au.trigger_cfg ->> 'field', 'date')) = t::date + ws_safe_int(au.trigger_cfg ->> 'offset_days', 0) loop
          perform ws_auto_exec(au, jsonb_build_object('item', ws_db_row_json(dr), 'actor', au.created_by, 'trigger_label', 'Date arrived · ' || dr.title), au.created_by, false);
        end loop;
        update ws_automations set last_run_at = clock_timestamp() where id = au.id;
      end if;
    end if;
    exception when others then
      update ws_automations set last_run_at = clock_timestamp() where id = au.id;  -- tries again tomorrow
      insert into ws_automation_runs (automation_id, scope, target_id, automation_name, status, trigger_label, summary, details)
      values (au.id, au.scope, au.target_id, au.name, 'error', 'Scheduled', left(sqlerrm, 400), jsonb_build_array(sqlerrm));
    end;
  end loop;
  -- fire scheduled due-date, @comment & chat message reminders (Workspace realtime + Push + Email)
  for rem in select rm.*,
        tk.title as task_title,
        msg.parent_id as msg_parent,
        msg.body as msg_body,
        mg.name as grp_name,
        mg.kind as grp_kind
      from ws_reminders rm
      left join ws_tasks tk on tk.id = rm.task_id
      left join ws_messages msg on msg.id = rm.message_id
      left join ws_groups mg on mg.id = rm.group_id
      where rm.sent_at is null and rm.remind_at <= now()
        and (
          (rm.task_id is not null and tk.id is not null and not tk.archived and tk.status <> 'done')
          or (rm.message_id is not null and msg.id is not null and not msg.deleted and mg.id is not null)
          or rm.kind = 'note'
        ) loop
    update ws_reminders set sent_at = now() where id = rem.id;
    if rem.kind = 'message' then
      perform ws_tell(array[rem.recipient], 'reminder_ping', jsonb_build_object(
        'id', rem.id, 'g', rem.group_id, 'm', rem.message_id, 'p', rem.msg_parent,
        'group', case when rem.grp_kind = 'dm' then 'Direct message' else rem.grp_name end,
        'title', coalesce(nullif(rem.note, ''), left(ws_words(rem.msg_body), 160), 'Chat message'),
        'kind', 'message', 'label', rem.label, 'note', rem.note, 'by', rem.created_by, 'at', rem.remind_at));
    elsif rem.kind = 'note' then
      perform ws_tell(array[rem.recipient], 'reminder_ping', jsonb_build_object(
        'id', rem.id, 'kind', 'note', 'target_type', rem.target_type, 'target_id', rem.target_id,
        'title', coalesce(nullif(rem.note, ''), nullif(rem.label, ''), 'Workspace reminder'),
        'label', rem.label, 'note', rem.note, 'by', rem.created_by, 'at', rem.remind_at));
    else
      perform ws_tell(array[rem.recipient], 'reminder_ping', jsonb_build_object(
        'id', rem.id, 'task', rem.task_id, 'title', rem.task_title, 'kind', rem.kind,
        'label', rem.label, 'note', rem.note, 'by', rem.created_by, 'at', rem.remind_at));
    end if;
  end loop;
  if exists (select 1 from ws_reminder_mail_waiting) then perform ws_job('{"job":"reminder_mail"}'); end if;
  -- deliver due scheduled chat messages
  for sm in select * from ws_scheduled_messages where sent_at is null and not cancelled and send_at <= now() order by send_at asc limit 30 loop
    begin
      perform ws_deliver_scheduled_message(sm);
    exception when others then
      update ws_scheduled_messages set cancelled = true where id = sm.id;
      raise warning 'Scheduled message % could not be sent: %', sm.id, sqlerrm;
    end;
  end loop;
  if exists (select 1 from ws_mention_mail_waiting) then perform ws_job('{"job":"mention_mail"}'); end if;
  for mr in select id from ws_holler_rings where missed_posted_at is null and created_at < now() - interval '50 seconds' loop
    perform ws_holler_record_missed(mr.id, 'missed');
  end loop;
  delete from ws_holler_rings where emailed_at is null and created_at < now() - interval '30 minutes';
  if exists (select 1 from ws_holler_mail_waiting) then perform ws_job('{"job":"holler_mail"}'); end if;
  if exists (select 1 from ws_mail_waiting) then perform ws_job('{"job":"mail"}'); end if;
  if exists (select 1 from ws_group_digest_waiting) then perform ws_job('{"job":"group_digest"}'); end if;
  if not exists (select 1 from ws_secrets where key = 'vapid_public') then perform ws_job('{"job":"setup"}'); end if;
end $$;

-- ── Who may run what ────────────────────────────────────────────────────────────────────────
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ws\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to service_role', f.s);
    if f.proname in ('ws_boot', 'ws_photos', 'ws_beat', 'ws_messages_in', 'ws_send', 'ws_edit', 'ws_unsend', 'ws_react', 'ws_read', 'ws_got', 'ws_group_save', 'ws_role', 'ws_close', 'ws_dm',
                     'ws_message_remind', 'ws_message_reminders_list', 'ws_remind_create', 'ws_mention_ping', 'ws_mention_seen',
                     'ws_message_pin', 'ws_group_pins', 'ws_poll_vote', 'ws_poll_close', 'ws_message_forward', 'ws_message_save', 'ws_saved_messages_list',
                     'ws_schedule_send', 'ws_scheduled_messages_list', 'ws_scheduled_message_cancel', 'ws_scheduled_message_send_now',
                     'ws_bookmarks_list', 'ws_bookmark_save', 'ws_bookmark_delete', 'ws_group_search', 'ws_typing',
                     'ws_profile', 'ws_status', 'ws_go_on_leave', 'ws_history', 'ws_history_allow', 'ws_activity', 'ws_mark_done', 'ws_search', 'ws_files', 'ws_answer',
                     'ws_holler_join', 'ws_holler_beat', 'ws_holler_leave', 'ws_holler_decline', 'ws_holler_call', 'ws_holler_ring_all', 'ws_holler_invite_member', 'ws_holler_save_notes', 'ws_holler_guest_link', 'ws_push_save', 'ws_push_drop',
                     'ws_hollers_scheduled_list', 'ws_holler_schedule_save', 'ws_holler_schedule_cancel', 'ws_holler_schedule_join', 'ws_holler_schedule_cal_link',
                     'ws_integrations_list', 'ws_integration_save', 'ws_integration_disconnect',
                     'ws_tasks_list', 'ws_task_detail', 'ws_task_save', 'ws_task_delete', 'ws_task_comment', 'ws_task_comment_delete', 'ws_task_cal_link',
                     'ws_reminder_delete', 'ws_task_rules_list', 'ws_task_rule_save', 'ws_task_rule_delete',
                     'ws_automations_list', 'ws_automation_save', 'ws_automation_delete', 'ws_automation_runs_list', 'ws_automation_test',
                     'ws_project_meta', 'ws_project_page_save', 'ws_deliverables_list', 'ws_deliverable_save', 'ws_deliverable_delete',
                     'ws_pages_list', 'ws_page_get', 'ws_page_save', 'ws_page_delete', 'ws_page_comment', 'ws_page_comment_delete',
                     'ws_inline_comments_list', 'ws_inline_comments_group', 'ws_inline_comment_add', 'ws_inline_comment_resolve', 'ws_inline_comment_delete',
                     'ws_db_get', 'ws_db_row_save',
                     'ws_hq_get', 'ws_hq_announce', 'ws_hq_announce_delete', 'ws_hq_profile_save',
                     'ws_access_my_status', 'ws_access_request', 'ws_access_resolve', 'ws_space_access_set', 'ws_space_access_bulk',
                     'ws_space_create', 'ws_space_delete',
                     'ws_goals_list', 'ws_goal_get', 'ws_goal_save', 'ws_goal_checkin', 'ws_goal_checkin_delete', 'ws_goal_delete',
                     'ws_page_in_text', 'ws_file_forwarded_in', 'ws_in', 'ws_in_text', 'ws_ok') then
      execute format('grant execute on function %s to authenticated', f.s);
    end if;
  end loop;
end $$;

-- ── Files: a private bucket, filed under the group's id ─────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit) values ('workspace', 'workspace', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
create or replace function public.ws_file_forwarded_in(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ws_forwarded_files ff where ff.file_path = p_path and public.ws_in(ff.target_group))
$$;
revoke all on function public.ws_file_forwarded_in(text) from public, anon;
grant execute on function public.ws_file_forwarded_in(text) to authenticated, service_role;
drop policy if exists "workspace files: read" on storage.objects;
drop policy if exists "workspace files: upload" on storage.objects;
create policy "workspace files: read" on storage.objects for select to authenticated
  using (bucket_id = 'workspace' and (
    public.ws_in_text(split_part(name, '/', 1))
    or public.ws_file_forwarded_in(name)
  ));
create policy "workspace files: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'workspace' and public.ws_in_text(split_part(name, '/', 1)));
drop policy if exists "workspace files: delete own" on storage.objects;
create policy "workspace files: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'workspace' and owner_id = (select auth.uid())::text and public.ws_in_text(split_part(name, '/', 1)));

-- ── Live updates: your own channel, and the Holler channels of groups you are in ────────────
drop policy if exists "workspace: listen" on realtime.messages;
drop policy if exists "workspace: holler" on realtime.messages;
create policy "workspace: listen" on realtime.messages for select to authenticated using (
  ((select realtime.topic()) = 'ws:' || (select public.current_email()) and (select public.ws_ok()))
  or ((select realtime.topic()) like 'holler:%' and public.ws_in_text(substr((select realtime.topic()), 8)))
  or ((select realtime.topic()) like 'page:%' and public.ws_page_in_text(substr((select realtime.topic()), 6))));
create policy "workspace: holler" on realtime.messages for insert to authenticated with check (
  ((select realtime.topic()) like 'holler:%' and public.ws_in_text(substr((select realtime.topic()), 8)))
  or ((select realtime.topic()) like 'page:%' and public.ws_page_in_text(substr((select realtime.topic()), 6))));

-- ── The clock ───────────────────────────────────────────────────────────────────────────────
create extension if not exists pg_net;
create extension if not exists pg_cron;
-- everyone as they are ticked under Team access now
select public.ws_sync_person(email) from public.team_access;

select cron.schedule('workspace', '* * * * *', 'select public.ws_tick()');

select count(*) as people, (select count(*) from public.ws_groups where auto is not null) as ready_groups from public.ws_people;
