-- Vernacular finance workspace: money requests (pay a vendor or influencer, or refund a team member),
-- evidence files, finance approval, and invoices. Run once in the Supabase SQL editor after schema.sql.
-- Safe to re-run.
--
-- Who can do what is set per person in finance_access (managed by approvers on the dashboard):
--   can_request  sees the Finance section, asks for money, sees only their own requests
--   can_approve  sees every request, approves or rejects, manages who has access
--   can_pay      sees every request, pays approved ones: only they can upload the receipt and mark paid
--   can_invoice  makes and sees invoices
--   not listed   sees no Finance section at all
-- Nobody approves their own request, and requests are cancelled rather than deleted.

-- ── Finance access ──────────────────────────────────────────────────────────────────────────
create table if not exists public.finance_access (
  email        text primary key check (email = lower(email) and email like '%@vernacularltd.com'),
  can_request  boolean not null default true,
  can_approve  boolean not null default false,
  can_invoice  boolean not null default false,
  can_pay      boolean not null default false,
  added_by     text,
  added_at     timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.finance_access add column if not exists can_pay boolean not null default false;
insert into public.finance_access (email, can_request, can_approve, can_invoice, can_pay, added_by)
values ('chris@vernacularltd.com', true, true, true, true, 'setup') on conflict do nothing;
-- when the Pay right is first added, chris pays until someone else is given it
update public.finance_access set can_pay = true
  where email = 'chris@vernacularltd.com' and not exists (select 1 from public.finance_access where can_pay);

create or replace function public.finance_can(what text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team() and exists (
    select 1 from public.finance_access a where a.email = public.current_email()
      and case what when 'request' then a.can_request or a.can_approve or a.can_pay
                    when 'approve' then a.can_approve
                    when 'pay'     then a.can_pay
                    when 'invoice' then a.can_invoice else false end)
$$;
-- approvers and payers both see every request
create or replace function public.is_finance() returns boolean
language sql stable as $$ select public.finance_can('approve') or public.finance_can('pay') $$;
revoke all on function public.finance_can(text) from public, anon;
revoke all on function public.is_finance() from public, anon;
grant execute on function public.finance_can(text), public.is_finance() to authenticated, service_role;

-- there must always be someone who can approve and someone who can pay
create or replace function public.finance_access_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.email := lower(trim(new.email));
    new.added_by := coalesce(public.current_email(), new.added_by);
    return new;
  end if;
  if old.can_approve and (tg_op = 'DELETE' or not new.can_approve)
     and not exists (select 1 from public.finance_access a where a.can_approve and a.email <> old.email) then
    raise exception 'Give someone else approval rights first. There must always be one approver.';
  end if;
  if old.can_pay and (tg_op = 'DELETE' or not new.can_pay)
     and not exists (select 1 from public.finance_access a where a.can_pay and a.email <> old.email) then
    raise exception 'Give someone else the Pay right first. There must always be one person who pays.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.email := old.email; new.added_by := old.added_by; new.added_at := old.added_at; new.updated_at := now();
  return new;
end $$;
drop trigger if exists finance_access_guard on public.finance_access;
create trigger finance_access_guard before insert or update or delete on public.finance_access
  for each row execute function public.finance_access_guard();

-- ── Money requests ──────────────────────────────────────────────────────────────────────────
create table if not exists public.money_requests (
  id             uuid primary key default gen_random_uuid(),
  ref            bigint generated always as identity,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  type           text not null check (type in ('payment', 'refund')),
  status         text not null default 'pending'
                 check (status in ('pending', 'approved', 'rejected', 'paid', 'cancelled')),
  requested_by   text not null,
  payee_type     text not null check (payee_type in ('vendor', 'influencer', 'staff', 'other')),
  payee_name     text not null check (length(payee_name) between 1 and 200),
  amount         numeric(14,2) not null check (amount > 0),
  currency       text not null default 'NGN' check (currency in ('NGN', 'USD', 'GBP', 'EUR')),
  purpose        text not null check (length(purpose) between 1 and 2000),
  project        text,
  needed_by      date,
  bank_name      text,
  account_name   text,
  account_number text,
  reviewed_by    text,
  reviewed_at    timestamptz,
  review_note    text,
  paid_by        text,
  paid_at        timestamptz,
  payment_ref    text
);
create index if not exists money_requests_status_idx on public.money_requests (status, created_at desc);
create index if not exists money_requests_requester_idx on public.money_requests (requested_by, created_at desc);

-- Notes and activity on a request
create table if not exists public.request_notes (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.money_requests (id) on delete cascade,
  created_at  timestamptz not null default now(),
  author      text not null,
  kind        text not null default 'note' check (kind in ('note', 'event')),
  body        text not null check (length(body) between 1 and 5000)
);
create index if not exists request_notes_request_idx on public.request_notes (request_id, created_at);

-- Evidence (receipts, invoices, photos) and proof of payment
create table if not exists public.request_files (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references public.money_requests (id) on delete cascade,
  created_at   timestamptz not null default now(),
  kind         text not null default 'evidence' check (kind in ('evidence', 'proof')),
  path         text not null unique,
  name         text not null,
  size         integer,
  mime         text,
  uploaded_by  text not null
);
create index if not exists request_files_request_idx on public.request_files (request_id, created_at);

-- New requests: always pending, always signed by the person asking
create or replace function public.money_requests_new() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    new.requested_by := public.current_email();
  end if;
  new.status := 'pending';
  new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
  new.paid_by := null; new.paid_at := null; new.payment_ref := null;
  if new.type = 'refund' then new.payee_type := 'staff'; end if;
  return new;
end $$;
drop trigger if exists money_requests_new on public.money_requests;
create trigger money_requests_new before insert on public.money_requests
  for each row execute function public.money_requests_new();

-- Changes: enforce who may approve, pay or cancel, and log every status change
create or replace function public.money_requests_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me  text := coalesce(public.current_email(), 'system');
  can_approve boolean := public.finance_can('approve');
  can_pay     boolean := public.finance_can('pay');
begin
  if auth.role() = 'authenticated' then
    if new.requested_by is distinct from old.requested_by or new.type is distinct from old.type or new.ref is distinct from old.ref then
      raise exception 'The requester and type of a request cannot be changed';
    end if;

    if new.status is distinct from old.status then
      if new.status = 'cancelled' then
        if old.requested_by <> me or old.status <> 'pending' then
          raise exception 'Only the person who asked can cancel, and only while it is waiting for approval';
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
      else
        raise exception 'A request cannot go back to waiting for approval';
      end if;
    else
      -- review and payment stamps only change with the status
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
      new.paid_by := old.paid_by; new.paid_at := old.paid_at;
    end if;

    -- the details of a request can only be changed by the requester, while it is pending
    if (new.payee_type, new.payee_name, new.amount, new.currency, new.purpose, new.project, new.needed_by,
        new.bank_name, new.account_name, new.account_number)
       is distinct from
       (old.payee_type, old.payee_name, old.amount, old.currency, old.purpose, old.project, old.needed_by,
        old.bank_name, old.account_name, old.account_number)
       and (old.requested_by <> me or old.status <> 'pending') then
      raise exception 'Only the requester can change the details, while it is waiting for approval';
    end if;
  end if;

  new.updated_at := now();
  if new.status is distinct from old.status then
    insert into public.request_notes (request_id, author, kind, body)
    values (new.id, me, 'event',
      case new.status
        when 'approved'  then 'Approved' || coalesce(': ' || nullif(trim(new.review_note), ''), '')
        when 'rejected'  then 'Rejected: ' || trim(new.review_note)
        when 'paid'      then 'Marked as paid' || coalesce(' (ref ' || nullif(trim(new.payment_ref), '') || ')', '')
        when 'cancelled' then 'Cancelled by the requester'
        else 'Status: ' || new.status end);
  end if;
  return new;
end $$;
drop trigger if exists money_requests_change on public.money_requests;
create trigger money_requests_change before update on public.money_requests
  for each row execute function public.money_requests_change();

-- Notes typed in the dashboard are signed by whoever is signed in
create or replace function public.request_notes_sign() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' and pg_trigger_depth() = 1 then
    new.author := public.current_email();
    new.kind := 'note';
  end if;
  return new;
end $$;
drop trigger if exists request_notes_sign on public.request_notes;
create trigger request_notes_sign before insert on public.request_notes
  for each row execute function public.request_notes_sign();

create or replace function public.request_files_sign() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then new.uploaded_by := public.current_email(); end if;
  return new;
end $$;
drop trigger if exists request_files_sign on public.request_files;
create trigger request_files_sign before insert on public.request_files
  for each row execute function public.request_files_sign();

-- ── Invoices ────────────────────────────────────────────────────────────────────────────────
create table if not exists public.invoices (
  id           uuid primary key default gen_random_uuid(),
  number       text not null unique,
  status       text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'void')),
  client_name  text,
  project      text,
  issued_on    date,
  due_on       date,
  currency     text not null default 'NGN' check (currency in ('NGN', 'USD', 'GBP', 'EUR')),
  total        numeric(16,2) not null default 0,
  data         jsonb not null default '{}'::jsonb,   -- everything on the sheet: lines, rates, addresses
  created_by   text,
  updated_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists invoices_created_idx on public.invoices (created_at desc);

-- VN-2026-001, VN-2026-002 … numbered per year
create or replace function public.invoices_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare yr text := to_char(now(), 'YYYY');
begin
  if tg_op = 'INSERT' then
    if coalesce(trim(new.number), '') = '' then
      select 'VN-' || yr || '-' || lpad((coalesce(max(substring(number from '^VN-\d{4}-(\d+)$')::int), 0) + 1)::text, 3, '0')
        into new.number from public.invoices where number like 'VN-' || yr || '-%';
    end if;
    new.created_by := coalesce(public.current_email(), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_by := coalesce(public.current_email(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists invoices_stamp on public.invoices;
create trigger invoices_stamp before insert or update on public.invoices
  for each row execute function public.invoices_stamp();

-- ── Row level security ──────────────────────────────────────────────────────────────────────
alter table public.finance_access enable row level security;
alter table public.money_requests enable row level security;
alter table public.request_notes  enable row level security;
alter table public.request_files  enable row level security;
alter table public.invoices       enable row level security;

-- you can see your own access; approvers see and manage everyone's
drop policy if exists "see own access or all if approver" on public.finance_access;
drop policy if exists "approvers manage access" on public.finance_access;
create policy "see own access or all if approver" on public.finance_access for select to authenticated
  using (public.is_team() and (email = public.current_email() or public.is_finance()));
create policy "approvers manage access" on public.finance_access for all to authenticated
  using (public.finance_can('approve')) with check (public.finance_can('approve'));

drop policy if exists "see own or all if finance" on public.money_requests;
drop policy if exists "team asks for money" on public.money_requests;
drop policy if exists "requester or finance updates" on public.money_requests;
create policy "see own or all if finance" on public.money_requests for select to authenticated
  using ((requested_by = public.current_email() and public.finance_can('request')) or public.is_finance());
create policy "team asks for money" on public.money_requests for insert to authenticated
  with check (public.finance_can('request') and requested_by = public.current_email());
create policy "requester or finance updates" on public.money_requests for update to authenticated
  using ((requested_by = public.current_email() and public.finance_can('request')) or public.is_finance())
  with check ((requested_by = public.current_email() and public.finance_can('request')) or public.is_finance());

-- notes and files follow the request: if you can see the request, you can see them
drop policy if exists "read request notes" on public.request_notes;
drop policy if exists "add request notes" on public.request_notes;
drop policy if exists "delete own request notes" on public.request_notes;
create policy "read request notes" on public.request_notes for select to authenticated
  using (exists (select 1 from public.money_requests r where r.id = request_id));
create policy "add request notes" on public.request_notes for insert to authenticated
  with check (public.is_team() and exists (select 1 from public.money_requests r where r.id = request_id));
create policy "delete own request notes" on public.request_notes for delete to authenticated
  using (kind = 'note' and author = public.current_email());

drop policy if exists "read request files" on public.request_files;
drop policy if exists "add request files" on public.request_files;
create policy "read request files" on public.request_files for select to authenticated
  using (exists (select 1 from public.money_requests r where r.id = request_id));
create policy "add request files" on public.request_files for insert to authenticated
  with check (exists (select 1 from public.money_requests r where r.id = request_id
    and case kind
      when 'proof' then public.finance_can('pay') and r.status = 'approved'   -- only finance uploads the receipt
      else (r.requested_by = public.current_email() and r.status = 'pending') or public.is_finance() end));

drop policy if exists "team reads invoices" on public.invoices;
drop policy if exists "team creates invoices" on public.invoices;
drop policy if exists "team edits invoices" on public.invoices;
drop policy if exists "team deletes draft invoices" on public.invoices;
create policy "team reads invoices"   on public.invoices for select to authenticated using (public.finance_can('invoice'));
create policy "team creates invoices" on public.invoices for insert to authenticated with check (public.finance_can('invoice'));
create policy "team edits invoices"   on public.invoices for update to authenticated using (public.finance_can('invoice')) with check (public.finance_can('invoice'));
create policy "team deletes draft invoices" on public.invoices for delete to authenticated using (public.finance_can('invoice') and status = 'draft');

revoke all on public.finance_access, public.money_requests, public.request_notes, public.request_files, public.invoices from anon;
grant select, insert, update, delete on public.finance_access to authenticated;
grant select, insert, update on public.money_requests to authenticated;
grant select, insert, delete on public.request_notes to authenticated;
grant select, insert on public.request_files to authenticated;
grant select, insert, update, delete on public.invoices to authenticated;
grant select, insert, update, delete on public.finance_access, public.money_requests, public.request_notes,
  public.request_files, public.invoices to service_role;

-- ── File storage: a private bucket, files filed under the request's id ──────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finance', 'finance', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "finance files: read" on storage.objects;
drop policy if exists "finance files: upload" on storage.objects;
create policy "finance files: read" on storage.objects for select to authenticated
  using (bucket_id = 'finance' and exists (
    select 1 from public.money_requests r where r.id::text = split_part(name, '/', 1)));
create policy "finance files: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'finance' and exists (
    select 1 from public.money_requests r where r.id::text = split_part(name, '/', 1)
      and ((r.requested_by = public.current_email() and r.status = 'pending') or public.is_finance())));

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Activity log: who asked for, approved, rejected, paid, sent, downloaded or changed what.
-- Written only by the database itself (triggers below), readable only by approvers, and locked:
-- nobody can edit or delete an entry.
-- ════════════════════════════════════════════════════════════════════════════════════════════
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       text not null,                 -- an email, or "website" for forms sent by visitors
  area        text not null check (area in ('request', 'invoice', 'access', 'enquiry')),
  action      text not null,
  subject_id  uuid,
  subject     text,                          -- e.g. "R-0014 · Tunde Adeyemi" or "VN-2026-003 · Acme Foods"
  summary     text not null,
  detail      jsonb
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_subject_idx on public.audit_log (subject_id);

create or replace function public.audit_log_locked() returns trigger
language plpgsql as $$
begin
  raise exception 'The activity log cannot be changed or deleted';
end $$;
drop trigger if exists audit_log_locked on public.audit_log;
create trigger audit_log_locked before update or delete on public.audit_log
  for each row execute function public.audit_log_locked();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.audit_log_locked();

create or replace function public.fmt_money(n numeric, cur text) returns text
language sql immutable as $$
  select case cur when 'NGN' then '₦' when 'USD' then '$' when 'GBP' then '£' when 'EUR' then '€' else '' end
         || to_char(coalesce(n, 0), 'FM999,999,999,990.00')
$$;

create or replace function public.audit(p_area text, p_action text, p_id uuid, p_subject text, p_summary text, p_detail jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor, area, action, subject_id, subject, summary, detail)
  values (coalesce(public.current_email(), case when auth.role() = 'authenticated' then 'unknown' else 'website' end),
          p_area, p_action, p_id, p_subject, p_summary, p_detail)
$$;
revoke all on function public.audit(text, text, uuid, text, text, jsonb) from public, anon, authenticated;

-- money requests
create or replace function public.audit_requests() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  lbl  text := 'R-' || lpad(new.ref::text, 4, '0') || ' · ' || new.payee_name;
  amt  text := public.fmt_money(new.amount, new.currency);
  what text := case when new.type = 'refund' then 'refund' else new.payee_type || ' payment' end;
  bank_before jsonb; bank_after jsonb;
begin
  if tg_op = 'INSERT' then
    perform public.audit('request', 'requested', new.id, lbl, 'Asked for ' || amt || ' (' || what || '): ' || left(new.purpose, 160),
      jsonb_build_object('amount', new.amount, 'currency', new.currency, 'bank', new.bank_name, 'account_name', new.account_name, 'account_number', new.account_number));
  elsif new.status is distinct from old.status then
    perform public.audit('request', new.status, new.id, lbl, case new.status
      when 'approved'  then 'Approved ' || amt || coalesce(', note: ' || nullif(trim(new.review_note), ''), '')
      when 'rejected'  then 'Rejected ' || amt || ': ' || coalesce(new.review_note, '')
      when 'paid'      then 'Marked ' || amt || ' as paid' || coalesce(' (ref ' || nullif(trim(new.payment_ref), '') || ')', '')
      when 'cancelled' then 'Cancelled the request for ' || amt
      else 'Status changed to ' || new.status end);
  elsif (new.amount, new.currency, new.payee_type, new.payee_name, new.purpose, new.project, new.needed_by, new.bank_name, new.account_name, new.account_number)
        is distinct from
        (old.amount, old.currency, old.payee_type, old.payee_name, old.purpose, old.project, old.needed_by, old.bank_name, old.account_name, old.account_number) then
    bank_before := jsonb_build_object('bank', old.bank_name, 'account_name', old.account_name, 'account_number', old.account_number, 'amount', old.amount, 'currency', old.currency);
    bank_after  := jsonb_build_object('bank', new.bank_name, 'account_name', new.account_name, 'account_number', new.account_number, 'amount', new.amount, 'currency', new.currency);
    perform public.audit('request', 'edited', new.id, lbl,
      case when (new.bank_name, new.account_name, new.account_number) is distinct from (old.bank_name, old.account_name, old.account_number)
           then 'Changed the bank details' else 'Changed the request details' end
      || case when new.amount is distinct from old.amount or new.currency is distinct from old.currency
              then ' (amount ' || public.fmt_money(old.amount, old.currency) || ' → ' || amt || ')' else '' end,
      jsonb_build_object('before', bank_before, 'after', bank_after));
  end if;
  return null;
end $$;
drop trigger if exists audit_requests on public.money_requests;
create trigger audit_requests after insert or update on public.money_requests
  for each row execute function public.audit_requests();

create or replace function public.audit_request_extras() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.money_requests;
begin
  select * into r from public.money_requests where id = new.request_id;
  if tg_table_name = 'request_files' then
    perform public.audit('request', 'file_added', r.id, 'R-' || lpad(r.ref::text, 4, '0') || ' · ' || r.payee_name,
      'Added ' || case new.kind when 'proof' then 'proof of payment' else 'evidence' end || ': ' || new.name);
  elsif new.kind = 'note' then
    perform public.audit('request', 'note', r.id, 'R-' || lpad(r.ref::text, 4, '0') || ' · ' || r.payee_name, 'Note: ' || left(new.body, 300));
  end if;
  return null;
end $$;
drop trigger if exists audit_request_files on public.request_files;
create trigger audit_request_files after insert on public.request_files
  for each row execute function public.audit_request_extras();
drop trigger if exists audit_request_notes on public.request_notes;
create trigger audit_request_notes after insert on public.request_notes
  for each row execute function public.audit_request_extras();

-- invoices
create or replace function public.audit_invoices() returns trigger
language plpgsql security definer set search_path = public as $$
declare lbl text;
begin
  if tg_op = 'DELETE' then
    perform public.audit('invoice', 'invoice_deleted', old.id, old.number || coalesce(' · ' || old.client_name, ''), 'Deleted draft ' || old.number);
    return null;
  end if;
  lbl := new.number || coalesce(' · ' || new.client_name, '');
  if tg_op = 'INSERT' then
    perform public.audit('invoice', 'invoice_created', new.id, lbl, 'Created invoice ' || new.number);
  elsif new.status is distinct from old.status then
    perform public.audit('invoice', 'invoice_' || new.status, new.id, lbl,
      'Marked as ' || initcap(new.status) || ' (' || public.fmt_money(new.total, new.currency) || ')');
  elsif new.number is distinct from old.number then
    perform public.audit('invoice', 'invoice_edited', new.id, lbl, 'Renumbered from ' || old.number);
  elsif (new.data, new.total, new.issued_on, new.due_on, new.client_name, new.currency)
        is distinct from (old.data, old.total, old.issued_on, old.due_on, old.client_name, old.currency) then
    perform public.audit('invoice', 'invoice_edited', new.id, lbl, 'Edited the invoice'
      || case when new.total is distinct from old.total or new.currency is distinct from old.currency
              then ' (total ' || public.fmt_money(old.total, old.currency) || ' → ' || public.fmt_money(new.total, new.currency) || ')' else '' end);
  end if;
  return null;
end $$;
drop trigger if exists audit_invoices on public.invoices;
create trigger audit_invoices after insert or update or delete on public.invoices
  for each row execute function public.audit_invoices();

-- the dashboard calls this when someone downloads an invoice PDF (usually to send it)
create or replace function public.log_invoice_download(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare i public.invoices;
begin
  if not public.finance_can('invoice') then raise exception 'No access to invoices'; end if;
  select * into i from public.invoices where id = p_id;
  if found then
    perform public.audit('invoice', 'invoice_downloaded', i.id, i.number || coalesce(' · ' || i.client_name, ''),
      'Downloaded the PDF (' || public.fmt_money(i.total, i.currency) || ')');
  end if;
end $$;
revoke all on function public.log_invoice_download(uuid) from public, anon;
grant execute on function public.log_invoice_download(uuid) to authenticated;

-- finance access
drop function if exists public.rights_text(boolean, boolean, boolean);
create or replace function public.rights_text(r boolean, a boolean, p boolean, i boolean) returns text
language sql immutable as $$
  select coalesce(nullif(concat_ws(', ', case when r or a or p then 'Ask for money' end, case when a then 'Approve' end,
                                         case when p then 'Pay' end, case when i then 'Invoices' end), ''), 'nothing')
$$;
create or replace function public.audit_access() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.audit('access', 'access_added', null, new.email, 'Gave Finance access: ' || public.rights_text(new.can_request, new.can_approve, new.can_pay, new.can_invoice));
  elsif tg_op = 'DELETE' then
    perform public.audit('access', 'access_removed', null, old.email, 'Removed Finance access (had: ' || public.rights_text(old.can_request, old.can_approve, old.can_pay, old.can_invoice) || ')');
  elsif (new.can_request, new.can_approve, new.can_pay, new.can_invoice) is distinct from (old.can_request, old.can_approve, old.can_pay, old.can_invoice) then
    perform public.audit('access', 'access_changed', null, new.email, 'Changed Finance access from '
      || public.rights_text(old.can_request, old.can_approve, old.can_pay, old.can_invoice) || ' to ' || public.rights_text(new.can_request, new.can_approve, new.can_pay, new.can_invoice));
  end if;
  return null;
end $$;
drop trigger if exists audit_access on public.finance_access;
create trigger audit_access after insert or update or delete on public.finance_access
  for each row execute function public.audit_access();

-- enquiries from the website
create or replace function public.audit_enquiries() returns trigger
language plpgsql security definer set search_path = public as $$
declare lbl text;
begin
  if tg_op = 'DELETE' then
    perform public.audit('enquiry', 'enquiry_deleted', old.id, coalesce(old.name, 'No name') || coalesce(' · ' || old.company, ''), 'Deleted the enquiry and its notes');
    return null;
  end if;
  lbl := coalesce(new.name, 'No name') || coalesce(' · ' || coalesce(new.company, new.handle), '');
  if tg_op = 'INSERT' then
    perform public.audit('enquiry', 'enquiry_received', new.id, lbl, 'New ' || new.kind || ' enquiry from the website');
  else
    if new.status is distinct from old.status then
      perform public.audit('enquiry', 'enquiry_status', new.id, lbl, 'Status: ' || replace(old.status, '_', ' ') || ' → ' || replace(new.status, '_', ' '));
    end if;
    if new.assigned_to is distinct from old.assigned_to then
      perform public.audit('enquiry', 'enquiry_assigned', new.id, lbl, coalesce('Assigned to ' || nullif(new.assigned_to, ''), 'Unassigned'));
    end if;
  end if;
  return null;
end $$;
drop trigger if exists audit_enquiries on public.enquiries;
create trigger audit_enquiries after insert or update or delete on public.enquiries
  for each row execute function public.audit_enquiries();

alter table public.audit_log enable row level security;
drop policy if exists "approvers read the log" on public.audit_log;
create policy "approvers read the log" on public.audit_log for select to authenticated using (public.is_finance());
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
grant select on public.audit_log to service_role;

-- signed-in users edit rows only through the policies above; truncate would skip them
revoke truncate, trigger, references on public.finance_access, public.money_requests, public.request_notes, public.request_files, public.invoices from authenticated;
