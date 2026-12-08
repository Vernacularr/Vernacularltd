-- Split approving from paying: add the Pay right (finance). Delta of supabase/finance.sql.
begin;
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

drop policy if exists "approvers manage access" on public.finance_access;
create policy "approvers manage access" on public.finance_access for all to authenticated
  using (public.finance_can('approve')) with check (public.finance_can('approve'));

drop policy if exists "add request files" on public.request_files;
create policy "add request files" on public.request_files for insert to authenticated
  with check (exists (select 1 from public.money_requests r where r.id = request_id
    and case kind
      when 'proof' then public.finance_can('pay') and r.status = 'approved'   -- only finance uploads the receipt
      else (r.requested_by = public.current_email() and r.status = 'pending') or public.is_finance() end));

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
commit;
select email, can_request, can_approve, can_pay, can_invoice from public.finance_access order by added_at;
