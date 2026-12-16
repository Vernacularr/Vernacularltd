-- Line managers: a money request goes to the requester's line manager first, then to finance.
--   * Admins tick "Line manager" for people under Team access.
--   * Anyone else picks their line manager when they ask for money. The request starts as
--     'manager' (waiting for the line manager); they approve it (it becomes 'pending', waiting for
--     an approver, exactly as before) or reject it with a reason.
--   * A line manager's own requests skip that step and go straight to finance.
-- Run in the Supabase SQL editor after finance.sql and team-access.sql. Safe to re-run.

-- ── Who is a line manager ───────────────────────────────────────────────────────────────────
alter table public.team_access add column if not exists is_line_manager boolean not null default false;
-- start with the admins, so nobody is stuck with no one to pick
update public.team_access set is_line_manager = true
  where is_admin and not exists (select 1 from public.team_access where is_line_manager);

create or replace function public.is_line_manager(p_email text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_access t
                 where t.email = lower(coalesce(p_email, public.current_email())) and t.is_line_manager)
$$;
-- the line managers someone can pick, named once they have signed in
create or replace function public.line_managers() returns table (email text, name text)
language sql stable security definer set search_path = public, auth as $$
  select t.email, coalesce(max(u.raw_user_meta_data ->> 'full_name'), split_part(t.email, '@', 1))
  from public.team_access t left join auth.users u on lower(u.email) = t.email
  where public.is_team() and t.is_line_manager
  group by t.email
  order by 2
$$;
revoke all on function public.is_line_manager(text), public.line_managers() from public, anon;
grant execute on function public.is_line_manager(text), public.line_managers() to authenticated, service_role;

-- ── Requests: the line manager and their decision ───────────────────────────────────────────
alter table public.money_requests add column if not exists line_manager text;
alter table public.money_requests add column if not exists manager_at   timestamptz;
alter table public.money_requests add column if not exists manager_note text;
alter table public.money_requests add column if not exists reopened_from text;        -- review-again.sql
alter table public.money_requests add column if not exists reopened_at   timestamptz;
alter table public.money_requests drop constraint if exists money_requests_status_check;
alter table public.money_requests add constraint money_requests_status_check
  check (status in ('manager', 'pending', 'approved', 'rejected', 'paid', 'cancelled'));
alter table public.money_requests alter column status set default 'manager';
create index if not exists money_requests_manager_idx on public.money_requests (line_manager, created_at desc);

-- ── Several bank accounts on one request ────────────────────────────────────────────────────
-- accounts: [{bank_name, account_name, account_number, amount}], up to 10. The request's amount is
-- their total, and bank_name / account_name / account_number keep the first account's details.
alter table public.money_requests add column if not exists accounts jsonb not null default '[]'::jsonb;

create or replace function public.money_requests_accounts() returns trigger
language plpgsql as $$
declare
  a jsonb; total numeric := 0; n int;
begin
  if tg_op = 'UPDATE' and new.accounts is not distinct from old.accounts then return new; end if;
  if jsonb_typeof(new.accounts) <> 'array' then raise exception 'Bank accounts must be a list'; end if;
  n := jsonb_array_length(new.accounts);
  if n = 0 then return new; end if;   -- older requests keep their single account in the columns
  if n > 10 then raise exception 'A request can pay into at most 10 accounts. Split it into two requests.'; end if;
  for a in select * from jsonb_array_elements(new.accounts) loop
    if coalesce(trim(a ->> 'bank_name'), '') = '' or coalesce(trim(a ->> 'account_name'), '') = '' then
      raise exception 'Every account needs a bank and an account name';
    end if;
    if coalesce(a ->> 'account_number', '') !~ '^[0-9]{6,34}$' then
      raise exception 'Account numbers can only have digits (6 to 34 of them)';
    end if;
    if coalesce(a ->> 'amount', '') !~ '^[0-9]+(\.[0-9]{1,2})?$' or (a ->> 'amount')::numeric <= 0 then
      raise exception 'Every account needs an amount above zero';
    end if;
    total := total + (a ->> 'amount')::numeric;
  end loop;
  new.amount := total;
  new.bank_name := trim(new.accounts -> 0 ->> 'bank_name');
  new.account_name := trim(new.accounts -> 0 ->> 'account_name');
  new.account_number := new.accounts -> 0 ->> 'account_number';
  return new;
end $$;
-- runs before money_requests_change (triggers fire in name order), so the details check sees the totals
drop trigger if exists money_requests_accounts on public.money_requests;
create trigger money_requests_accounts before insert or update on public.money_requests
  for each row execute function public.money_requests_accounts();

-- existing requests: their one account becomes the first entry
update public.money_requests
  set accounts = jsonb_build_array(jsonb_build_object('bank_name', bank_name, 'account_name', account_name,
                                                      'account_number', account_number, 'amount', amount::text))
  where accounts = '[]'::jsonb and coalesce(trim(bank_name), '') <> '' and coalesce(trim(account_name), '') <> ''
    and coalesce(account_number, '') ~ '^[0-9]{6,34}$' and amount > 0;

-- New requests: line managers go straight to finance, everyone else to the line manager they picked
create or replace function public.money_requests_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'authenticated' then
    new.requested_by := public.current_email();
  end if;
  if public.is_line_manager(new.requested_by) then
    new.status := 'pending';
    new.line_manager := null;
  else
    new.line_manager := lower(trim(new.line_manager));
    if coalesce(new.line_manager, '') = '' then
      raise exception 'Choose your line manager. They approve it before it goes to finance.';
    end if;
    if new.line_manager = new.requested_by or not public.is_line_manager(new.line_manager) then
      raise exception 'Pick someone from the list of line managers.';
    end if;
    new.status := 'manager';
  end if;
  new.manager_at := null; new.manager_note := null;
  new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
  new.paid_by := null; new.paid_at := null; new.payment_ref := null;
  if new.type = 'refund' then new.payee_type := 'staff'; end if;
  return new;
end $$;

-- Changes: enforce who may approve, pay or cancel, and log every status change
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
      else
        raise exception 'A request cannot go back a step';
      end if;
    end if;

    -- stamps only change with the status that sets them
    if not (by_manager and new.status = 'pending') then
      new.manager_at := old.manager_at; new.manager_note := old.manager_note;
    end if;
    if new.status is not distinct from old.status then
      new.review_note := old.review_note;
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
      new.paid_by := old.paid_by; new.paid_at := old.paid_at;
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
        when new.status = 'cancelled' then 'Cancelled by the requester'
        else 'Status: ' || new.status end);
  end if;
  return new;
end $$;

-- ── Who sees and changes a request ──────────────────────────────────────────────────────────
-- the line manager sees the requests sent to them, and can approve or reject them (the trigger above
-- stops them changing anything else)
drop policy if exists "see own or all if finance" on public.money_requests;
drop policy if exists "requester or finance updates" on public.money_requests;
create policy "see own or all if finance" on public.money_requests for select to authenticated
  using ((requested_by = public.current_email() and public.finance_can('request')) or public.is_finance()
         or (public.is_team() and line_manager = public.current_email()));
create policy "requester or finance updates" on public.money_requests for update to authenticated
  using ((requested_by = public.current_email() and public.finance_can('request')) or public.is_finance()
         or (public.is_team() and line_manager = public.current_email()))
  with check ((requested_by = public.current_email() and public.finance_can('request')) or public.is_finance()
         or (public.is_team() and line_manager = public.current_email()));

-- the requester can add evidence until it is approved
drop policy if exists "add request files" on public.request_files;
create policy "add request files" on public.request_files for insert to authenticated
  with check (exists (select 1 from public.money_requests r where r.id = request_id
    and case kind
      when 'proof' then public.finance_can('pay') and r.status = 'approved'   -- only finance uploads the receipt
      else (r.requested_by = public.current_email() and r.status in ('manager', 'pending')) or public.is_finance() end));
drop policy if exists "finance files: upload" on storage.objects;
create policy "finance files: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'finance' and exists (
    select 1 from public.money_requests r where r.id::text = split_part(name, '/', 1)
      and ((r.requested_by = public.current_email() and r.status in ('manager', 'pending')) or public.is_finance())));

-- "Ask for money" is now called "Request payment"
create or replace function public.rights_text(r boolean, a boolean, p boolean, i boolean) returns text
language sql immutable as $$
  select coalesce(nullif(concat_ws(', ', case when r or a or p then 'Request payment' end, case when a then 'Approve' end,
                                         case when p then 'Pay' end, case when i then 'Invoices' end), ''), 'nothing')
$$;

-- ── Activity log ────────────────────────────────────────────────────────────────────────────
create or replace function public.audit_requests() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  lbl  text := 'R-' || lpad(new.ref::text, 4, '0') || ' · ' || new.payee_name;
  amt  text := public.fmt_money(new.amount, new.currency);
  what text := case when new.type = 'refund' then 'refund' else new.payee_type || ' payment' end;
  bank_before jsonb; bank_after jsonb;
begin
  if tg_op = 'INSERT' then
    perform public.audit('request', 'requested', new.id, lbl, 'Asked for ' || amt || ' (' || what || '): ' || left(new.purpose, 160)
      || coalesce('. Sent to line manager ' || new.line_manager, ''),
      jsonb_build_object('amount', new.amount, 'currency', new.currency, 'bank', new.bank_name, 'account_name', new.account_name, 'account_number', new.account_number, 'accounts', new.accounts, 'line_manager', new.line_manager));
  elsif new.status is distinct from old.status then
    perform public.audit('request', case when old.status = 'rejected' then 'reopened' when old.status = 'manager' and new.status = 'pending' then 'manager_approved' else new.status end, new.id, lbl, case
      when old.status = 'rejected' then 'Asked ' || coalesce(new.reopened_from, 'the reviewer') || ' to review ' || amt || ' again'
      when old.status = 'manager' and new.status = 'pending' then 'Line manager approved ' || amt || coalesce(', note: ' || new.manager_note, '') || '. Sent to finance'
      when old.status = 'manager' and new.status = 'rejected' then 'Line manager rejected ' || amt || ': ' || coalesce(new.review_note, '')
      when new.status = 'approved'  then 'Approved ' || amt || coalesce(', note: ' || nullif(trim(new.review_note), ''), '')
      when new.status = 'rejected'  then 'Rejected ' || amt || ': ' || coalesce(new.review_note, '')
      when new.status = 'paid'      then 'Marked ' || amt || ' as paid' || coalesce(' (ref ' || nullif(trim(new.payment_ref), '') || ')', '')
      when new.status = 'cancelled' then 'Cancelled the request for ' || amt
      else 'Status changed to ' || new.status end);
  elsif (new.amount, new.currency, new.payee_type, new.payee_name, new.purpose, new.project, new.needed_by, new.bank_name, new.account_name, new.account_number)
        is distinct from
        (old.amount, old.currency, old.payee_type, old.payee_name, old.purpose, old.project, old.needed_by, old.bank_name, old.account_name, old.account_number)
        or (new.accounts is distinct from old.accounts and old.accounts <> '[]'::jsonb) then  -- not the one-off fill below
    bank_before := jsonb_build_object('bank', old.bank_name, 'account_name', old.account_name, 'account_number', old.account_number, 'accounts', old.accounts, 'amount', old.amount, 'currency', old.currency);
    bank_after  := jsonb_build_object('bank', new.bank_name, 'account_name', new.account_name, 'account_number', new.account_number, 'accounts', new.accounts, 'amount', new.amount, 'currency', new.currency);
    perform public.audit('request', 'edited', new.id, lbl,
      case when (new.bank_name, new.account_name, new.account_number, new.accounts) is distinct from (old.bank_name, old.account_name, old.account_number, old.accounts)
           then 'Changed the bank details' else 'Changed the request details' end
      || case when new.amount is distinct from old.amount or new.currency is distinct from old.currency
              then ' (amount ' || public.fmt_money(old.amount, old.currency) || ' → ' || amt || ')' else '' end,
      jsonb_build_object('before', bank_before, 'after', bank_after));
  end if;
  return null;
end $$;

-- log who is made or stops being a line manager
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
    if new.is_line_manager is distinct from old.is_line_manager then
      perform public.audit('access', 'access_changed', null, new.email, case when new.is_line_manager then 'Made a line manager' else 'No longer a line manager' end);
    end if;
  end if;
  return null;
end $$;

select email, is_admin, is_line_manager from public.team_access order by is_line_manager desc, email;
