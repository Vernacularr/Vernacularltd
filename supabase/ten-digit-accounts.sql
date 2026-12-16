-- Account numbers on payment requests and saved accounts must be exactly 10 digits.
-- Requests already made are left as they are. Run once in Supabase: SQL Editor, New query, paste, Run. Safe to run again.
begin;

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
    if coalesce(a ->> 'account_number', '') !~ '^[0-9]{10}$' then
      raise exception 'Account numbers must be exactly 10 digits';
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

-- saved accounts: only 10-digit numbers from now on (any saved before are kept)
alter table public.saved_accounts drop constraint if exists saved_accounts_account_number_check;
alter table public.saved_accounts add constraint saved_accounts_account_number_check check (account_number ~ '^[0-9]{10}$') not valid;

commit;
