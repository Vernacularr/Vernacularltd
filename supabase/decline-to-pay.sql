-- Finance can decline to pay: once a request is approved, someone who pays can say "don't pay this" and
-- give a reason. The request, its approval and its history stay; it is marked declined and can't be paid.
-- The person who asked and whoever approved it get an email (api/notify.js).
-- Run once in Supabase: SQL Editor, New query, paste, Run. BEFORE the matching website code goes live.
-- Safe to run again. Run after review-again.sql. No existing request is changed.
begin;

alter table public.money_requests add column if not exists declined_by  text;
alter table public.money_requests add column if not exists declined_at  timestamptz;
alter table public.money_requests add column if not exists decline_note text;

alter table public.money_requests drop constraint if exists money_requests_status_check;
alter table public.money_requests add constraint money_requests_status_check
  check (status in ('manager', 'pending', 'approved', 'rejected', 'paid', 'cancelled', 'declined'));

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
        when new.status = 'declined'  then 'Finance declined to pay it: ' || new.decline_note
        when new.status = 'cancelled' then 'Cancelled by the requester'
        else 'Status: ' || new.status end);
  end if;
  return new;
end $$;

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
      when new.status = 'declined'  then 'Declined to pay ' || amt || coalesce(' (approved by ' || new.reviewed_by || ')', '') || ': ' || new.decline_note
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

commit;
