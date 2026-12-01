-- Remember whether an account has been welcomed. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-gentler-rate-limit.sql first.
-- The first sign-in of a new account shows "ようこそ / Welcome"; every later one shows "おかえり / Welcome back".
-- Accounts that already exist count as returning players.

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'welcomed') then
    alter table public.profiles add column welcomed boolean not null default true;  -- existing players: returning
    alter table public.profiles alter column welcomed set default false;              -- new players: first time
  end if;
end $$;

-- Returns {"first": true} only the first time it is called for an account, then marks the account as welcomed.
create or replace function public.first_login()
returns jsonb language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(auth.uid(), 'welcome', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  select welcomed into was from public.profiles where id = auth.uid() for update;
  if not found then return jsonb_build_object('first', false); end if;
  if not was then update public.profiles set welcomed = true where id = auth.uid(); end if;
  return jsonb_build_object('first', not was);
end $$;
revoke execute on function public.first_login() from public, anon;
grant execute on function public.first_login() to authenticated;
