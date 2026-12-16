-- Saved bank accounts: anyone who requests payments can save the accounts they pay often and pick
-- one next time instead of typing it again. Each person only ever sees and changes their own.
-- Run once in Supabase: SQL Editor, New query, paste, Run. Safe to run again. Run after line-managers.sql.
begin;

create table if not exists public.saved_accounts (
  id             uuid primary key default gen_random_uuid(),
  owner          text not null default public.current_email(),
  bank_name      text not null check (length(trim(bank_name)) between 1 and 120),
  account_name   text not null check (length(trim(account_name)) between 1 and 200),
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  created_at     timestamptz not null default now(),
  unique (owner, bank_name, account_number)
);

-- whoever is signed in owns what they save, whatever the browser sends; at most 100 each
create or replace function public.saved_accounts_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'authenticated' then
    new.owner := public.current_email();
    if tg_op = 'INSERT' and (select count(*) from public.saved_accounts where owner = new.owner) >= 100 then
      raise exception 'You can save up to 100 accounts. Remove some you no longer use.';
    end if;
  end if;
  new.bank_name := trim(new.bank_name); new.account_name := trim(new.account_name);
  return new;
end $$;
drop trigger if exists saved_accounts_owner on public.saved_accounts;
create trigger saved_accounts_owner before insert or update on public.saved_accounts
  for each row execute function public.saved_accounts_owner();

alter table public.saved_accounts enable row level security;
drop policy if exists "own saved accounts" on public.saved_accounts;
create policy "own saved accounts" on public.saved_accounts for all to authenticated
  using (owner = public.current_email() and public.finance_can('request'))
  with check (owner = public.current_email() and public.finance_can('request'));
revoke all on public.saved_accounts from anon, public;
grant select, insert, update, delete on public.saved_accounts to authenticated;

commit;
