-- Security fixes, December 2026. Run once in Supabase: SQL Editor, New query, paste, Run.
-- Safe to run again. NOTHING IS DELETED: no message, task, page, payment or person is removed or changed.
-- It adds two empty columns and replaces rules (functions and one upload rule) with stricter ones.
-- It is all or nothing: if any line fails, the database stays exactly as it was.
-- The workspace functions here are copies of the ones in workspace.sql; scripts/security-test.mjs checks both.
begin;
set local lock_timeout = '10s';

do $$ begin
  if to_regclass('public.ws_automations') is null or to_regclass('public.ws_scheduled_messages') is null
     or to_regclass('public.ws_scheduled_hollers') is null or to_regclass('public.ws_forwarded_files') is null then
    raise exception 'The newest workspace.sql has not been run here yet. Run that file instead: it already has these fixes. Nothing was changed.';
  end if;
end $$;

-- ── 1. Team workspace ───────────────────────────────────────────────────────────────────────
alter table public.ws_automations add column if not exists run_as text;   -- whose permissions a rule works with
alter table public.ws_pages add column if not exists chat_id uuid;        -- the chat that call notes came from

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

create or replace function public.ws_safe_int(p text, p_or int) returns int
language sql immutable as $$ select case when p ~ '^-?[0-9]{1,6}$' then p::int else p_or end $$;

create or replace function public.ws_safe_date(p text) returns date
language plpgsql stable set search_path = public as $$ begin return nullif(p, '')::date; exception when others then return null; end $$;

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

create or replace function public.ws_tick() returns void
language plpgsql security definer set search_path = public as $$
declare t timestamp := now() at time zone 'Africa/Lagos'; p ws_people; r ws_reach; d date; h uuid; x record; rr ws_task_rules; nt ws_tasks; rem record; au ws_automations; dow int := extract(isodow from (now() at time zone 'Africa/Lagos')::date)::int; hr int := extract(hour from (now() at time zone 'Africa/Lagos'))::int; dr ws_pages; sm ws_scheduled_messages;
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
  delete from ws_holler_rings where emailed_at is null and created_at < now() - interval '30 minutes';
  if exists (select 1 from ws_holler_mail_waiting) then perform ws_job('{"job":"holler_mail"}'); end if;
  if exists (select 1 from ws_mail_waiting) then perform ws_job('{"job":"mail"}'); end if;
  if exists (select 1 from ws_group_digest_waiting) then perform ws_job('{"job":"group_digest"}'); end if;
  if not exists (select 1 from ws_secrets where key = 'vapid_public') then perform ws_job('{"job":"setup"}'); end if;
end $$;

-- the three new helpers are for the database itself, not for browsers
revoke all on function public.ws_files_ok(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ws_files_ok(uuid, jsonb) to service_role;
revoke all on function public.ws_safe_int(text, int) from public, anon, authenticated;
grant execute on function public.ws_safe_int(text, int) to service_role;
revoke all on function public.ws_safe_date(text) from public, anon, authenticated;
grant execute on function public.ws_safe_date(text) to service_role;

-- ── 2. Payment requests: approval and payment stamps can't be rewritten ─────────────────────
create or replace function public.money_requests_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me  text := coalesce(public.current_email(), 'system');
  can_approve boolean := public.finance_can('approve');
  can_pay     boolean := public.finance_can('pay');
  by_manager  boolean := old.status = 'manager';
  back_to     text := case when old.line_manager is not null and old.manager_at is null then 'manager' else 'pending' end;
begin
  if auth.role() = 'authenticated' then
    if new.requested_by is distinct from old.requested_by or new.type is distinct from old.type or new.ref is distinct from old.ref then
      raise exception 'The requester and type of a request cannot be changed';
    end if;
    new.line_manager := old.line_manager;
    new.id := old.id; new.created_at := old.created_at;
    if not (old.status = 'rejected' and new.status is distinct from old.status) then
      new.reopened_from := old.reopened_from; new.reopened_at := old.reopened_at;
    end if;

    if new.status is distinct from old.status then
      if old.status = 'rejected' then
        -- the requester answers the rejection with a note, then asks whoever rejected it to look again
        if old.requested_by <> me then raise exception 'Only the person who asked can ask for another review'; end if;
        if new.status <> back_to then raise exception 'It goes back to whoever rejected it'; end if;
        if not exists (select 1 from public.request_notes n where n.request_id = old.id and n.kind = 'note'
                       and n.author = me and n.created_at > old.reviewed_at) then
          raise exception 'Add a note answering the reason it was rejected first';
        end if;
        new.reopened_from := old.reviewed_by; new.reopened_at := now();
        new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
      elsif new.status = 'cancelled' then
        if old.requested_by <> me or old.status not in ('manager', 'pending') then
          raise exception 'Only the person who asked can cancel, and only before it is approved';
        end if;
      elsif by_manager then
        -- the line manager's step
        if me is distinct from old.line_manager then
          raise exception 'Only % (the line manager) can approve this one', old.line_manager;
        end if;
        if new.status = 'pending' then
          new.manager_at := now();
          new.manager_note := nullif(trim(new.manager_note), '');
        elsif new.status = 'rejected' then
          if coalesce(trim(new.review_note), '') = '' then raise exception 'Give a reason when rejecting a request'; end if;
          new.reviewed_by := me; new.reviewed_at := now();
        else
          raise exception 'The line manager has to approve it before finance can';
        end if;
      elsif new.status in ('approved', 'rejected') then
        if not can_approve then raise exception 'Only an approver can approve or reject requests'; end if;
        if old.requested_by = me then raise exception 'Someone else has to approve your own request'; end if;
        if old.status <> 'pending' then raise exception 'Only requests waiting for approval can be approved or rejected'; end if;
        if new.status = 'rejected' and coalesce(trim(new.review_note), '') = '' then
          raise exception 'Give a reason when rejecting a request';
        end if;
        new.reviewed_by := me; new.reviewed_at := now();
      elsif new.status = 'paid' then
        if not can_pay then raise exception 'Only finance can mark a request as paid'; end if;
        if old.status <> 'approved' then raise exception 'It has to be approved before finance can pay it'; end if;
        if not exists (select 1 from public.request_files f where f.request_id = old.id and f.kind = 'proof') then
          raise exception 'Attach the payment receipt before marking it paid';
        end if;
        new.paid_by := me; new.paid_at := now();
      elsif new.status = 'declined' then
        if not can_pay then raise exception 'Only finance can decline to pay a request'; end if;
        if old.status <> 'approved' then raise exception 'Only an approved request that has not been paid can be declined'; end if;
        new.decline_note := nullif(trim(new.decline_note), '');
        if new.decline_note is null then raise exception 'Give a reason for not paying it'; end if;
        new.declined_by := me; new.declined_at := now();
        -- the approval stays on record as it was
        new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at; new.review_note := old.review_note;
        new.paid_by := old.paid_by; new.paid_at := old.paid_at; new.payment_ref := old.payment_ref;
      else
        raise exception 'A request cannot go back a step';
      end if;
    end if;

    -- stamps only change with the status that sets them
    if not (by_manager and new.status = 'pending') then
      new.manager_at := old.manager_at; new.manager_note := old.manager_note;
    end if;
    if new.status <> 'declined' or old.status = 'declined' then
      new.declined_by := old.declined_by; new.declined_at := old.declined_at; new.decline_note := old.decline_note;
    end if;
    -- who approved or rejected it, and why: only while approving, rejecting or asking for another review
    if new.status is not distinct from old.status or not (new.status in ('approved', 'rejected') or old.status = 'rejected') then
      new.review_note := old.review_note;
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
    end if;
    -- who paid it, when, and the bank reference: only while marking it paid
    if new.status <> 'paid' or old.status = 'paid' then
      new.paid_by := old.paid_by; new.paid_at := old.paid_at; new.payment_ref := old.payment_ref;
    end if;

    -- the requester can change the details before anyone has approved it
    if (new.payee_type, new.payee_name, new.amount, new.currency, new.purpose, new.project, new.needed_by,
        new.bank_name, new.account_name, new.account_number, new.accounts)
       is distinct from
       (old.payee_type, old.payee_name, old.amount, old.currency, old.purpose, old.project, old.needed_by,
        old.bank_name, old.account_name, old.account_number, old.accounts)
       and (old.requested_by <> me or not (old.status = 'manager' or (old.status = 'pending' and old.manager_at is null))) then
      raise exception 'Only the requester can change the details, before anyone has approved it';
    end if;
  end if;

  new.updated_at := now();
  if new.status is distinct from old.status then
    insert into public.request_notes (request_id, author, kind, body)
    values (new.id, me, 'event',
      case
        when old.status = 'rejected' then 'Asked ' || coalesce(old.reviewed_by, 'them') || ' to review it again'
        when by_manager and new.status = 'pending'  then 'Line manager approved' || coalesce(': ' || new.manager_note, '') || '. Sent to finance.'
        when by_manager and new.status = 'rejected' then 'Line manager rejected: ' || trim(new.review_note)
        when new.status = 'approved'  then 'Approved' || coalesce(': ' || nullif(trim(new.review_note), ''), '')
        when new.status = 'rejected'  then 'Rejected: ' || trim(new.review_note)
        when new.status = 'paid'      then 'Marked as paid' || coalesce(' (ref ' || nullif(trim(new.payment_ref), '') || ')', '')
        when new.status = 'declined'  then 'Finance declined to pay it: ' || new.decline_note
        when new.status = 'cancelled' then 'Cancelled by the requester'
        else 'Status: ' || new.status end);
  end if;
  return new;
end $$;

-- a file on a request has to be in that request's own folder
drop policy if exists "add request files" on public.request_files;
create policy "add request files" on public.request_files for insert to authenticated
  with check (path like request_id::text || '/_%' and path !~ '(^|/)\.{0,2}(/|$)' and exists (select 1 from public.money_requests r where r.id = request_id
    and case kind
      when 'proof' then public.finance_can('pay') and r.status = 'approved'   -- only finance uploads the receipt
      else (r.requested_by = public.current_email() and r.status in ('manager', 'pending')) or public.is_finance() end));

-- ── 3. Articles and news: the reviewer's name and note can't be faked ───────────────────────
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

  -- who sent it, who checked it and what they said are only written by the steps below
  new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
  new.submitted_by := old.submitted_by; new.submitted_at := old.submitted_at;
  if new.review_note is not null and (new.status <> 'changes' or old.status = 'changes') then new.review_note := old.review_note; end if;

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

commit;

-- should show: messages, tasks, pages and payment requests, the same numbers as before
select (select count(*) from public.ws_messages) as messages, (select count(*) from public.ws_tasks) as tasks,
       (select count(*) from public.ws_pages) as pages, (select count(*) from public.money_requests) as payment_requests;
