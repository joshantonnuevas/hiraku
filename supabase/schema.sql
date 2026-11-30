-- Hiraku database schema for Supabase.
-- Run this once in your Supabase project: Dashboard → SQL Editor → New query → paste → Run.
-- Safe to re-run.

-- ---------------------------------------------------------------- tables
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  bio          text not null default '' check (char_length(bio) <= 160),
  avatar_url   text,
  daily_goal   int  not null default 30 check (daily_goal between 5 and 500),
  xp           int  not null default 0,
  stats        jsonb not null default '{}'::jsonb,
  kana_stats   jsonb not null default '{}'::jsonb,
  best         jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create unique index if not exists profiles_username_lower on public.profiles (lower(username));

create table if not exists public.activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  count   int  not null default 0,
  primary key (user_id, day)
);

create table if not exists public.study_sessions (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  day          date not null,
  mode         text not null check (mode in ('flashcards', 'challenge')),
  label        text not null default '',
  challenge_id text,
  total        int not null,
  correct      int not null,
  duration_ms  int not null default 0,
  score        int not null default 0
);
create index if not exists study_sessions_user_time on public.study_sessions (user_id, created_at desc);

-- ---------------------------------------------------------------- row level security
alter table public.profiles       enable row level security;
alter table public.activity       enable row level security;
alter table public.study_sessions enable row level security;

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "read own activity" on public.activity;
create policy "read own activity" on public.activity for select to authenticated using (user_id = auth.uid());
drop policy if exists "read own sessions" on public.study_sessions;
create policy "read own sessions" on public.study_sessions for select to authenticated using (user_id = auth.uid());

-- Users may only edit their personal details directly; XP, stats and streaks change only through record_progress().
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, bio, daily_goal, avatar_url) on public.profiles to authenticated;
revoke insert, update, delete on public.activity, public.study_sessions from anon, authenticated;
grant select on public.activity, public.study_sessions to authenticated;

-- ---------------------------------------------------------------- new user → profile
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    new.raw_user_meta_data ->> 'username',
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), new.raw_user_meta_data ->> 'username'), 40)
  );
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- RPCs
create or replace function public.username_available(name text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(name));
$$;

create or replace function public.record_progress(
  p_day date, p_mode text, p_label text, p_challenge_id text,
  p_total int, p_correct int, p_duration_ms int, p_score int, p_results jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  prof public.profiles;
  st jsonb; ks jsonb; bst jsonb; r jsonb; k text;
  is_perfect boolean; gain int; new_best boolean := false;
  stat_key text;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if p_total is null or p_total < 0 or p_total > 1000 or p_correct < 0 or p_correct > p_total then
    raise exception 'Invalid progress data';
  end if;
  if p_day < current_date - 2 or p_day > current_date + 2 then raise exception 'Invalid date'; end if;
  p_mode := case when p_mode = 'challenge' then 'challenge' else 'flashcards' end;
  p_duration_ms := least(greatest(coalesce(p_duration_ms, 0), 0), 10800000);
  p_score := greatest(coalesce(p_score, 0), 0);
  p_challenge_id := nullif(left(coalesce(p_challenge_id, ''), 40), '');

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Profile not found'; end if;

  is_perfect := p_total >= 10 and p_correct = p_total;
  gain := p_correct * (case when p_mode = 'challenge' then 3 else 1 end) + (case when is_perfect then 10 else 0 end);

  st := prof.stats;
  stat_key := case when p_mode = 'flashcards' then 'cards' else 'words' end;
  st := st || jsonb_build_object(
    'reviewed', coalesce((st ->> 'reviewed')::bigint, 0) + p_total,
    'correct',  coalesce((st ->> 'correct')::bigint, 0) + p_correct,
    'sessions', coalesce((st ->> 'sessions')::bigint, 0) + 1,
    'timeMs',   coalesce((st ->> 'timeMs')::bigint, 0) + p_duration_ms,
    'perfect',  coalesce((st ->> 'perfect')::bigint, 0) + (case when is_perfect then 1 else 0 end),
    stat_key,   coalesce((st ->> stat_key)::bigint, 0) + p_total);

  ks := prof.kana_stats;
  if p_mode = 'flashcards' and jsonb_typeof(p_results) = 'array' then
    for r in select value from jsonb_array_elements(p_results) limit 1000 loop
      k := left(r ->> 'k', 4);
      continue when k is null or k = '';
      ks := ks || jsonb_build_object(k, jsonb_build_object(
        's', coalesce((ks -> k ->> 's')::int, 0) + 1,
        'c', coalesce((ks -> k ->> 'c')::int, 0) + (case when (r ->> 'ok')::boolean then 1 else 0 end)));
    end loop;
  end if;

  bst := prof.best;
  if p_challenge_id is not null and p_score > coalesce((bst ->> p_challenge_id)::int, 0) then
    bst := bst || jsonb_build_object(p_challenge_id, p_score);
    new_best := true;
  end if;

  update public.profiles set xp = xp + gain, stats = st, kana_stats = ks, best = bst where id = uid;

  insert into public.activity (user_id, day, count) values (uid, p_day, p_total)
  on conflict (user_id, day) do update set count = public.activity.count + excluded.count;

  insert into public.study_sessions (user_id, day, mode, label, challenge_id, total, correct, duration_ms, score)
  values (uid, p_day, p_mode, left(coalesce(p_label, ''), 60), p_challenge_id, p_total, p_correct, p_duration_ms, p_score);

  return jsonb_build_object('xp_gain', gain, 'new_best', new_best);
end $$;

create or replace function public.reset_progress()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.profiles set xp = 0, stats = '{}', kana_stats = '{}', best = '{}' where id = auth.uid();
  delete from public.activity where user_id = auth.uid();
  delete from public.study_sessions where user_id = auth.uid();
end $$;

create or replace function public.delete_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke execute on function public.record_progress(date, text, text, text, int, int, int, int, jsonb) from public, anon;
revoke execute on function public.reset_progress() from public, anon;
revoke execute on function public.delete_account() from public, anon;
grant execute on function public.record_progress(date, text, text, text, int, int, int, int, jsonb) to authenticated;
grant execute on function public.reset_progress() to authenticated;
grant execute on function public.delete_account() to authenticated;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------------------------------------------------------------- avatar storage
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict (id) do nothing;

drop policy if exists "avatars: read own folder" on storage.objects;
create policy "avatars: read own folder" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars: upload to own folder" on storage.objects;
create policy "avatars: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars: update own" on storage.objects;
create policy "avatars: update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars: delete own" on storage.objects;
create policy "avatars: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
