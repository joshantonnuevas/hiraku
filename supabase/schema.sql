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

-- Users may only edit their personal details directly; XP, stats and streaks change only through the graded session functions (finish_session).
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
-- username_available() is defined in the security section, and the progress RPCs in the grading section, at the end of this file.

drop function if exists public.reset_progress(); -- re-run safe: a later section changes the return type
create function public.reset_progress()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.profiles set xp = 0, stats = '{}', kana_stats = '{}', best = '{}' where id = auth.uid();
  delete from public.activity where user_id = auth.uid();
  delete from public.study_sessions where user_id = auth.uid();
end $$;

drop function if exists public.delete_account(); -- re-run safe: a later section changes the return type
create function public.delete_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke execute on function public.reset_progress() from public, anon;
revoke execute on function public.delete_account() from public, anon;
grant execute on function public.reset_progress() to authenticated;
grant execute on function public.delete_account() to authenticated;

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

-- ---------------------------------------------------------------- security hardening (same as migrations/2026-11-30-security.sql)

-- 1) Profile photo URL must point at the user's own folder in the avatars bucket.
--    (Blocks someone saving a link to another site or a script into their own profile.)
alter table public.profiles drop constraint if exists profiles_avatar_url_own;
alter table public.profiles add constraint profiles_avatar_url_own check (
  avatar_url is null or (
    avatar_url ~ '^https://[A-Za-z0-9.-]+/storage/v1/object/public/avatars/'
    and avatar_url like '%/storage/v1/object/public/avatars/' || id::text || '/%'
    and avatar_url !~ '[\s"''<>`]'
    and char_length(avatar_url) <= 300
  )
) not valid;

-- 2) Avatars bucket: images only, max 1 MB each (the app uploads ~30 KB JPEGs).
update storage.buckets
   set file_size_limit = 1048576,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'avatars';

-- 3) Progress is saved only through server-graded sessions (see the grading section below).

-- 4) Username check: reject junk input early.
create or replace function public.username_available(name text)
returns boolean language sql stable security definer set search_path = public as $$
  select case when name is null or name !~ '^[A-Za-z0-9_]{3,20}$' then false
         else not exists (select 1 from public.profiles where lower(username) = lower(name)) end;
$$;

-- 5) Lock down who can call what. The trigger function is never callable directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.reset_progress() from public, anon;
revoke execute on function public.delete_account() from public, anon;
grant execute on function public.reset_progress() to authenticated;
grant execute on function public.delete_account() to authenticated;
grant execute on function public.username_available(text) to anon, authenticated;

-- ================================================================ server-side grading
-- After changing a word list, run `npm run items` and then supabase/items.sql.
-- Answer key used by the server to grade every answer. Generated by `npm run items`; do not edit by hand.
-- Safe to run again at any time (it updates existing rows).
create table if not exists public.items (
  id       text primary key,
  pool     text not null check (pool in ('k', 'j', 'hw', 'kw')),
  readings text[] not null,
  meanings text[] not null default '{}'
);
alter table public.items enable row level security;
revoke all on public.items from public, anon, authenticated;

insert into public.items (id, pool, readings, meanings) values
  ('k:あ', 'k', array['a']::text[], array[]::text[]),
  ('k:ア', 'k', array['a']::text[], array[]::text[]),
  ('k:い', 'k', array['i']::text[], array[]::text[]),
  ('k:イ', 'k', array['i']::text[], array[]::text[]),
  ('k:う', 'k', array['u']::text[], array[]::text[]),
  ('k:ウ', 'k', array['u']::text[], array[]::text[]),
  ('k:え', 'k', array['e']::text[], array[]::text[]),
  ('k:エ', 'k', array['e']::text[], array[]::text[]),
  ('k:お', 'k', array['o']::text[], array[]::text[]),
  ('k:オ', 'k', array['o']::text[], array[]::text[]),
  ('k:か', 'k', array['ka']::text[], array[]::text[]),
  ('k:カ', 'k', array['ka']::text[], array[]::text[]),
  ('k:き', 'k', array['ki']::text[], array[]::text[]),
  ('k:キ', 'k', array['ki']::text[], array[]::text[]),
  ('k:く', 'k', array['ku']::text[], array[]::text[]),
  ('k:ク', 'k', array['ku']::text[], array[]::text[]),
  ('k:け', 'k', array['ke']::text[], array[]::text[]),
  ('k:ケ', 'k', array['ke']::text[], array[]::text[]),
  ('k:こ', 'k', array['ko']::text[], array[]::text[]),
  ('k:コ', 'k', array['ko']::text[], array[]::text[]),
  ('k:さ', 'k', array['sa']::text[], array[]::text[]),
  ('k:サ', 'k', array['sa']::text[], array[]::text[]),
  ('k:し', 'k', array['shi']::text[], array[]::text[]),
  ('k:シ', 'k', array['shi']::text[], array[]::text[]),
  ('k:す', 'k', array['su']::text[], array[]::text[]),
  ('k:ス', 'k', array['su']::text[], array[]::text[]),
  ('k:せ', 'k', array['se']::text[], array[]::text[]),
  ('k:セ', 'k', array['se']::text[], array[]::text[]),
  ('k:そ', 'k', array['so']::text[], array[]::text[]),
  ('k:ソ', 'k', array['so']::text[], array[]::text[]),
  ('k:た', 'k', array['ta']::text[], array[]::text[]),
  ('k:タ', 'k', array['ta']::text[], array[]::text[]),
  ('k:ち', 'k', array['chi']::text[], array[]::text[]),
  ('k:チ', 'k', array['chi']::text[], array[]::text[]),
  ('k:つ', 'k', array['tsu']::text[], array[]::text[]),
  ('k:ツ', 'k', array['tsu']::text[], array[]::text[]),
  ('k:て', 'k', array['te']::text[], array[]::text[]),
  ('k:テ', 'k', array['te']::text[], array[]::text[]),
  ('k:と', 'k', array['to']::text[], array[]::text[]),
  ('k:ト', 'k', array['to']::text[], array[]::text[]),
  ('k:な', 'k', array['na']::text[], array[]::text[]),
  ('k:ナ', 'k', array['na']::text[], array[]::text[]),
  ('k:に', 'k', array['ni']::text[], array[]::text[]),
  ('k:ニ', 'k', array['ni']::text[], array[]::text[]),
  ('k:ぬ', 'k', array['nu']::text[], array[]::text[]),
  ('k:ヌ', 'k', array['nu']::text[], array[]::text[]),
  ('k:ね', 'k', array['ne']::text[], array[]::text[]),
  ('k:ネ', 'k', array['ne']::text[], array[]::text[]),
  ('k:の', 'k', array['no']::text[], array[]::text[]),
  ('k:ノ', 'k', array['no']::text[], array[]::text[]),
  ('k:は', 'k', array['ha']::text[], array[]::text[]),
  ('k:ハ', 'k', array['ha']::text[], array[]::text[]),
  ('k:ひ', 'k', array['hi']::text[], array[]::text[]),
  ('k:ヒ', 'k', array['hi']::text[], array[]::text[]),
  ('k:ふ', 'k', array['fu']::text[], array[]::text[]),
  ('k:フ', 'k', array['fu']::text[], array[]::text[]),
  ('k:へ', 'k', array['he']::text[], array[]::text[]),
  ('k:ヘ', 'k', array['he']::text[], array[]::text[]),
  ('k:ほ', 'k', array['ho']::text[], array[]::text[]),
  ('k:ホ', 'k', array['ho']::text[], array[]::text[]),
  ('k:ま', 'k', array['ma']::text[], array[]::text[]),
  ('k:マ', 'k', array['ma']::text[], array[]::text[]),
  ('k:み', 'k', array['mi']::text[], array[]::text[]),
  ('k:ミ', 'k', array['mi']::text[], array[]::text[]),
  ('k:む', 'k', array['mu']::text[], array[]::text[]),
  ('k:ム', 'k', array['mu']::text[], array[]::text[]),
  ('k:め', 'k', array['me']::text[], array[]::text[]),
  ('k:メ', 'k', array['me']::text[], array[]::text[]),
  ('k:も', 'k', array['mo']::text[], array[]::text[]),
  ('k:モ', 'k', array['mo']::text[], array[]::text[]),
  ('k:や', 'k', array['ya']::text[], array[]::text[]),
  ('k:ヤ', 'k', array['ya']::text[], array[]::text[]),
  ('k:ゆ', 'k', array['yu']::text[], array[]::text[]),
  ('k:ユ', 'k', array['yu']::text[], array[]::text[]),
  ('k:よ', 'k', array['yo']::text[], array[]::text[]),
  ('k:ヨ', 'k', array['yo']::text[], array[]::text[]),
  ('k:ら', 'k', array['ra']::text[], array[]::text[]),
  ('k:ラ', 'k', array['ra']::text[], array[]::text[]),
  ('k:り', 'k', array['ri']::text[], array[]::text[]),
  ('k:リ', 'k', array['ri']::text[], array[]::text[]),
  ('k:る', 'k', array['ru']::text[], array[]::text[]),
  ('k:ル', 'k', array['ru']::text[], array[]::text[]),
  ('k:れ', 'k', array['re']::text[], array[]::text[]),
  ('k:レ', 'k', array['re']::text[], array[]::text[]),
  ('k:ろ', 'k', array['ro']::text[], array[]::text[]),
  ('k:ロ', 'k', array['ro']::text[], array[]::text[]),
  ('k:わ', 'k', array['wa']::text[], array[]::text[]),
  ('k:ワ', 'k', array['wa']::text[], array[]::text[]),
  ('k:を', 'k', array['wo','o']::text[], array[]::text[]),
  ('k:ヲ', 'k', array['wo','o']::text[], array[]::text[]),
  ('k:ん', 'k', array['n','nn']::text[], array[]::text[]),
  ('k:ン', 'k', array['n','nn']::text[], array[]::text[]),
  ('k:が', 'k', array['ga']::text[], array[]::text[]),
  ('k:ガ', 'k', array['ga']::text[], array[]::text[]),
  ('k:ぎ', 'k', array['gi']::text[], array[]::text[]),
  ('k:ギ', 'k', array['gi']::text[], array[]::text[]),
  ('k:ぐ', 'k', array['gu']::text[], array[]::text[]),
  ('k:グ', 'k', array['gu']::text[], array[]::text[]),
  ('k:げ', 'k', array['ge']::text[], array[]::text[]),
  ('k:ゲ', 'k', array['ge']::text[], array[]::text[]),
  ('k:ご', 'k', array['go']::text[], array[]::text[]),
  ('k:ゴ', 'k', array['go']::text[], array[]::text[]),
  ('k:ざ', 'k', array['za']::text[], array[]::text[]),
  ('k:ザ', 'k', array['za']::text[], array[]::text[]),
  ('k:じ', 'k', array['ji']::text[], array[]::text[]),
  ('k:ジ', 'k', array['ji']::text[], array[]::text[]),
  ('k:ず', 'k', array['zu']::text[], array[]::text[]),
  ('k:ズ', 'k', array['zu']::text[], array[]::text[]),
  ('k:ぜ', 'k', array['ze']::text[], array[]::text[]),
  ('k:ゼ', 'k', array['ze']::text[], array[]::text[]),
  ('k:ぞ', 'k', array['zo']::text[], array[]::text[]),
  ('k:ゾ', 'k', array['zo']::text[], array[]::text[]),
  ('k:だ', 'k', array['da']::text[], array[]::text[]),
  ('k:ダ', 'k', array['da']::text[], array[]::text[]),
  ('k:ぢ', 'k', array['ji']::text[], array[]::text[]),
  ('k:ヂ', 'k', array['ji']::text[], array[]::text[]),
  ('k:づ', 'k', array['zu']::text[], array[]::text[]),
  ('k:ヅ', 'k', array['zu']::text[], array[]::text[]),
  ('k:で', 'k', array['de']::text[], array[]::text[]),
  ('k:デ', 'k', array['de']::text[], array[]::text[]),
  ('k:ど', 'k', array['do']::text[], array[]::text[]),
  ('k:ド', 'k', array['do']::text[], array[]::text[]),
  ('k:ば', 'k', array['ba']::text[], array[]::text[]),
  ('k:バ', 'k', array['ba']::text[], array[]::text[]),
  ('k:び', 'k', array['bi']::text[], array[]::text[]),
  ('k:ビ', 'k', array['bi']::text[], array[]::text[]),
  ('k:ぶ', 'k', array['bu']::text[], array[]::text[]),
  ('k:ブ', 'k', array['bu']::text[], array[]::text[]),
  ('k:べ', 'k', array['be']::text[], array[]::text[]),
  ('k:ベ', 'k', array['be']::text[], array[]::text[]),
  ('k:ぼ', 'k', array['bo']::text[], array[]::text[]),
  ('k:ボ', 'k', array['bo']::text[], array[]::text[]),
  ('k:ぱ', 'k', array['pa']::text[], array[]::text[]),
  ('k:パ', 'k', array['pa']::text[], array[]::text[]),
  ('k:ぴ', 'k', array['pi']::text[], array[]::text[]),
  ('k:ピ', 'k', array['pi']::text[], array[]::text[]),
  ('k:ぷ', 'k', array['pu']::text[], array[]::text[]),
  ('k:プ', 'k', array['pu']::text[], array[]::text[]),
  ('k:ぺ', 'k', array['pe']::text[], array[]::text[]),
  ('k:ペ', 'k', array['pe']::text[], array[]::text[]),
  ('k:ぽ', 'k', array['po']::text[], array[]::text[]),
  ('k:ポ', 'k', array['po']::text[], array[]::text[]),
  ('k:きゃ', 'k', array['kya']::text[], array[]::text[]),
  ('k:キャ', 'k', array['kya']::text[], array[]::text[]),
  ('k:きゅ', 'k', array['kyu']::text[], array[]::text[]),
  ('k:キュ', 'k', array['kyu']::text[], array[]::text[]),
  ('k:きょ', 'k', array['kyo']::text[], array[]::text[]),
  ('k:キョ', 'k', array['kyo']::text[], array[]::text[]),
  ('k:しゃ', 'k', array['sha']::text[], array[]::text[]),
  ('k:シャ', 'k', array['sha']::text[], array[]::text[]),
  ('k:しゅ', 'k', array['shu']::text[], array[]::text[]),
  ('k:シュ', 'k', array['shu']::text[], array[]::text[]),
  ('k:しょ', 'k', array['sho']::text[], array[]::text[]),
  ('k:ショ', 'k', array['sho']::text[], array[]::text[]),
  ('k:ちゃ', 'k', array['cha']::text[], array[]::text[]),
  ('k:チャ', 'k', array['cha']::text[], array[]::text[]),
  ('k:ちゅ', 'k', array['chu']::text[], array[]::text[]),
  ('k:チュ', 'k', array['chu']::text[], array[]::text[]),
  ('k:ちょ', 'k', array['cho']::text[], array[]::text[]),
  ('k:チョ', 'k', array['cho']::text[], array[]::text[]),
  ('k:にゃ', 'k', array['nya']::text[], array[]::text[]),
  ('k:ニャ', 'k', array['nya']::text[], array[]::text[]),
  ('k:にゅ', 'k', array['nyu']::text[], array[]::text[]),
  ('k:ニュ', 'k', array['nyu']::text[], array[]::text[]),
  ('k:にょ', 'k', array['nyo']::text[], array[]::text[]),
  ('k:ニョ', 'k', array['nyo']::text[], array[]::text[]),
  ('k:ひゃ', 'k', array['hya']::text[], array[]::text[]),
  ('k:ヒャ', 'k', array['hya']::text[], array[]::text[]),
  ('k:ひゅ', 'k', array['hyu']::text[], array[]::text[]),
  ('k:ヒュ', 'k', array['hyu']::text[], array[]::text[]),
  ('k:ひょ', 'k', array['hyo']::text[], array[]::text[]),
  ('k:ヒョ', 'k', array['hyo']::text[], array[]::text[]),
  ('k:みゃ', 'k', array['mya']::text[], array[]::text[]),
  ('k:ミャ', 'k', array['mya']::text[], array[]::text[]),
  ('k:みゅ', 'k', array['myu']::text[], array[]::text[]),
  ('k:ミュ', 'k', array['myu']::text[], array[]::text[]),
  ('k:みょ', 'k', array['myo']::text[], array[]::text[]),
  ('k:ミョ', 'k', array['myo']::text[], array[]::text[]),
  ('k:りゃ', 'k', array['rya']::text[], array[]::text[]),
  ('k:リャ', 'k', array['rya']::text[], array[]::text[]),
  ('k:りゅ', 'k', array['ryu']::text[], array[]::text[]),
  ('k:リュ', 'k', array['ryu']::text[], array[]::text[]),
  ('k:りょ', 'k', array['ryo']::text[], array[]::text[]),
  ('k:リョ', 'k', array['ryo']::text[], array[]::text[]),
  ('k:ぎゃ', 'k', array['gya']::text[], array[]::text[]),
  ('k:ギャ', 'k', array['gya']::text[], array[]::text[]),
  ('k:ぎゅ', 'k', array['gyu']::text[], array[]::text[]),
  ('k:ギュ', 'k', array['gyu']::text[], array[]::text[]),
  ('k:ぎょ', 'k', array['gyo']::text[], array[]::text[]),
  ('k:ギョ', 'k', array['gyo']::text[], array[]::text[]),
  ('k:じゃ', 'k', array['ja']::text[], array[]::text[]),
  ('k:ジャ', 'k', array['ja']::text[], array[]::text[]),
  ('k:じゅ', 'k', array['ju']::text[], array[]::text[]),
  ('k:ジュ', 'k', array['ju']::text[], array[]::text[]),
  ('k:じょ', 'k', array['jo']::text[], array[]::text[]),
  ('k:ジョ', 'k', array['jo']::text[], array[]::text[]),
  ('k:びゃ', 'k', array['bya']::text[], array[]::text[]),
  ('k:ビャ', 'k', array['bya']::text[], array[]::text[]),
  ('k:びゅ', 'k', array['byu']::text[], array[]::text[]),
  ('k:ビュ', 'k', array['byu']::text[], array[]::text[]),
  ('k:びょ', 'k', array['byo']::text[], array[]::text[]),
  ('k:ビョ', 'k', array['byo']::text[], array[]::text[]),
  ('k:ぴゃ', 'k', array['pya']::text[], array[]::text[]),
  ('k:ピャ', 'k', array['pya']::text[], array[]::text[]),
  ('k:ぴゅ', 'k', array['pyu']::text[], array[]::text[]),
  ('k:ピュ', 'k', array['pyu']::text[], array[]::text[]),
  ('k:ぴょ', 'k', array['pyo']::text[], array[]::text[]),
  ('k:ピョ', 'k', array['pyo']::text[], array[]::text[]),
  ('j:一', 'j', array['ichi']::text[], array['one']::text[]),
  ('j:二', 'j', array['ni']::text[], array['two']::text[]),
  ('j:三', 'j', array['san']::text[], array['three']::text[]),
  ('j:四', 'j', array['yon','shi']::text[], array['four']::text[]),
  ('j:五', 'j', array['go']::text[], array['five']::text[]),
  ('j:六', 'j', array['roku']::text[], array['six']::text[]),
  ('j:七', 'j', array['nana','shichi']::text[], array['seven']::text[]),
  ('j:八', 'j', array['hachi']::text[], array['eight']::text[]),
  ('j:九', 'j', array['kyuu','ku']::text[], array['nine']::text[]),
  ('j:十', 'j', array['juu']::text[], array['ten']::text[]),
  ('j:百', 'j', array['hyaku']::text[], array['hundred']::text[]),
  ('j:千', 'j', array['sen']::text[], array['thousand']::text[]),
  ('j:万', 'j', array['man']::text[], array['tenthousand']::text[]),
  ('j:今', 'j', array['ima']::text[], array['now']::text[]),
  ('j:今日', 'j', array['kyoo']::text[], array['today']::text[]),
  ('j:明日', 'j', array['ashita']::text[], array['tomorrow']::text[]),
  ('j:毎日', 'j', array['mainichi']::text[], array['everyday']::text[]),
  ('j:時', 'j', array['toki']::text[], array['time']::text[]),
  ('j:人', 'j', array['hito']::text[], array['person']::text[]),
  ('j:男', 'j', array['otoko']::text[], array['man']::text[]),
  ('j:女', 'j', array['onna']::text[], array['woman']::text[]),
  ('j:子供', 'j', array['kodomo']::text[], array['child']::text[]),
  ('j:父', 'j', array['chichi']::text[], array['father']::text[]),
  ('j:母', 'j', array['haha']::text[], array['mother']::text[]),
  ('j:兄', 'j', array['ani']::text[], array['olderbrother']::text[]),
  ('j:姉', 'j', array['ane']::text[], array['oldersister']::text[]),
  ('j:友達', 'j', array['tomodachi']::text[], array['friend']::text[]),
  ('j:先生', 'j', array['sensei']::text[], array['teacher']::text[]),
  ('j:家', 'j', array['ie']::text[], array['house','home']::text[]),
  ('j:学校', 'j', array['gakkoo']::text[], array['school']::text[]),
  ('j:会社', 'j', array['kaisha']::text[], array['company']::text[]),
  ('j:駅', 'j', array['eki']::text[], array['station']::text[]),
  ('j:店', 'j', array['mise']::text[], array['shop','store']::text[]),
  ('j:上', 'j', array['ue']::text[], array['above','up']::text[]),
  ('j:下', 'j', array['shita']::text[], array['below','under']::text[]),
  ('j:中', 'j', array['naka']::text[], array['inside']::text[]),
  ('j:外', 'j', array['soto']::text[], array['outside']::text[]),
  ('j:東', 'j', array['higashi']::text[], array['east']::text[]),
  ('j:西', 'j', array['nishi']::text[], array['west']::text[]),
  ('j:南', 'j', array['minami']::text[], array['south']::text[]),
  ('j:北', 'j', array['kita']::text[], array['north']::text[]),
  ('j:山', 'j', array['yama']::text[], array['mountain']::text[]),
  ('j:川', 'j', array['kawa']::text[], array['river']::text[]),
  ('j:水', 'j', array['mizu']::text[], array['water']::text[]),
  ('j:火', 'j', array['hi']::text[], array['fire']::text[]),
  ('j:木', 'j', array['ki']::text[], array['tree']::text[]),
  ('j:天', 'j', array['ten']::text[], array['sky','heavens']::text[]),
  ('j:雨', 'j', array['ame']::text[], array['rain']::text[]),
  ('j:車', 'j', array['kuruma']::text[], array['car']::text[]),
  ('j:電車', 'j', array['densha']::text[], array['train']::text[]),
  ('j:本', 'j', array['hon']::text[], array['book']::text[]),
  ('j:目', 'j', array['me']::text[], array['eye']::text[]),
  ('j:耳', 'j', array['mimi']::text[], array['ear']::text[]),
  ('j:口', 'j', array['kuchi']::text[], array['mouth']::text[]),
  ('j:手', 'j', array['te']::text[], array['hand']::text[]),
  ('j:足', 'j', array['ashi']::text[], array['foot','leg']::text[]),
  ('j:行く', 'j', array['iku']::text[], array['go']::text[]),
  ('j:来る', 'j', array['kuru']::text[], array['come']::text[]),
  ('j:食べる', 'j', array['taberu']::text[], array['eat']::text[]),
  ('j:飲む', 'j', array['nomu']::text[], array['drink']::text[]),
  ('j:見る', 'j', array['miru']::text[], array['see','watch']::text[]),
  ('j:聞く', 'j', array['kiku']::text[], array['listen','hear','ask']::text[]),
  ('j:話す', 'j', array['hanasu']::text[], array['speak','talk']::text[]),
  ('j:読む', 'j', array['yomu']::text[], array['read']::text[]),
  ('j:書く', 'j', array['kaku']::text[], array['write']::text[]),
  ('j:買う', 'j', array['kau']::text[], array['buy']::text[]),
  ('j:出る', 'j', array['deru']::text[], array['exit','leave']::text[]),
  ('j:入る', 'j', array['hairu']::text[], array['enter']::text[]),
  ('j:休む', 'j', array['yasumu']::text[], array['rest']::text[]),
  ('j:会う', 'j', array['au']::text[], array['meet']::text[]),
  ('j:大きい', 'j', array['ookii']::text[], array['big']::text[]),
  ('j:小さい', 'j', array['chiisai']::text[], array['small']::text[]),
  ('j:高い', 'j', array['takai']::text[], array['high','tall','expensive']::text[]),
  ('j:安い', 'j', array['yasui']::text[], array['cheap','inexpensive']::text[]),
  ('j:新しい', 'j', array['atarashii']::text[], array['new']::text[]),
  ('j:古い', 'j', array['furui']::text[], array['old']::text[]),
  ('j:長い', 'j', array['nagai']::text[], array['long']::text[]),
  ('j:早い', 'j', array['hayai']::text[], array['early','fast']::text[]),
  ('j:多い', 'j', array['ooi']::text[], array['many','lot']::text[]),
  ('j:少ない', 'j', array['sukunai']::text[], array['few','little']::text[]),
  ('hw:ねこ', 'hw', array['neko']::text[], array[]::text[]),
  ('hw:いぬ', 'hw', array['inu']::text[], array[]::text[]),
  ('hw:さかな', 'hw', array['sakana']::text[], array[]::text[]),
  ('hw:すし', 'hw', array['sushi']::text[], array[]::text[]),
  ('hw:さくら', 'hw', array['sakura']::text[], array[]::text[]),
  ('hw:やま', 'hw', array['yama']::text[], array[]::text[]),
  ('hw:かわ', 'hw', array['kawa']::text[], array[]::text[]),
  ('hw:そら', 'hw', array['sora']::text[], array[]::text[]),
  ('hw:うみ', 'hw', array['umi']::text[], array[]::text[]),
  ('hw:はな', 'hw', array['hana']::text[], array[]::text[]),
  ('hw:ほん', 'hw', array['hon']::text[], array[]::text[]),
  ('hw:みず', 'hw', array['mizu']::text[], array[]::text[]),
  ('hw:くるま', 'hw', array['kuruma']::text[], array[]::text[]),
  ('hw:でんしゃ', 'hw', array['densha']::text[], array[]::text[]),
  ('hw:がっこう', 'hw', array['gakkoo']::text[], array[]::text[]),
  ('hw:せんせい', 'hw', array['sensei']::text[], array[]::text[]),
  ('hw:ともだち', 'hw', array['tomodachi']::text[], array[]::text[]),
  ('hw:ありがとう', 'hw', array['arigatoo']::text[], array[]::text[]),
  ('hw:おはよう', 'hw', array['ohayoo']::text[], array[]::text[]),
  ('hw:つき', 'hw', array['tsuki']::text[], array[]::text[]),
  ('hw:ほし', 'hw', array['hoshi']::text[], array[]::text[]),
  ('hw:たべもの', 'hw', array['tabemono']::text[], array[]::text[]),
  ('hw:のみもの', 'hw', array['nomimono']::text[], array[]::text[]),
  ('hw:あめ', 'hw', array['ame']::text[], array[]::text[]),
  ('hw:ゆき', 'hw', array['yuki']::text[], array[]::text[]),
  ('hw:かぜ', 'hw', array['kaze']::text[], array[]::text[]),
  ('hw:ひこうき', 'hw', array['hikooki']::text[], array[]::text[]),
  ('hw:きっぷ', 'hw', array['kippu']::text[], array[]::text[]),
  ('hw:じかん', 'hw', array['jikan']::text[], array[]::text[]),
  ('hw:しんぶん', 'hw', array['shinbun']::text[], array[]::text[]),
  ('hw:りんご', 'hw', array['ringo']::text[], array[]::text[]),
  ('hw:たまご', 'hw', array['tamago']::text[], array[]::text[]),
  ('hw:ごはん', 'hw', array['gohan']::text[], array[]::text[]),
  ('hw:おちゃ', 'hw', array['ocha']::text[], array[]::text[]),
  ('hw:きょう', 'hw', array['kyoo']::text[], array[]::text[]),
  ('hw:あした', 'hw', array['ashita']::text[], array[]::text[]),
  ('hw:にほん', 'hw', array['nihon']::text[], array[]::text[]),
  ('hw:ひらがな', 'hw', array['hiragana']::text[], array[]::text[]),
  ('hw:べんきょう', 'hw', array['benkyoo']::text[], array[]::text[]),
  ('hw:えんぴつ', 'hw', array['enpitsu']::text[], array[]::text[]),
  ('hw:ちょうちょ', 'hw', array['choocho']::text[], array[]::text[]),
  ('hw:きんぎょ', 'hw', array['kingyo']::text[], array[]::text[]),
  ('hw:ゆめ', 'hw', array['yume']::text[], array[]::text[]),
  ('hw:まつり', 'hw', array['matsuri']::text[], array[]::text[]),
  ('hw:おにぎり', 'hw', array['onigiri']::text[], array[]::text[]),
  ('hw:てがみ', 'hw', array['tegami']::text[], array[]::text[]),
  ('hw:みどり', 'hw', array['midori']::text[], array[]::text[]),
  ('hw:ふじさん', 'hw', array['fujisan']::text[], array[]::text[]),
  ('hw:ぴかぴか', 'hw', array['pikapika']::text[], array[]::text[]),
  ('hw:かさ', 'hw', array['kasa']::text[], array[]::text[]),
  ('kw:コーヒー', 'kw', array['koohii']::text[], array[]::text[]),
  ('kw:テレビ', 'kw', array['terebi']::text[], array[]::text[]),
  ('kw:パン', 'kw', array['pan']::text[], array[]::text[]),
  ('kw:カメラ', 'kw', array['kamera']::text[], array[]::text[]),
  ('kw:ホテル', 'kw', array['hoteru']::text[], array[]::text[]),
  ('kw:タクシー', 'kw', array['takushii']::text[], array[]::text[]),
  ('kw:バス', 'kw', array['basu']::text[], array[]::text[]),
  ('kw:アイスクリーム', 'kw', array['aisukuriimu']::text[], array[]::text[]),
  ('kw:ケーキ', 'kw', array['keeki']::text[], array[]::text[]),
  ('kw:ピアノ', 'kw', array['piano']::text[], array[]::text[]),
  ('kw:ギター', 'kw', array['gitaa']::text[], array[]::text[]),
  ('kw:ゲーム', 'kw', array['geemu']::text[], array[]::text[]),
  ('kw:メール', 'kw', array['meeru']::text[], array[]::text[]),
  ('kw:ノート', 'kw', array['nooto']::text[], array[]::text[]),
  ('kw:ペン', 'kw', array['pen']::text[], array[]::text[]),
  ('kw:トマト', 'kw', array['tomato']::text[], array[]::text[]),
  ('kw:バナナ', 'kw', array['banana']::text[], array[]::text[]),
  ('kw:レモン', 'kw', array['remon']::text[], array[]::text[]),
  ('kw:ジュース', 'kw', array['juusu']::text[], array[]::text[]),
  ('kw:ミルク', 'kw', array['miruku']::text[], array[]::text[]),
  ('kw:チーズ', 'kw', array['chiizu']::text[], array[]::text[]),
  ('kw:ピザ', 'kw', array['piza']::text[], array[]::text[]),
  ('kw:ハンバーガー', 'kw', array['hanbaagaa']::text[], array[]::text[]),
  ('kw:サラダ', 'kw', array['sarada']::text[], array[]::text[]),
  ('kw:スープ', 'kw', array['suupu']::text[], array[]::text[]),
  ('kw:コンピューター', 'kw', array['konpyuutaa']::text[], array[]::text[]),
  ('kw:インターネット', 'kw', array['intaanetto']::text[], array[]::text[]),
  ('kw:スマホ', 'kw', array['sumaho']::text[], array[]::text[]),
  ('kw:ラジオ', 'kw', array['rajio']::text[], array[]::text[]),
  ('kw:ドア', 'kw', array['doa']::text[], array[]::text[]),
  ('kw:ベッド', 'kw', array['beddo']::text[], array[]::text[]),
  ('kw:シャツ', 'kw', array['shatsu']::text[], array[]::text[]),
  ('kw:スカート', 'kw', array['sukaato']::text[], array[]::text[]),
  ('kw:サッカー', 'kw', array['sakkaa']::text[], array[]::text[]),
  ('kw:テニス', 'kw', array['tenisu']::text[], array[]::text[]),
  ('kw:アメリカ', 'kw', array['amerika']::text[], array[]::text[]),
  ('kw:フランス', 'kw', array['furansu']::text[], array[]::text[]),
  ('kw:ロボット', 'kw', array['robotto']::text[], array[]::text[]),
  ('kw:パーティー', 'kw', array['paachii']::text[], array[]::text[]),
  ('kw:フォーク', 'kw', array['fooku']::text[], array[]::text[]),
  ('kw:チョコレート', 'kw', array['chokoreeto']::text[], array[]::text[]),
  ('kw:エレベーター', 'kw', array['erebeetaa']::text[], array[]::text[]),
  ('kw:アニメ', 'kw', array['anime']::text[], array[]::text[]),
  ('kw:カラオケ', 'kw', array['karaoke']::text[], array[]::text[]),
  ('kw:ニュース', 'kw', array['nyuusu']::text[], array[]::text[]),
  ('kw:ペンギン', 'kw', array['pengin']::text[], array[]::text[]),
  ('kw:ライオン', 'kw', array['raion']::text[], array[]::text[]),
  ('kw:ホットドッグ', 'kw', array['hottodoggu']::text[], array[]::text[]),
  ('kw:クッキー', 'kw', array['kukkii']::text[], array[]::text[]),
  ('kw:ベルト', 'kw', array['beruto']::text[], array[]::text[])
on conflict (id) do update set pool = excluded.pool, readings = excluded.readings, meanings = excluded.meanings;

-- ---------------------------------------------------------------- server-side grading
-- The browser never reports its own score. It starts a session (the server records which cards were dealt
-- and when), sends each typed answer, and the server grades it against public.items, times it with its own
-- clock, and computes correct answers, points, combo and XP itself.

create table if not exists public.play_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('cards', 'challenge')),
  mode         text not null check (mode in ('type', 'meaning', 'flip')),
  challenge_id text,
  label        text not null default '',
  items        text[] not null,
  started_at   timestamptz not null default now(),
  last_at      timestamptz not null default now(),
  answered     int not null default 0,
  hints        int not null default 0,
  score        int not null default 0,
  combo        int not null default 0,
  best_combo   int not null default 0,
  results      jsonb not null default '[]',
  finished     boolean not null default false
);
create index if not exists play_sessions_user_started on public.play_sessions (user_id, started_at);
alter table public.play_sessions enable row level security;
revoke all on public.play_sessions from public, anon, authenticated;

-- Start: check the dealt cards are real and fit the mode, then remember them.
create or replace function public.start_session(p_kind text, p_mode text, p_challenge_id text, p_label text, p_items text[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  n int := coalesce(array_length(p_items, 1), 0);
  pools text[]; max_n int; bad int; recent int; sid uuid;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if p_kind = 'cards' then
    p_challenge_id := null;
    if p_mode is null or p_mode not in ('type', 'meaning', 'flip') then raise exception 'Invalid progress data'; end if;
    pools := case when p_mode = 'meaning' then array['j'] else array['k', 'j'] end;
    max_n := 300;
  elsif p_kind = 'challenge' then
    p_mode := 'type';
    pools := case p_challenge_id when 'hiragana' then array['hw'] when 'katakana' then array['kw'] when 'kanji' then array['j']
                                 when 'daily' then array['hw', 'kw'] when 'sprint' then array['hw', 'kw'] end;
    max_n := case p_challenge_id when 'sprint' then 200 when 'daily' then 8 else 10 end;
    if pools is null then raise exception 'Invalid progress data'; end if;
  else
    raise exception 'Invalid progress data';
  end if;
  if n < 1 or n > max_n then raise exception 'Invalid progress data'; end if;
  select count(*) into bad from unnest(p_items) as x(id) left join public.items i on i.id = x.id
   where i.id is null or not (i.pool = any (pools));
  if bad > 0 then raise exception 'Invalid progress data'; end if;

  select count(*) into recent from public.play_sessions where user_id = uid and started_at > now() - interval '1 minute';
  if recent >= 20 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;
  -- Unfinished sessions older than a day are abandoned; finished ones are kept as the answer log.
  delete from public.play_sessions where user_id = uid and not finished and started_at < now() - interval '1 day';

  insert into public.play_sessions (user_id, kind, mode, challenge_id, label, items)
  values (uid, p_kind, p_mode, p_challenge_id, left(regexp_replace(coalesce(p_label, ''), '[<>]', '', 'g'), 60), p_items)
  returning id into sid;
  return sid;
end $$;

-- One answer, in order. p_answer is the typed romaji (normalized) or meaning; in flip mode 'known' / 'missed'.
-- p_ms is how long the word was on screen, used only for the speed bonus (at most 5 of 15 points).
create or replace function public.submit_answer(p_session uuid, p_index int, p_answer text, p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.play_sessions; it public.items;
  elapsed numeric; ok boolean := false; counted boolean := true; is_self boolean; pts int := 0; secs numeric; cmb int;
begin
  select * into s from public.play_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or p_index is null or p_index < 0 or p_index >= array_length(s.items, 1) then
    raise exception 'Invalid progress data';
  end if;
  -- A retry of an answer the server already has (the reply got lost): send back what was recorded.
  if p_index < s.answered then
    return (s.results -> p_index) || jsonb_build_object('score', s.score, 'combo', s.combo);
  end if;
  if s.finished or p_index > s.answered then raise exception 'Invalid progress data'; end if;
  elapsed := extract(epoch from now() - s.started_at);
  if elapsed > 10800 then raise exception 'This session expired. Please start a new one.'; end if;
  -- Sprint lasts 60 seconds on the server's clock (plus a little grace for the network).
  if s.challenge_id = 'sprint' and elapsed > 65 then
    return jsonb_build_object('ok', false, 'pts', 0, 'score', s.score, 'combo', s.combo, 'counted', false);
  end if;

  select * into it from public.items where id = s.items[p_index + 1];
  p_answer := left(coalesce(p_answer, ''), 60);
  is_self := s.mode = 'flip';
  -- Nobody answers faster than about a third of a second per card, on average since the session started.
  counted := elapsed >= (s.answered + 1) * 0.35;
  if counted then
    ok := case when is_self then p_answer = 'known'
               when s.mode = 'meaning' then p_answer <> '' and p_answer = any (it.meanings)
               else p_answer <> '' and p_answer = any (it.readings) end;
  end if;
  if ok and s.kind = 'challenge' then
    secs := greatest(coalesce(p_ms, 0), 0) / 1000.0;
    pts := case when s.challenge_id = 'sprint' then 1
                else greatest(2, 10 + least(5, greatest(0, round(5 - (secs - 3) * 0.7)))::int - s.hints * 3) end;
  end if;
  cmb := case when ok then s.combo + 1 else 0 end;

  update public.play_sessions set
    answered = answered + 1, last_at = now(), hints = 0, score = score + pts, combo = cmb, best_combo = greatest(best_combo, cmb),
    results = results || jsonb_build_array(jsonb_build_object('k', s.items[p_index + 1], 'a', p_answer, 'ok', ok, 'self', is_self, 'pts', pts, 'ms', greatest(coalesce(p_ms, 0), 0), 'at', now()))
  where id = s.id;
  return jsonb_build_object('ok', ok, 'pts', pts, 'score', s.score + pts, 'combo', cmb, 'counted', counted);
end $$;

-- A hint costs 3 points on the current word (challenges other than Time Attack).
drop function if exists public.session_hint(uuid); -- re-run safe: a later section changes the return type
create function public.session_hint(p_session uuid)
returns void language sql security definer set search_path = public as $$
  update public.play_sessions set hints = least(hints + 1, 10)
   where id = p_session and user_id = auth.uid() and not finished and kind = 'challenge' and challenge_id <> 'sprint';
$$;

-- Finish (once): totals come only from the answers the server graded.
-- Self-checked (flip) answers count toward the streak, daily goal and card mastery, but not XP or accuracy.
create or replace function public.finish_session(p_session uuid, p_day date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.play_sessions; prof public.profiles;
  st jsonb; ks jsonb; bst jsonb; r record; k text;
  total int; all_ok int; verified int; v_ok int; self_n int; dur int; p_mode text; stat_key text;
  is_perfect boolean; gain int; new_best boolean := false; recent int; today_count int;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select * into s from public.play_sessions where id = p_session and user_id = uid for update;
  if not found or s.finished then raise exception 'Invalid progress data'; end if;
  update public.play_sessions set finished = true where id = s.id;
  total := s.answered;
  if total = 0 then
    return jsonb_build_object('xp_gain', 0, 'new_best', false, 'score', 0, 'correct', 0, 'total', 0, 'best_combo', 0);
  end if;
  if p_day is null or p_day < current_date - 2 or p_day > current_date + 2 then raise exception 'Invalid date'; end if;

  select count(*) filter (where x.ok), count(*) filter (where not x.self), count(*) filter (where x.ok and not x.self), count(*) filter (where x.self)
    into all_ok, verified, v_ok, self_n
    from jsonb_to_recordset(s.results) as x(k text, ok boolean, self boolean, pts int);
  dur := least(extract(epoch from s.last_at - s.started_at) * 1000, 10800000)::int;
  p_mode := case when s.kind = 'cards' then 'flashcards' else 'challenge' end;

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Profile not found'; end if;
  select count(*) into recent from public.study_sessions where user_id = uid and created_at > now() - interval '1 minute';
  if recent >= 12 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;
  select coalesce(count, 0) into today_count from public.activity where user_id = uid and day = p_day;
  if coalesce(today_count, 0) + total > 6000 then raise exception 'Daily limit reached. See you tomorrow!'; end if;

  is_perfect := verified >= 10 and v_ok = verified and self_n = 0;
  gain := v_ok * (case when p_mode = 'challenge' then 3 else 1 end) + (case when is_perfect then 10 else 0 end);

  st := prof.stats;
  stat_key := case when p_mode = 'flashcards' then 'cards' else 'words' end;
  st := st || jsonb_build_object(
    'reviewed',    coalesce((st ->> 'reviewed')::bigint, 0) + verified,
    'correct',     coalesce((st ->> 'correct')::bigint, 0) + v_ok,
    'selfChecked', coalesce((st ->> 'selfChecked')::bigint, 0) + self_n,
    'sessions',    coalesce((st ->> 'sessions')::bigint, 0) + 1,
    'timeMs',      coalesce((st ->> 'timeMs')::bigint, 0) + dur,
    'perfect',     coalesce((st ->> 'perfect')::bigint, 0) + (case when is_perfect then 1 else 0 end),
    stat_key,      coalesce((st ->> stat_key)::bigint, 0) + total);

  ks := prof.kana_stats;
  if p_mode = 'flashcards' then
    for r in select * from jsonb_to_recordset(s.results) as x(k text, ok boolean) loop
      k := substr(r.k, strpos(r.k, ':') + 1);
      ks := ks || jsonb_build_object(k, jsonb_build_object(
        's', coalesce((ks -> k ->> 's')::int, 0) + 1,
        'c', coalesce((ks -> k ->> 'c')::int, 0) + (case when r.ok then 1 else 0 end)));
    end loop;
  end if;

  bst := prof.best;
  if s.challenge_id is not null and s.score > coalesce((bst ->> s.challenge_id)::int, 0) then
    bst := bst || jsonb_build_object(s.challenge_id, s.score);
    new_best := true;
  end if;

  update public.profiles set xp = xp + gain, stats = st, kana_stats = ks, best = bst where id = uid;
  insert into public.activity (user_id, day, count) values (uid, p_day, total)
  on conflict (user_id, day) do update set count = public.activity.count + excluded.count;
  insert into public.study_sessions (user_id, day, mode, label, challenge_id, total, correct, duration_ms, score)
  values (uid, p_day, p_mode, s.label, s.challenge_id, total, all_ok, dur, s.score);

  return jsonb_build_object('xp_gain', gain, 'new_best', new_best, 'score', s.score, 'correct', all_ok, 'total', total, 'best_combo', s.best_combo);
end $$;

-- Reset also clears any session that is still open.
drop function if exists public.reset_progress(); -- re-run safe: a later section changes the return type
create function public.reset_progress()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.profiles set xp = 0, stats = '{}', kana_stats = '{}', best = '{}' where id = auth.uid();
  delete from public.activity where user_id = auth.uid();
  delete from public.study_sessions where user_id = auth.uid();
  delete from public.play_sessions where user_id = auth.uid();
end $$;

-- The old "send me your results" endpoint is gone: remove every version of it, whatever its arguments.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'record_progress' loop
    execute 'drop function ' || f;
  end loop;
end $$;

revoke execute on function public.start_session(text, text, text, text, text[]) from public, anon;
revoke execute on function public.submit_answer(uuid, int, text, int) from public, anon;
revoke execute on function public.session_hint(uuid) from public, anon;
revoke execute on function public.finish_session(uuid, date) from public, anon;
revoke execute on function public.reset_progress() from public, anon;
grant execute on function public.start_session(text, text, text, text, text[]) to authenticated;
grant execute on function public.submit_answer(uuid, int, text, int) to authenticated;
grant execute on function public.session_hint(uuid) to authenticated;
grant execute on function public.finish_session(uuid, date) to authenticated;
grant execute on function public.reset_progress() to authenticated;

-- ================================================================ server deals the cards, real limits
-- Answer key used by the server to grade every answer. Generated by `npm run items`; do not edit by hand.
-- Safe to run again at any time (it updates existing rows).
create table if not exists public.items (
  id       text primary key,
  pool     text not null check (pool in ('k', 'j', 'hw', 'kw')),
  readings text[] not null,
  meanings text[] not null default '{}'
);
alter table public.items add column if not exists script text;
alter table public.items add column if not exists grp text;
alter table public.items add column if not exists yoon boolean not null default false;
alter table public.items add column if not exists cat text;
alter table public.items enable row level security;
revoke all on public.items from public, anon, authenticated;

insert into public.items (id, pool, readings, meanings, script, grp, yoon, cat) values
  ('k:あ', 'k', array['a']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ア', 'k', array['a']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:い', 'k', array['i']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:イ', 'k', array['i']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:う', 'k', array['u']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ウ', 'k', array['u']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:え', 'k', array['e']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:エ', 'k', array['e']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:お', 'k', array['o']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:オ', 'k', array['o']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:か', 'k', array['ka']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:カ', 'k', array['ka']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:き', 'k', array['ki']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:キ', 'k', array['ki']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:く', 'k', array['ku']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ク', 'k', array['ku']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:け', 'k', array['ke']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ケ', 'k', array['ke']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:こ', 'k', array['ko']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:コ', 'k', array['ko']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:さ', 'k', array['sa']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:サ', 'k', array['sa']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:し', 'k', array['shi']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:シ', 'k', array['shi']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:す', 'k', array['su']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ス', 'k', array['su']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:せ', 'k', array['se']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:セ', 'k', array['se']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:そ', 'k', array['so']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ソ', 'k', array['so']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:た', 'k', array['ta']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:タ', 'k', array['ta']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ち', 'k', array['chi']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:チ', 'k', array['chi']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:つ', 'k', array['tsu']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ツ', 'k', array['tsu']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:て', 'k', array['te']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:テ', 'k', array['te']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:と', 'k', array['to']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ト', 'k', array['to']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:な', 'k', array['na']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ナ', 'k', array['na']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:に', 'k', array['ni']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ニ', 'k', array['ni']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ぬ', 'k', array['nu']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ヌ', 'k', array['nu']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ね', 'k', array['ne']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ネ', 'k', array['ne']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:の', 'k', array['no']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ノ', 'k', array['no']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:は', 'k', array['ha']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ハ', 'k', array['ha']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ひ', 'k', array['hi']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ヒ', 'k', array['hi']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ふ', 'k', array['fu']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:フ', 'k', array['fu']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:へ', 'k', array['he']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ヘ', 'k', array['he']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ほ', 'k', array['ho']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ホ', 'k', array['ho']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ま', 'k', array['ma']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:マ', 'k', array['ma']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:み', 'k', array['mi']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ミ', 'k', array['mi']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:む', 'k', array['mu']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ム', 'k', array['mu']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:め', 'k', array['me']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:メ', 'k', array['me']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:も', 'k', array['mo']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:モ', 'k', array['mo']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:や', 'k', array['ya']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ヤ', 'k', array['ya']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ゆ', 'k', array['yu']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ユ', 'k', array['yu']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:よ', 'k', array['yo']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ヨ', 'k', array['yo']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ら', 'k', array['ra']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ラ', 'k', array['ra']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:り', 'k', array['ri']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:リ', 'k', array['ri']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:る', 'k', array['ru']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ル', 'k', array['ru']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:れ', 'k', array['re']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:レ', 'k', array['re']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ろ', 'k', array['ro']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ロ', 'k', array['ro']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:わ', 'k', array['wa']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ワ', 'k', array['wa']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:を', 'k', array['wo','o']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ヲ', 'k', array['wo','o']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:ん', 'k', array['n','nn']::text[], array[]::text[], 'h', 'basic', false, null),
  ('k:ン', 'k', array['n','nn']::text[], array[]::text[], 'k', 'basic', false, null),
  ('k:が', 'k', array['ga']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ガ', 'k', array['ga']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ぎ', 'k', array['gi']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ギ', 'k', array['gi']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ぐ', 'k', array['gu']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:グ', 'k', array['gu']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:げ', 'k', array['ge']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ゲ', 'k', array['ge']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ご', 'k', array['go']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ゴ', 'k', array['go']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ざ', 'k', array['za']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ザ', 'k', array['za']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:じ', 'k', array['ji']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ジ', 'k', array['ji']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ず', 'k', array['zu']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ズ', 'k', array['zu']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ぜ', 'k', array['ze']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ゼ', 'k', array['ze']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ぞ', 'k', array['zo']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ゾ', 'k', array['zo']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:だ', 'k', array['da']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ダ', 'k', array['da']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ぢ', 'k', array['ji']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ヂ', 'k', array['ji']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:づ', 'k', array['zu']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ヅ', 'k', array['zu']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:で', 'k', array['de']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:デ', 'k', array['de']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ど', 'k', array['do']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ド', 'k', array['do']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ば', 'k', array['ba']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:バ', 'k', array['ba']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:び', 'k', array['bi']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ビ', 'k', array['bi']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ぶ', 'k', array['bu']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ブ', 'k', array['bu']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:べ', 'k', array['be']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ベ', 'k', array['be']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ぼ', 'k', array['bo']::text[], array[]::text[], 'h', 'dakuten', false, null),
  ('k:ボ', 'k', array['bo']::text[], array[]::text[], 'k', 'dakuten', false, null),
  ('k:ぱ', 'k', array['pa']::text[], array[]::text[], 'h', 'handakuten', false, null),
  ('k:パ', 'k', array['pa']::text[], array[]::text[], 'k', 'handakuten', false, null),
  ('k:ぴ', 'k', array['pi']::text[], array[]::text[], 'h', 'handakuten', false, null),
  ('k:ピ', 'k', array['pi']::text[], array[]::text[], 'k', 'handakuten', false, null),
  ('k:ぷ', 'k', array['pu']::text[], array[]::text[], 'h', 'handakuten', false, null),
  ('k:プ', 'k', array['pu']::text[], array[]::text[], 'k', 'handakuten', false, null),
  ('k:ぺ', 'k', array['pe']::text[], array[]::text[], 'h', 'handakuten', false, null),
  ('k:ペ', 'k', array['pe']::text[], array[]::text[], 'k', 'handakuten', false, null),
  ('k:ぽ', 'k', array['po']::text[], array[]::text[], 'h', 'handakuten', false, null),
  ('k:ポ', 'k', array['po']::text[], array[]::text[], 'k', 'handakuten', false, null),
  ('k:きゃ', 'k', array['kya']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:キャ', 'k', array['kya']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:きゅ', 'k', array['kyu']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:キュ', 'k', array['kyu']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:きょ', 'k', array['kyo']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:キョ', 'k', array['kyo']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:しゃ', 'k', array['sha']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:シャ', 'k', array['sha']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:しゅ', 'k', array['shu']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:シュ', 'k', array['shu']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:しょ', 'k', array['sho']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ショ', 'k', array['sho']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:ちゃ', 'k', array['cha']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:チャ', 'k', array['cha']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:ちゅ', 'k', array['chu']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:チュ', 'k', array['chu']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:ちょ', 'k', array['cho']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:チョ', 'k', array['cho']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:にゃ', 'k', array['nya']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ニャ', 'k', array['nya']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:にゅ', 'k', array['nyu']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ニュ', 'k', array['nyu']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:にょ', 'k', array['nyo']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ニョ', 'k', array['nyo']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:ひゃ', 'k', array['hya']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ヒャ', 'k', array['hya']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:ひゅ', 'k', array['hyu']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ヒュ', 'k', array['hyu']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:ひょ', 'k', array['hyo']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ヒョ', 'k', array['hyo']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:みゃ', 'k', array['mya']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ミャ', 'k', array['mya']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:みゅ', 'k', array['myu']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ミュ', 'k', array['myu']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:みょ', 'k', array['myo']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:ミョ', 'k', array['myo']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:りゃ', 'k', array['rya']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:リャ', 'k', array['rya']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:りゅ', 'k', array['ryu']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:リュ', 'k', array['ryu']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:りょ', 'k', array['ryo']::text[], array[]::text[], 'h', 'basic', true, null),
  ('k:リョ', 'k', array['ryo']::text[], array[]::text[], 'k', 'basic', true, null),
  ('k:ぎゃ', 'k', array['gya']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ギャ', 'k', array['gya']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:ぎゅ', 'k', array['gyu']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ギュ', 'k', array['gyu']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:ぎょ', 'k', array['gyo']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ギョ', 'k', array['gyo']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:じゃ', 'k', array['ja']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ジャ', 'k', array['ja']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:じゅ', 'k', array['ju']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ジュ', 'k', array['ju']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:じょ', 'k', array['jo']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ジョ', 'k', array['jo']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:びゃ', 'k', array['bya']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ビャ', 'k', array['bya']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:びゅ', 'k', array['byu']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ビュ', 'k', array['byu']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:びょ', 'k', array['byo']::text[], array[]::text[], 'h', 'dakuten', true, null),
  ('k:ビョ', 'k', array['byo']::text[], array[]::text[], 'k', 'dakuten', true, null),
  ('k:ぴゃ', 'k', array['pya']::text[], array[]::text[], 'h', 'handakuten', true, null),
  ('k:ピャ', 'k', array['pya']::text[], array[]::text[], 'k', 'handakuten', true, null),
  ('k:ぴゅ', 'k', array['pyu']::text[], array[]::text[], 'h', 'handakuten', true, null),
  ('k:ピュ', 'k', array['pyu']::text[], array[]::text[], 'k', 'handakuten', true, null),
  ('k:ぴょ', 'k', array['pyo']::text[], array[]::text[], 'h', 'handakuten', true, null),
  ('k:ピョ', 'k', array['pyo']::text[], array[]::text[], 'k', 'handakuten', true, null),
  ('j:一', 'j', array['ichi']::text[], array['one']::text[], null, null, false, 'numbers'),
  ('j:二', 'j', array['ni']::text[], array['two']::text[], null, null, false, 'numbers'),
  ('j:三', 'j', array['san']::text[], array['three']::text[], null, null, false, 'numbers'),
  ('j:四', 'j', array['yon','shi']::text[], array['four']::text[], null, null, false, 'numbers'),
  ('j:五', 'j', array['go']::text[], array['five']::text[], null, null, false, 'numbers'),
  ('j:六', 'j', array['roku']::text[], array['six']::text[], null, null, false, 'numbers'),
  ('j:七', 'j', array['nana','shichi']::text[], array['seven']::text[], null, null, false, 'numbers'),
  ('j:八', 'j', array['hachi']::text[], array['eight']::text[], null, null, false, 'numbers'),
  ('j:九', 'j', array['kyuu','ku']::text[], array['nine']::text[], null, null, false, 'numbers'),
  ('j:十', 'j', array['juu']::text[], array['ten']::text[], null, null, false, 'numbers'),
  ('j:百', 'j', array['hyaku']::text[], array['hundred']::text[], null, null, false, 'numbers'),
  ('j:千', 'j', array['sen']::text[], array['thousand']::text[], null, null, false, 'numbers'),
  ('j:万', 'j', array['man']::text[], array['tenthousand']::text[], null, null, false, 'numbers'),
  ('j:今', 'j', array['ima']::text[], array['now']::text[], null, null, false, 'numbers'),
  ('j:今日', 'j', array['kyoo']::text[], array['today']::text[], null, null, false, 'numbers'),
  ('j:明日', 'j', array['ashita']::text[], array['tomorrow']::text[], null, null, false, 'numbers'),
  ('j:毎日', 'j', array['mainichi']::text[], array['everyday']::text[], null, null, false, 'numbers'),
  ('j:時', 'j', array['toki']::text[], array['time']::text[], null, null, false, 'numbers'),
  ('j:人', 'j', array['hito']::text[], array['person']::text[], null, null, false, 'people'),
  ('j:男', 'j', array['otoko']::text[], array['man']::text[], null, null, false, 'people'),
  ('j:女', 'j', array['onna']::text[], array['woman']::text[], null, null, false, 'people'),
  ('j:子供', 'j', array['kodomo']::text[], array['child']::text[], null, null, false, 'people'),
  ('j:父', 'j', array['chichi']::text[], array['father']::text[], null, null, false, 'people'),
  ('j:母', 'j', array['haha']::text[], array['mother']::text[], null, null, false, 'people'),
  ('j:兄', 'j', array['ani']::text[], array['olderbrother']::text[], null, null, false, 'people'),
  ('j:姉', 'j', array['ane']::text[], array['oldersister']::text[], null, null, false, 'people'),
  ('j:友達', 'j', array['tomodachi']::text[], array['friend']::text[], null, null, false, 'people'),
  ('j:先生', 'j', array['sensei']::text[], array['teacher']::text[], null, null, false, 'people'),
  ('j:家', 'j', array['ie']::text[], array['house','home']::text[], null, null, false, 'places'),
  ('j:学校', 'j', array['gakkoo']::text[], array['school']::text[], null, null, false, 'places'),
  ('j:会社', 'j', array['kaisha']::text[], array['company']::text[], null, null, false, 'places'),
  ('j:駅', 'j', array['eki']::text[], array['station']::text[], null, null, false, 'places'),
  ('j:店', 'j', array['mise']::text[], array['shop','store']::text[], null, null, false, 'places'),
  ('j:上', 'j', array['ue']::text[], array['above','up']::text[], null, null, false, 'places'),
  ('j:下', 'j', array['shita']::text[], array['below','under']::text[], null, null, false, 'places'),
  ('j:中', 'j', array['naka']::text[], array['inside']::text[], null, null, false, 'places'),
  ('j:外', 'j', array['soto']::text[], array['outside']::text[], null, null, false, 'places'),
  ('j:東', 'j', array['higashi']::text[], array['east']::text[], null, null, false, 'places'),
  ('j:西', 'j', array['nishi']::text[], array['west']::text[], null, null, false, 'places'),
  ('j:南', 'j', array['minami']::text[], array['south']::text[], null, null, false, 'places'),
  ('j:北', 'j', array['kita']::text[], array['north']::text[], null, null, false, 'places'),
  ('j:山', 'j', array['yama']::text[], array['mountain']::text[], null, null, false, 'nature'),
  ('j:川', 'j', array['kawa']::text[], array['river']::text[], null, null, false, 'nature'),
  ('j:水', 'j', array['mizu']::text[], array['water']::text[], null, null, false, 'nature'),
  ('j:火', 'j', array['hi']::text[], array['fire']::text[], null, null, false, 'nature'),
  ('j:木', 'j', array['ki']::text[], array['tree']::text[], null, null, false, 'nature'),
  ('j:天', 'j', array['ten']::text[], array['sky','heavens']::text[], null, null, false, 'nature'),
  ('j:雨', 'j', array['ame']::text[], array['rain']::text[], null, null, false, 'nature'),
  ('j:車', 'j', array['kuruma']::text[], array['car']::text[], null, null, false, 'nature'),
  ('j:電車', 'j', array['densha']::text[], array['train']::text[], null, null, false, 'nature'),
  ('j:本', 'j', array['hon']::text[], array['book']::text[], null, null, false, 'nature'),
  ('j:目', 'j', array['me']::text[], array['eye']::text[], null, null, false, 'nature'),
  ('j:耳', 'j', array['mimi']::text[], array['ear']::text[], null, null, false, 'nature'),
  ('j:口', 'j', array['kuchi']::text[], array['mouth']::text[], null, null, false, 'nature'),
  ('j:手', 'j', array['te']::text[], array['hand']::text[], null, null, false, 'nature'),
  ('j:足', 'j', array['ashi']::text[], array['foot','leg']::text[], null, null, false, 'nature'),
  ('j:行く', 'j', array['iku']::text[], array['go']::text[], null, null, false, 'verbs'),
  ('j:来る', 'j', array['kuru']::text[], array['come']::text[], null, null, false, 'verbs'),
  ('j:食べる', 'j', array['taberu']::text[], array['eat']::text[], null, null, false, 'verbs'),
  ('j:飲む', 'j', array['nomu']::text[], array['drink']::text[], null, null, false, 'verbs'),
  ('j:見る', 'j', array['miru']::text[], array['see','watch']::text[], null, null, false, 'verbs'),
  ('j:聞く', 'j', array['kiku']::text[], array['listen','hear','ask']::text[], null, null, false, 'verbs'),
  ('j:話す', 'j', array['hanasu']::text[], array['speak','talk']::text[], null, null, false, 'verbs'),
  ('j:読む', 'j', array['yomu']::text[], array['read']::text[], null, null, false, 'verbs'),
  ('j:書く', 'j', array['kaku']::text[], array['write']::text[], null, null, false, 'verbs'),
  ('j:買う', 'j', array['kau']::text[], array['buy']::text[], null, null, false, 'verbs'),
  ('j:出る', 'j', array['deru']::text[], array['exit','leave']::text[], null, null, false, 'verbs'),
  ('j:入る', 'j', array['hairu']::text[], array['enter']::text[], null, null, false, 'verbs'),
  ('j:休む', 'j', array['yasumu']::text[], array['rest']::text[], null, null, false, 'verbs'),
  ('j:会う', 'j', array['au']::text[], array['meet']::text[], null, null, false, 'verbs'),
  ('j:大きい', 'j', array['ookii']::text[], array['big']::text[], null, null, false, 'adjectives'),
  ('j:小さい', 'j', array['chiisai']::text[], array['small']::text[], null, null, false, 'adjectives'),
  ('j:高い', 'j', array['takai']::text[], array['high','tall','expensive']::text[], null, null, false, 'adjectives'),
  ('j:安い', 'j', array['yasui']::text[], array['cheap','inexpensive']::text[], null, null, false, 'adjectives'),
  ('j:新しい', 'j', array['atarashii']::text[], array['new']::text[], null, null, false, 'adjectives'),
  ('j:古い', 'j', array['furui']::text[], array['old']::text[], null, null, false, 'adjectives'),
  ('j:長い', 'j', array['nagai']::text[], array['long']::text[], null, null, false, 'adjectives'),
  ('j:早い', 'j', array['hayai']::text[], array['early','fast']::text[], null, null, false, 'adjectives'),
  ('j:多い', 'j', array['ooi']::text[], array['many','lot']::text[], null, null, false, 'adjectives'),
  ('j:少ない', 'j', array['sukunai']::text[], array['few','little']::text[], null, null, false, 'adjectives'),
  ('hw:ねこ', 'hw', array['neko']::text[], array[]::text[], 'h', null, false, null),
  ('hw:いぬ', 'hw', array['inu']::text[], array[]::text[], 'h', null, false, null),
  ('hw:さかな', 'hw', array['sakana']::text[], array[]::text[], 'h', null, false, null),
  ('hw:すし', 'hw', array['sushi']::text[], array[]::text[], 'h', null, false, null),
  ('hw:さくら', 'hw', array['sakura']::text[], array[]::text[], 'h', null, false, null),
  ('hw:やま', 'hw', array['yama']::text[], array[]::text[], 'h', null, false, null),
  ('hw:かわ', 'hw', array['kawa']::text[], array[]::text[], 'h', null, false, null),
  ('hw:そら', 'hw', array['sora']::text[], array[]::text[], 'h', null, false, null),
  ('hw:うみ', 'hw', array['umi']::text[], array[]::text[], 'h', null, false, null),
  ('hw:はな', 'hw', array['hana']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ほん', 'hw', array['hon']::text[], array[]::text[], 'h', null, false, null),
  ('hw:みず', 'hw', array['mizu']::text[], array[]::text[], 'h', null, false, null),
  ('hw:くるま', 'hw', array['kuruma']::text[], array[]::text[], 'h', null, false, null),
  ('hw:でんしゃ', 'hw', array['densha']::text[], array[]::text[], 'h', null, false, null),
  ('hw:がっこう', 'hw', array['gakkoo']::text[], array[]::text[], 'h', null, false, null),
  ('hw:せんせい', 'hw', array['sensei']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ともだち', 'hw', array['tomodachi']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ありがとう', 'hw', array['arigatoo']::text[], array[]::text[], 'h', null, false, null),
  ('hw:おはよう', 'hw', array['ohayoo']::text[], array[]::text[], 'h', null, false, null),
  ('hw:つき', 'hw', array['tsuki']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ほし', 'hw', array['hoshi']::text[], array[]::text[], 'h', null, false, null),
  ('hw:たべもの', 'hw', array['tabemono']::text[], array[]::text[], 'h', null, false, null),
  ('hw:のみもの', 'hw', array['nomimono']::text[], array[]::text[], 'h', null, false, null),
  ('hw:あめ', 'hw', array['ame']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ゆき', 'hw', array['yuki']::text[], array[]::text[], 'h', null, false, null),
  ('hw:かぜ', 'hw', array['kaze']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ひこうき', 'hw', array['hikooki']::text[], array[]::text[], 'h', null, false, null),
  ('hw:きっぷ', 'hw', array['kippu']::text[], array[]::text[], 'h', null, false, null),
  ('hw:じかん', 'hw', array['jikan']::text[], array[]::text[], 'h', null, false, null),
  ('hw:しんぶん', 'hw', array['shinbun']::text[], array[]::text[], 'h', null, false, null),
  ('hw:りんご', 'hw', array['ringo']::text[], array[]::text[], 'h', null, false, null),
  ('hw:たまご', 'hw', array['tamago']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ごはん', 'hw', array['gohan']::text[], array[]::text[], 'h', null, false, null),
  ('hw:おちゃ', 'hw', array['ocha']::text[], array[]::text[], 'h', null, false, null),
  ('hw:きょう', 'hw', array['kyoo']::text[], array[]::text[], 'h', null, false, null),
  ('hw:あした', 'hw', array['ashita']::text[], array[]::text[], 'h', null, false, null),
  ('hw:にほん', 'hw', array['nihon']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ひらがな', 'hw', array['hiragana']::text[], array[]::text[], 'h', null, false, null),
  ('hw:べんきょう', 'hw', array['benkyoo']::text[], array[]::text[], 'h', null, false, null),
  ('hw:えんぴつ', 'hw', array['enpitsu']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ちょうちょ', 'hw', array['choocho']::text[], array[]::text[], 'h', null, false, null),
  ('hw:きんぎょ', 'hw', array['kingyo']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ゆめ', 'hw', array['yume']::text[], array[]::text[], 'h', null, false, null),
  ('hw:まつり', 'hw', array['matsuri']::text[], array[]::text[], 'h', null, false, null),
  ('hw:おにぎり', 'hw', array['onigiri']::text[], array[]::text[], 'h', null, false, null),
  ('hw:てがみ', 'hw', array['tegami']::text[], array[]::text[], 'h', null, false, null),
  ('hw:みどり', 'hw', array['midori']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ふじさん', 'hw', array['fujisan']::text[], array[]::text[], 'h', null, false, null),
  ('hw:ぴかぴか', 'hw', array['pikapika']::text[], array[]::text[], 'h', null, false, null),
  ('hw:かさ', 'hw', array['kasa']::text[], array[]::text[], 'h', null, false, null),
  ('kw:コーヒー', 'kw', array['koohii']::text[], array[]::text[], 'k', null, false, null),
  ('kw:テレビ', 'kw', array['terebi']::text[], array[]::text[], 'k', null, false, null),
  ('kw:パン', 'kw', array['pan']::text[], array[]::text[], 'k', null, false, null),
  ('kw:カメラ', 'kw', array['kamera']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ホテル', 'kw', array['hoteru']::text[], array[]::text[], 'k', null, false, null),
  ('kw:タクシー', 'kw', array['takushii']::text[], array[]::text[], 'k', null, false, null),
  ('kw:バス', 'kw', array['basu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:アイスクリーム', 'kw', array['aisukuriimu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ケーキ', 'kw', array['keeki']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ピアノ', 'kw', array['piano']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ギター', 'kw', array['gitaa']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ゲーム', 'kw', array['geemu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:メール', 'kw', array['meeru']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ノート', 'kw', array['nooto']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ペン', 'kw', array['pen']::text[], array[]::text[], 'k', null, false, null),
  ('kw:トマト', 'kw', array['tomato']::text[], array[]::text[], 'k', null, false, null),
  ('kw:バナナ', 'kw', array['banana']::text[], array[]::text[], 'k', null, false, null),
  ('kw:レモン', 'kw', array['remon']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ジュース', 'kw', array['juusu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ミルク', 'kw', array['miruku']::text[], array[]::text[], 'k', null, false, null),
  ('kw:チーズ', 'kw', array['chiizu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ピザ', 'kw', array['piza']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ハンバーガー', 'kw', array['hanbaagaa']::text[], array[]::text[], 'k', null, false, null),
  ('kw:サラダ', 'kw', array['sarada']::text[], array[]::text[], 'k', null, false, null),
  ('kw:スープ', 'kw', array['suupu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:コンピューター', 'kw', array['konpyuutaa']::text[], array[]::text[], 'k', null, false, null),
  ('kw:インターネット', 'kw', array['intaanetto']::text[], array[]::text[], 'k', null, false, null),
  ('kw:スマホ', 'kw', array['sumaho']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ラジオ', 'kw', array['rajio']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ドア', 'kw', array['doa']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ベッド', 'kw', array['beddo']::text[], array[]::text[], 'k', null, false, null),
  ('kw:シャツ', 'kw', array['shatsu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:スカート', 'kw', array['sukaato']::text[], array[]::text[], 'k', null, false, null),
  ('kw:サッカー', 'kw', array['sakkaa']::text[], array[]::text[], 'k', null, false, null),
  ('kw:テニス', 'kw', array['tenisu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:アメリカ', 'kw', array['amerika']::text[], array[]::text[], 'k', null, false, null),
  ('kw:フランス', 'kw', array['furansu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ロボット', 'kw', array['robotto']::text[], array[]::text[], 'k', null, false, null),
  ('kw:パーティー', 'kw', array['paachii']::text[], array[]::text[], 'k', null, false, null),
  ('kw:フォーク', 'kw', array['fooku']::text[], array[]::text[], 'k', null, false, null),
  ('kw:チョコレート', 'kw', array['chokoreeto']::text[], array[]::text[], 'k', null, false, null),
  ('kw:エレベーター', 'kw', array['erebeetaa']::text[], array[]::text[], 'k', null, false, null),
  ('kw:アニメ', 'kw', array['anime']::text[], array[]::text[], 'k', null, false, null),
  ('kw:カラオケ', 'kw', array['karaoke']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ニュース', 'kw', array['nyuusu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ペンギン', 'kw', array['pengin']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ライオン', 'kw', array['raion']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ホットドッグ', 'kw', array['hottodoggu']::text[], array[]::text[], 'k', null, false, null),
  ('kw:クッキー', 'kw', array['kukkii']::text[], array[]::text[], 'k', null, false, null),
  ('kw:ベルト', 'kw', array['beruto']::text[], array[]::text[], 'k', null, false, null)
on conflict (id) do update set pool = excluded.pool, readings = excluded.readings, meanings = excluded.meanings,
  script = excluded.script, grp = excluded.grp, yoon = excluded.yoon, cat = excluded.cat;

-- Kanji topics (ids and English names) that the server can deal from.
create table if not exists public.item_cats (id text primary key, name text not null);
alter table public.item_cats enable row level security;
revoke all on public.item_cats from public, anon, authenticated;
insert into public.item_cats (id, name) values
  ('numbers', 'Numbers & Time'),
  ('people', 'People & Family'),
  ('places', 'Places & Directions'),
  ('nature', 'Nature, Objects & Body'),
  ('verbs', 'Verbs'),
  ('adjectives', 'Adjectives')
on conflict (id) do update set name = excluded.name;

alter table public.study_sessions add column if not exists xp int not null default 0;
create index if not exists study_sessions_user_created on public.study_sessions (user_id, created_at);

drop function if exists public.start_session(text, text, text, text, text[]);

create or replace function public.start_session(p_kind text, p_mode text, p_challenge_id text, p_options jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o jsonb := coalesce(p_options, '{}');
  src text := o ->> 'source';
  n int; items text[]; label text; recent int; hourly int; sid uuid;
  sc text; d boolean; hd boolean; y boolean; cats text[]; all_cats int; day date; prev public.play_sessions;
begin
  if uid is null then raise exception 'Not signed in'; end if;

  select count(*) filter (where started_at > now() - interval '1 minute'), count(*)
    into recent, hourly from public.play_sessions where user_id = uid and started_at > now() - interval '1 hour';
  if recent >= 6 or hourly >= 60 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;

  -- How many cards: 10, 20, 50 or all.
  n := case o ->> 'count' when '10' then 10 when '20' then 20 when '50' then 50 else 300 end;

  if p_kind = 'cards' then
    p_challenge_id := null;
    if p_mode is null or p_mode not in ('type', 'meaning', 'flip') then raise exception 'Invalid progress data'; end if;

    if src = 'kana' then
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      sc := o ->> 'script';
      if sc is null or sc not in ('hiragana', 'katakana', 'both') then raise exception 'Invalid progress data'; end if;
      d := coalesce((o ->> 'dakuten')::boolean, false); hd := coalesce((o ->> 'handakuten')::boolean, false); y := coalesce((o ->> 'yoon')::boolean, false);
      select array_agg(id) into items from (
        select id from public.items
         where pool = 'k'
           and ((script = 'h' and sc in ('hiragana', 'both')) or (script = 'k' and sc in ('katakana', 'both')))
           and (grp = 'basic' or (grp = 'dakuten' and d) or (grp = 'handakuten' and hd))
           and (not yoon or y)
         order by random() limit n) x;
      label := case sc when 'hiragana' then 'Hiragana' when 'katakana' then 'Katakana' else 'Hiragana + Katakana' end
            || case when d or hd or y then ' + ' || concat_ws(', ', case when d then 'Dakuten' end, case when hd then 'Handakuten' end, case when y then 'Combinations' end) else '' end;

    elsif src = 'kanji' then
      select array_agg(c.id order by c.id) into cats from public.item_cats c
       where jsonb_typeof(o -> 'cats') = 'array' and o -> 'cats' ? c.id;
      select count(*) into all_cats from public.item_cats;
      if cats is null then raise exception 'Invalid progress data'; end if;
      select array_agg(id) into items from (
        select id from public.items where pool = 'j' and cat = any (cats) order by random() limit n) x;
      label := 'N5 Kanji' || case when array_length(cats, 1) = all_cats then '' else
        ' · ' || (select string_agg(name, ', ' order by id) from public.item_cats where id = any (cats)) end;

    elsif src = 'weak' then
      -- The person's own trouble spots: up to 8 weakest kana/kanji, each twice.
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      select array_agg(id order by random()) into items from (
        select i.id from jsonb_each(coalesce((select kana_stats from public.profiles where id = uid), '{}')) e(k, v)
          join public.items i on i.id in ('k:' || e.k, 'j:' || e.k)
         where (v ->> 's')::int >= 3 and (v ->> 'c')::numeric / (v ->> 's')::int < 0.75
         order by (v ->> 'c')::numeric / (v ->> 's')::int limit 8) w, generate_series(1, 2);
      label := 'Trouble Spots Drill';

    elsif src = 'missed' then
      -- The cards answered wrong in one of the person's own finished sessions.
      begin
        select * into prev from public.play_sessions where id = (o ->> 'from')::uuid and user_id = uid and finished and kind = 'cards';
      exception when others then prev := null;
      end;
      if prev.id is null then raise exception 'Invalid progress data'; end if;
      p_mode := prev.mode;
      select array_agg(x.k order by random()) into items
        from jsonb_to_recordset(prev.results) as x(k text, ok boolean) where not x.ok;
      label := 'Missed Cards';
    else
      raise exception 'Invalid progress data';
    end if;

  elsif p_kind = 'challenge' then
    p_mode := 'type';
    if p_challenge_id = 'hiragana' then
      select array_agg(id) into items from (select id from public.items where pool = 'hw' order by random() limit 10) x;
      label := 'Hiragana Words';
    elsif p_challenge_id = 'katakana' then
      select array_agg(id) into items from (select id from public.items where pool = 'kw' order by random() limit 10) x;
      label := 'Katakana Words';
    elsif p_challenge_id = 'kanji' then
      select array_agg(id) into items from (select id from public.items where pool = 'j' order by random() limit 10) x;
      label := 'Kanji Words';
    elsif p_challenge_id = 'daily' then
      -- The same 8 words for everyone on a given day (the person's local date, within a day of the server's).
      day := current_date;
      begin
        if (o ->> 'day')::date between current_date - 1 and current_date + 1 then day := (o ->> 'day')::date; end if;
      exception when others then null;
      end;
      select array_agg(id) into items from (select id from public.items where pool in ('hw', 'kw') order by md5(day::text || id) limit 8) x;
      label := 'Daily Set';
    elsif p_challenge_id = 'sprint' then
      select array_agg(id order by random()) into items from public.items where pool in ('hw', 'kw');
      label := 'Time Attack';
    else
      raise exception 'Invalid progress data';
    end if;
  else
    raise exception 'Invalid progress data';
  end if;

  if items is null or array_length(items, 1) = 0 then raise exception 'Invalid progress data'; end if;
  delete from public.play_sessions where user_id = uid and not finished and started_at < now() - interval '1 day';
  insert into public.play_sessions (user_id, kind, mode, challenge_id, label, items)
  values (uid, p_kind, p_mode, p_challenge_id, label, items)
  returning id into sid;
  return jsonb_build_object('id', sid, 'items', to_jsonb(items), 'mode', p_mode, 'label', label);
end $$;

-- One answer, in order. Pace and the speed bonus come from the server's clock.
create or replace function public.submit_answer(p_session uuid, p_index int, p_answer text, p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.play_sessions; it public.items;
  elapsed numeric; gap numeric; pace numeric; prev_ok boolean;
  ok boolean := false; counted boolean := true; is_self boolean; pts int := 0; secs numeric; cmb int;
begin
  select * into s from public.play_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or p_index is null or p_index < 0 or p_index >= array_length(s.items, 1) then
    raise exception 'Invalid progress data';
  end if;
  -- A retry of an answer the server already has (the reply got lost): send back what was recorded.
  if p_index < s.answered then
    return (s.results -> p_index) || jsonb_build_object('score', s.score, 'combo', s.combo);
  end if;
  if s.finished or p_index > s.answered then raise exception 'Invalid progress data'; end if;
  elapsed := extract(epoch from now() - s.started_at);
  if elapsed > 10800 then raise exception 'This session expired. Please start a new one.'; end if;
  if s.challenge_id = 'sprint' and elapsed > 65 then
    return jsonb_build_object('ok', false, 'pts', 0, 'score', s.score, 'combo', s.combo, 'counted', false);
  end if;

  select * into it from public.items where id = s.items[p_index + 1];
  p_answer := left(coalesce(p_answer, ''), 60);
  is_self := s.mode = 'flip';
  -- Minimum average pace since the session started (reading the card, typing, and the app's own pause
  -- after each answer): 1.5 s per challenge word, 1 s per meaning, 0.8 s per typed card, 0.5 s per flip,
  -- with 1.5 s of slack so a quick first answer still counts.
  pace := case when s.kind = 'challenge' then 1.5 when s.mode = 'meaning' then 1.0 when s.mode = 'flip' then 0.5 else 0.8 end;
  counted := elapsed + 1.5 >= (s.answered + 1) * pace;
  if counted then
    ok := case when is_self then p_answer = 'known'
               when s.mode = 'meaning' then p_answer <> '' and p_answer = any (it.meanings)
               else p_answer <> '' and p_answer = any (it.readings) end;
  end if;
  if ok and s.kind = 'challenge' then
    -- Speed bonus timed by the server: time since the previous answer, minus the app's 1.1 s pause after a
    -- correct answer. Only after a wrong answer (when the person may linger on the solution) is the
    -- browser's own timer used, and that costs the previous word its points anyway.
    gap := extract(epoch from now() - case when s.answered = 0 then s.started_at else s.last_at end);
    prev_ok := case when s.answered = 0 then true else coalesce((s.results -> (s.answered - 1) ->> 'ok')::boolean, false) end;
    secs := case when s.answered = 0 then gap when prev_ok then gap - 1.1 else greatest(coalesce(p_ms, 0), 0) / 1000.0 end;
    pts := case when s.challenge_id = 'sprint' then 1
                else greatest(2, 10 + least(5, greatest(0, round(5 - (secs - 3) * 0.7)))::int - s.hints * 3) end;
  end if;
  cmb := case when ok then s.combo + 1 else 0 end;

  update public.play_sessions set
    answered = answered + 1, last_at = now(), hints = 0, score = score + pts, combo = cmb, best_combo = greatest(best_combo, cmb),
    results = results || jsonb_build_array(jsonb_build_object('k', s.items[p_index + 1], 'a', p_answer, 'ok', ok, 'self', is_self, 'pts', pts, 'ms', greatest(coalesce(p_ms, 0), 0), 'at', now()))
  where id = s.id;
  return jsonb_build_object('ok', ok, 'pts', pts, 'score', s.score + pts, 'combo', cmb, 'counted', counted);
end $$;

-- Finish (once). Totals come only from graded answers; at most 40 sessions an hour and 1,000 XP in 24 hours.
create or replace function public.finish_session(p_session uuid, p_day date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.play_sessions; prof public.profiles;
  st jsonb; ks jsonb; bst jsonb; r record; k text;
  total int; all_ok int; verified int; v_ok int; self_n int; dur int; p_mode text; stat_key text;
  is_perfect boolean; gain int; xp_24h int; new_best boolean := false; recent int; hourly int; today_count int;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select * into s from public.play_sessions where id = p_session and user_id = uid for update;
  if not found or s.finished then raise exception 'Invalid progress data'; end if;
  update public.play_sessions set finished = true where id = s.id;
  total := s.answered;
  if total = 0 then
    return jsonb_build_object('xp_gain', 0, 'new_best', false, 'score', 0, 'correct', 0, 'total', 0, 'best_combo', 0);
  end if;
  if p_day is null or p_day < current_date - 2 or p_day > current_date + 2 then raise exception 'Invalid date'; end if;

  select count(*) filter (where x.ok), count(*) filter (where not x.self), count(*) filter (where x.ok and not x.self), count(*) filter (where x.self)
    into all_ok, verified, v_ok, self_n
    from jsonb_to_recordset(s.results) as x(k text, ok boolean, self boolean, pts int);
  dur := least(extract(epoch from s.last_at - s.started_at) * 1000, 10800000)::int;
  p_mode := case when s.kind = 'cards' then 'flashcards' else 'challenge' end;

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Profile not found'; end if;
  select count(*) filter (where created_at > now() - interval '1 minute'), count(*) filter (where created_at > now() - interval '1 hour'),
         coalesce(sum(xp), 0)
    into recent, hourly, xp_24h from public.study_sessions where user_id = uid and created_at > now() - interval '24 hours';
  if recent >= 6 or hourly >= 40 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;
  select coalesce(count, 0) into today_count from public.activity where user_id = uid and day = p_day;
  if coalesce(today_count, 0) + total > 6000 then raise exception 'Daily limit reached. See you tomorrow!'; end if;

  is_perfect := verified >= 10 and v_ok = verified and self_n = 0;
  gain := v_ok * (case when p_mode = 'challenge' then 3 else 1 end) + (case when is_perfect then 10 else 0 end);
  gain := least(gain, greatest(0, 1000 - xp_24h));

  st := prof.stats;
  stat_key := case when p_mode = 'flashcards' then 'cards' else 'words' end;
  st := st || jsonb_build_object(
    'reviewed',    coalesce((st ->> 'reviewed')::bigint, 0) + verified,
    'correct',     coalesce((st ->> 'correct')::bigint, 0) + v_ok,
    'selfChecked', coalesce((st ->> 'selfChecked')::bigint, 0) + self_n,
    'sessions',    coalesce((st ->> 'sessions')::bigint, 0) + 1,
    'timeMs',      coalesce((st ->> 'timeMs')::bigint, 0) + dur,
    'perfect',     coalesce((st ->> 'perfect')::bigint, 0) + (case when is_perfect then 1 else 0 end),
    stat_key,      coalesce((st ->> stat_key)::bigint, 0) + total);

  ks := prof.kana_stats;
  if p_mode = 'flashcards' then
    for r in select * from jsonb_to_recordset(s.results) as x(k text, ok boolean) loop
      k := substr(r.k, strpos(r.k, ':') + 1);
      ks := ks || jsonb_build_object(k, jsonb_build_object(
        's', coalesce((ks -> k ->> 's')::int, 0) + 1,
        'c', coalesce((ks -> k ->> 'c')::int, 0) + (case when r.ok then 1 else 0 end)));
    end loop;
  end if;

  bst := prof.best;
  if s.challenge_id is not null and s.score > coalesce((bst ->> s.challenge_id)::int, 0) then
    bst := bst || jsonb_build_object(s.challenge_id, s.score);
    new_best := true;
  end if;

  update public.profiles set xp = xp + gain, stats = st, kana_stats = ks, best = bst where id = uid;
  insert into public.activity (user_id, day, count) values (uid, p_day, total)
  on conflict (user_id, day) do update set count = public.activity.count + excluded.count;
  insert into public.study_sessions (user_id, day, mode, label, challenge_id, total, correct, duration_ms, score, xp)
  values (uid, p_day, p_mode, s.label, s.challenge_id, total, all_ok, dur, s.score, gain);

  return jsonb_build_object('xp_gain', gain, 'new_best', new_best, 'score', s.score, 'correct', all_ok, 'total', total, 'best_combo', s.best_combo);
end $$;

revoke execute on function public.start_session(text, text, text, jsonb) from public, anon;
grant execute on function public.start_session(text, text, text, jsonb) to authenticated;
revoke execute on function public.submit_answer(uuid, int, text, int) from public, anon;
grant execute on function public.submit_answer(uuid, int, text, int) to authenticated;
revoke execute on function public.finish_session(uuid, date) from public, anon;
grant execute on function public.finish_session(uuid, date) to authenticated;
alter table public.profiles add column if not exists on_leaderboard boolean not null default true;
grant update (display_name, bio, daily_goal, avatar_url, on_leaderboard) on public.profiles to authenticated;
create index if not exists study_sessions_time on public.study_sessions (created_at);

create or replace function public.leaderboard(p_period text default 'week')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  res jsonb;
begin
  if uid is null then raise exception 'Please log in again.'; end if;
  if p_period is null or p_period not in ('week', 'all') then raise exception 'Unknown leaderboard period'; end if;

  with week as (
    select user_id, sum(xp)::int as pts from public.study_sessions
     where created_at > now() - interval '7 days' and xp > 0 group by user_id
  ), scores as (
    select p.id, p.username, p.display_name, p.avatar_url, p.xp as total_xp,
           case when p_period = 'all' then p.xp else coalesce(w.pts, 0) end as pts
      from public.profiles p left join week w on w.user_id = p.id
     where p.on_leaderboard
  ), ranked as (
    select *, rank() over (order by pts desc) as rnk,
           row_number() over (order by pts desc, total_xp desc, lower(username)) as rn
      from scores where pts > 0
  )
  select jsonb_build_object(
    'period', p_period,
    'players', (select count(*) from ranked),
    'top', coalesce((select jsonb_agg(jsonb_build_object(
        'rank', rnk, 'username', username, 'name', display_name, 'avatar', avatar_url,
        'xp', total_xp, 'pts', pts, 'me', id = uid) order by rn)
      from ranked where rn <= 10), '[]'::jsonb),
    'me', (select jsonb_build_object('rank', rnk, 'pts', pts) from ranked where id = uid),
    'hidden', not coalesce((select on_leaderboard from public.profiles where id = uid), true)
  ) into res;
  return res;
end $$;

revoke execute on function public.leaderboard(text) from public, anon;
grant execute on function public.leaderboard(text) to authenticated;
-- ---------------------------------------------------------------- flashcards are study-only (2026-11-30-flashcards-no-xp.sql)
create or replace function public.finish_session(p_session uuid, p_day date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.play_sessions; prof public.profiles;
  st jsonb; ks jsonb; bst jsonb; r record; k text;
  total int; all_ok int; verified int; v_ok int; self_n int; dur int; p_mode text; stat_key text;
  is_perfect boolean; gain int; xp_24h int; new_best boolean := false; recent int; hourly int; today_count int;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select * into s from public.play_sessions where id = p_session and user_id = uid for update;
  if not found or s.finished then raise exception 'Invalid progress data'; end if;
  update public.play_sessions set finished = true where id = s.id;
  total := s.answered;
  if total = 0 then
    return jsonb_build_object('xp_gain', 0, 'new_best', false, 'score', 0, 'correct', 0, 'total', 0, 'best_combo', 0);
  end if;
  if p_day is null or p_day < current_date - 2 or p_day > current_date + 2 then raise exception 'Invalid date'; end if;

  select count(*) filter (where x.ok), count(*) filter (where not x.self), count(*) filter (where x.ok and not x.self), count(*) filter (where x.self)
    into all_ok, verified, v_ok, self_n
    from jsonb_to_recordset(s.results) as x(k text, ok boolean, self boolean, pts int);
  dur := least(extract(epoch from s.last_at - s.started_at) * 1000, 10800000)::int;
  p_mode := case when s.kind = 'cards' then 'flashcards' else 'challenge' end;

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Profile not found'; end if;
  select count(*) filter (where created_at > now() - interval '1 minute'), count(*) filter (where created_at > now() - interval '1 hour'),
         coalesce(sum(xp), 0)
    into recent, hourly, xp_24h from public.study_sessions where user_id = uid and created_at > now() - interval '24 hours';
  if recent >= 6 or hourly >= 40 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;
  select coalesce(count, 0) into today_count from public.activity where user_id = uid and day = p_day;
  if coalesce(today_count, 0) + total > 6000 then raise exception 'Daily limit reached. See you tomorrow!'; end if;

  is_perfect := verified >= 10 and v_ok = verified and self_n = 0;
  -- Only reading challenges earn XP; flashcards are study-only.
  gain := case when p_mode = 'challenge' then v_ok * 3 + (case when is_perfect then 10 else 0 end) else 0 end;
  gain := least(gain, greatest(0, 1000 - xp_24h));

  st := prof.stats;
  stat_key := case when p_mode = 'flashcards' then 'cards' else 'words' end;
  st := st || jsonb_build_object(
    'reviewed',    coalesce((st ->> 'reviewed')::bigint, 0) + verified,
    'correct',     coalesce((st ->> 'correct')::bigint, 0) + v_ok,
    'selfChecked', coalesce((st ->> 'selfChecked')::bigint, 0) + self_n,
    'sessions',    coalesce((st ->> 'sessions')::bigint, 0) + 1,
    'timeMs',      coalesce((st ->> 'timeMs')::bigint, 0) + dur,
    'perfect',     coalesce((st ->> 'perfect')::bigint, 0) + (case when is_perfect then 1 else 0 end),
    stat_key,      coalesce((st ->> stat_key)::bigint, 0) + total);

  ks := prof.kana_stats;
  if p_mode = 'flashcards' then
    for r in select * from jsonb_to_recordset(s.results) as x(k text, ok boolean) loop
      k := substr(r.k, strpos(r.k, ':') + 1);
      ks := ks || jsonb_build_object(k, jsonb_build_object(
        's', coalesce((ks -> k ->> 's')::int, 0) + 1,
        'c', coalesce((ks -> k ->> 'c')::int, 0) + (case when r.ok then 1 else 0 end)));
    end loop;
  end if;

  bst := prof.best;
  if s.challenge_id is not null and s.score > coalesce((bst ->> s.challenge_id)::int, 0) then
    bst := bst || jsonb_build_object(s.challenge_id, s.score);
    new_best := true;
  end if;

  update public.profiles set xp = xp + gain, stats = st, kana_stats = ks, best = bst where id = uid;
  insert into public.activity (user_id, day, count) values (uid, p_day, total)
  on conflict (user_id, day) do update set count = public.activity.count + excluded.count;
  insert into public.study_sessions (user_id, day, mode, label, challenge_id, total, correct, duration_ms, score, xp)
  values (uid, p_day, p_mode, s.label, s.challenge_id, total, all_ok, dur, s.score, gain);

  return jsonb_build_object('xp_gain', gain, 'new_best', new_best, 'score', s.score, 'correct', all_ok, 'total', total, 'best_combo', s.best_combo);
end $$;

revoke execute on function public.finish_session(uuid, date) from public, anon;
grant execute on function public.finish_session(uuid, date) to authenticated;

-- ---------------------------------------------------------------- server decides the time (2026-12-01-server-time.sql)
create or replace function public.study_day(uid uuid, p_day date)
returns date language plpgsql stable security definer set search_path = public as $$
declare
  utc timestamp := now() at time zone 'utc';
  d date := coalesce(p_day, utc::date);
  last_day date;
begin
  if d < (utc - interval '12 hours')::date or d > (utc + interval '14 hours')::date then d := utc::date; end if;
  select max(day) into last_day from public.activity where user_id = uid;
  if last_day is not null and d < last_day then d := last_day; end if;
  return d;
end $$;
revoke execute on function public.study_day(uuid, date) from public, anon, authenticated;

create or replace function public.submit_answer(p_session uuid, p_index int, p_answer text, p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.play_sessions; it public.items;
  elapsed numeric; gap numeric; pace numeric; prev_ok boolean;
  ok boolean := false; counted boolean := true; is_self boolean; pts int := 0; secs numeric; cmb int;
begin
  select * into s from public.play_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or p_index is null or p_index < 0 or p_index >= array_length(s.items, 1) then
    raise exception 'Invalid progress data';
  end if;
  -- A retry of an answer the server already has (the reply got lost): send back what was recorded.
  if p_index < s.answered then
    return (s.results -> p_index) || jsonb_build_object('score', s.score, 'combo', s.combo);
  end if;
  if s.finished or p_index > s.answered then raise exception 'Invalid progress data'; end if;
  elapsed := extract(epoch from now() - s.started_at);
  if elapsed > 10800 then raise exception 'This session expired. Please start a new one.'; end if;
  if s.challenge_id = 'sprint' and elapsed > 65 then
    return jsonb_build_object('ok', false, 'pts', 0, 'score', s.score, 'combo', s.combo, 'counted', false);
  end if;

  select * into it from public.items where id = s.items[p_index + 1];
  p_answer := left(coalesce(p_answer, ''), 60);
  is_self := s.mode = 'flip';
  -- Minimum average pace since the session started (reading the card, typing, and the app's own pause
  -- after each answer): 1.5 s per challenge word, 1 s per meaning, 0.8 s per typed or flipped card,
  -- with 1.5 s of slack so a quick first answer still counts.
  pace := case when s.kind = 'challenge' then 1.5 when s.mode = 'meaning' then 1.0 else 0.8 end;
  counted := elapsed + 1.5 >= (s.answered + 1) * pace;
  if counted then
    ok := case when is_self then p_answer = 'known'
               when s.mode = 'meaning' then p_answer <> '' and p_answer = any (it.meanings)
               else p_answer <> '' and p_answer = any (it.readings) end;
  end if;
  if ok and s.kind = 'challenge' then
    -- Speed bonus timed only by the server: time since the previous answer, minus the app's 1.1 s pause
    -- after a correct answer. After a wrong answer the pause is unknown, so the next word gets no speed bonus.
    gap := extract(epoch from now() - case when s.answered = 0 then s.started_at else s.last_at end);
    prev_ok := case when s.answered = 0 then true else coalesce((s.results -> (s.answered - 1) ->> 'ok')::boolean, false) end;
    secs := case when s.answered = 0 then gap when prev_ok then gap - 1.1 else 1e6 end;
    pts := case when s.challenge_id = 'sprint' then 1
                else greatest(2, 10 + least(5, greatest(0, round(5 - (secs - 3) * 0.7)))::int - s.hints * 3) end;
  end if;
  cmb := case when ok then s.combo + 1 else 0 end;

  update public.play_sessions set
    answered = answered + 1, last_at = now(), hints = 0, score = score + pts, combo = cmb, best_combo = greatest(best_combo, cmb),
    results = results || jsonb_build_array(jsonb_build_object('k', s.items[p_index + 1], 'a', p_answer, 'ok', ok, 'self', is_self, 'pts', pts, 'ms', round(extract(epoch from now() - case when s.answered = 0 then s.started_at else s.last_at end) * 1000)::int, 'at', now()))
  where id = s.id;
  return jsonb_build_object('ok', ok, 'pts', pts, 'score', s.score + pts, 'combo', cmb, 'counted', counted);
end $$;

create or replace function public.finish_session(p_session uuid, p_day date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.play_sessions; prof public.profiles;
  st jsonb; ks jsonb; bst jsonb; r record; k text;
  total int; all_ok int; verified int; v_ok int; self_n int; dur int; p_mode text; stat_key text;
  is_perfect boolean; gain int; xp_24h int; new_best boolean := false; recent int; hourly int; today_count int;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select * into s from public.play_sessions where id = p_session and user_id = uid for update;
  if not found or s.finished then raise exception 'Invalid progress data'; end if;
  update public.play_sessions set finished = true where id = s.id;
  total := s.answered;
  if total = 0 then
    return jsonb_build_object('xp_gain', 0, 'new_best', false, 'score', 0, 'correct', 0, 'total', 0, 'best_combo', 0);
  end if;
  p_day := public.study_day(uid, p_day); -- never trust the browser's date

  select count(*) filter (where x.ok), count(*) filter (where not x.self), count(*) filter (where x.ok and not x.self), count(*) filter (where x.self)
    into all_ok, verified, v_ok, self_n
    from jsonb_to_recordset(s.results) as x(k text, ok boolean, self boolean, pts int);
  dur := least(extract(epoch from s.last_at - s.started_at) * 1000, 10800000)::int;
  p_mode := case when s.kind = 'cards' then 'flashcards' else 'challenge' end;

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Profile not found'; end if;
  select count(*) filter (where created_at > now() - interval '1 minute'), count(*) filter (where created_at > now() - interval '1 hour'),
         coalesce(sum(xp), 0)
    into recent, hourly, xp_24h from public.study_sessions where user_id = uid and created_at > now() - interval '24 hours';
  if recent >= 6 or hourly >= 40 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;
  select coalesce(count, 0) into today_count from public.activity where user_id = uid and day = p_day;
  if coalesce(today_count, 0) + total > 2000 then raise exception 'Daily limit reached. See you tomorrow!'; end if;

  is_perfect := verified >= 10 and v_ok = verified and self_n = 0;
  -- Only reading challenges earn XP; flashcards are study-only.
  gain := case when p_mode = 'challenge' then v_ok * 3 + (case when is_perfect then 10 else 0 end) else 0 end;
  gain := least(gain, greatest(0, 1000 - xp_24h));

  st := prof.stats;
  stat_key := case when p_mode = 'flashcards' then 'cards' else 'words' end;
  st := st || jsonb_build_object(
    'reviewed',    coalesce((st ->> 'reviewed')::bigint, 0) + verified,
    'correct',     coalesce((st ->> 'correct')::bigint, 0) + v_ok,
    'selfChecked', coalesce((st ->> 'selfChecked')::bigint, 0) + self_n,
    'sessions',    coalesce((st ->> 'sessions')::bigint, 0) + 1,
    'timeMs',      coalesce((st ->> 'timeMs')::bigint, 0) + dur,
    'perfect',     coalesce((st ->> 'perfect')::bigint, 0) + (case when is_perfect then 1 else 0 end),
    stat_key,      coalesce((st ->> stat_key)::bigint, 0) + total);

  ks := prof.kana_stats;
  if p_mode = 'flashcards' then
    for r in select * from jsonb_to_recordset(s.results) as x(k text, ok boolean) loop
      k := substr(r.k, strpos(r.k, ':') + 1);
      ks := ks || jsonb_build_object(k, jsonb_build_object(
        's', coalesce((ks -> k ->> 's')::int, 0) + 1,
        'c', coalesce((ks -> k ->> 'c')::int, 0) + (case when r.ok then 1 else 0 end)));
    end loop;
  end if;

  bst := prof.best;
  if s.challenge_id is not null and s.score > coalesce((bst ->> s.challenge_id)::int, 0) then
    bst := bst || jsonb_build_object(s.challenge_id, s.score);
    new_best := true;
  end if;

  update public.profiles set xp = xp + gain, stats = st, kana_stats = ks, best = bst where id = uid;
  insert into public.activity (user_id, day, count) values (uid, p_day, total)
  on conflict (user_id, day) do update set count = public.activity.count + excluded.count;
  insert into public.study_sessions (user_id, day, mode, label, challenge_id, total, correct, duration_ms, score, xp)
  values (uid, p_day, p_mode, s.label, s.challenge_id, total, all_ok, dur, s.score, gain);

  return jsonb_build_object('xp_gain', gain, 'new_best', new_best, 'score', s.score, 'correct', all_ok, 'total', total, 'best_combo', s.best_combo);
end $$;

revoke execute on function public.submit_answer(uuid, int, text, int) from public, anon;
grant execute on function public.submit_answer(uuid, int, text, int) to authenticated;
revoke execute on function public.finish_session(uuid, date) from public, anon;
grant execute on function public.finish_session(uuid, date) to authenticated;

-- Clean up study days that were recorded in the future (the old check allowed up to 2 days ahead).
delete from public.activity where day > ((now() at time zone 'utc') + interval '14 hours')::date;

-- ---------------------------------------------------------------- one new round per minute (2026-12-01-one-session-per-minute.sql)
create or replace function public.start_session(p_kind text, p_mode text, p_challenge_id text, p_options jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o jsonb := coalesce(p_options, '{}');
  src text := o ->> 'source';
  n int; items text[]; label text; recent int; hourly int; sid uuid; last_start timestamptz;
  sc text; d boolean; hd boolean; y boolean; cats text[]; all_cats int; day date; prev public.play_sessions;
begin
  if uid is null then raise exception 'Not signed in'; end if;

  select max(started_at), count(*)
    into last_start, hourly from public.play_sessions where user_id = uid and started_at > now() - interval '1 hour';
  if last_start > now() - interval '1 minute' then
    raise exception 'Please wait % seconds before starting a new round.', greatest(1, ceil(60 - extract(epoch from now() - last_start)))::int;
  end if;
  if hourly >= 60 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;

  -- How many cards: 10, 20, 50 or all.
  n := case o ->> 'count' when '10' then 10 when '20' then 20 when '50' then 50 else 300 end;

  if p_kind = 'cards' then
    p_challenge_id := null;
    if p_mode is null or p_mode not in ('type', 'meaning', 'flip') then raise exception 'Invalid progress data'; end if;

    if src = 'kana' then
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      sc := o ->> 'script';
      if sc is null or sc not in ('hiragana', 'katakana', 'both') then raise exception 'Invalid progress data'; end if;
      d := coalesce((o ->> 'dakuten')::boolean, false); hd := coalesce((o ->> 'handakuten')::boolean, false); y := coalesce((o ->> 'yoon')::boolean, false);
      select array_agg(id) into items from (
        select id from public.items
         where pool = 'k'
           and ((script = 'h' and sc in ('hiragana', 'both')) or (script = 'k' and sc in ('katakana', 'both')))
           and (grp = 'basic' or (grp = 'dakuten' and d) or (grp = 'handakuten' and hd))
           and (not yoon or y)
         order by random() limit n) x;
      label := case sc when 'hiragana' then 'Hiragana' when 'katakana' then 'Katakana' else 'Hiragana + Katakana' end
            || case when d or hd or y then ' + ' || concat_ws(', ', case when d then 'Dakuten' end, case when hd then 'Handakuten' end, case when y then 'Combinations' end) else '' end;

    elsif src = 'kanji' then
      select array_agg(c.id order by c.id) into cats from public.item_cats c
       where jsonb_typeof(o -> 'cats') = 'array' and o -> 'cats' ? c.id;
      select count(*) into all_cats from public.item_cats;
      if cats is null then raise exception 'Invalid progress data'; end if;
      select array_agg(id) into items from (
        select id from public.items where pool = 'j' and cat = any (cats) order by random() limit n) x;
      label := 'N5 Kanji' || case when array_length(cats, 1) = all_cats then '' else
        ' · ' || (select string_agg(name, ', ' order by id) from public.item_cats where id = any (cats)) end;

    elsif src = 'weak' then
      -- The person's own trouble spots: up to 8 weakest kana/kanji, each twice.
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      select array_agg(id order by random()) into items from (
        select i.id from jsonb_each(coalesce((select kana_stats from public.profiles where id = uid), '{}')) e(k, v)
          join public.items i on i.id in ('k:' || e.k, 'j:' || e.k)
         where (v ->> 's')::int >= 3 and (v ->> 'c')::numeric / (v ->> 's')::int < 0.75
         order by (v ->> 'c')::numeric / (v ->> 's')::int limit 8) w, generate_series(1, 2);
      label := 'Trouble Spots Drill';

    elsif src = 'missed' then
      -- The cards answered wrong in one of the person's own finished sessions.
      begin
        select * into prev from public.play_sessions where id = (o ->> 'from')::uuid and user_id = uid and finished and kind = 'cards';
      exception when others then prev := null;
      end;
      if prev.id is null then raise exception 'Invalid progress data'; end if;
      p_mode := prev.mode;
      select array_agg(x.k order by random()) into items
        from jsonb_to_recordset(prev.results) as x(k text, ok boolean) where not x.ok;
      label := 'Missed Cards';
    else
      raise exception 'Invalid progress data';
    end if;

  elsif p_kind = 'challenge' then
    p_mode := 'type';
    if p_challenge_id = 'hiragana' then
      select array_agg(id) into items from (select id from public.items where pool = 'hw' order by random() limit 10) x;
      label := 'Hiragana Words';
    elsif p_challenge_id = 'katakana' then
      select array_agg(id) into items from (select id from public.items where pool = 'kw' order by random() limit 10) x;
      label := 'Katakana Words';
    elsif p_challenge_id = 'kanji' then
      select array_agg(id) into items from (select id from public.items where pool = 'j' order by random() limit 10) x;
      label := 'Kanji Words';
    elsif p_challenge_id = 'daily' then
      -- The same 8 words for everyone on a given day (the person's local date, within a day of the server's).
      day := current_date;
      begin
        if (o ->> 'day')::date between current_date - 1 and current_date + 1 then day := (o ->> 'day')::date; end if;
      exception when others then null;
      end;
      select array_agg(id) into items from (select id from public.items where pool in ('hw', 'kw') order by md5(day::text || id) limit 8) x;
      label := 'Daily Set';
    elsif p_challenge_id = 'sprint' then
      select array_agg(id order by random()) into items from public.items where pool in ('hw', 'kw');
      label := 'Time Attack';
    else
      raise exception 'Invalid progress data';
    end if;
  else
    raise exception 'Invalid progress data';
  end if;

  if items is null or array_length(items, 1) = 0 then raise exception 'Invalid progress data'; end if;
  delete from public.play_sessions where user_id = uid and not finished and started_at < now() - interval '1 day';
  insert into public.play_sessions (user_id, kind, mode, challenge_id, label, items)
  values (uid, p_kind, p_mode, p_challenge_id, label, items)
  returning id into sid;
  return jsonb_build_object('id', sid, 'items', to_jsonb(items), 'mode', p_mode, 'label', label);
end $$;

revoke execute on function public.start_session(text, text, text, jsonb) from public, anon;
grant execute on function public.start_session(text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------- rate limit with growing lockout (2026-12-01-rate-limit-lockout.sql)
create table if not exists public.rate_limits (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  strikes      int not null default 0,
  level        int not null default 0,
  locked_until timestamptz,
  last_strike  timestamptz
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;

create or replace function public.start_session(p_kind text, p_mode text, p_challenge_id text, p_options jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o jsonb := coalesce(p_options, '{}');
  src text := o ->> 'source';
  n int; items text[]; label text; recent int; hourly int; sid uuid; last_start timestamptz; rl public.rate_limits;
  sc text; d boolean; hd boolean; y boolean; cats text[]; all_cats int; day date; prev public.play_sessions;
begin
  if uid is null then raise exception 'Not signed in'; end if;

  -- Rate limit: one new round per minute, with a lockout that grows when someone keeps trying.
  insert into public.rate_limits (user_id) values (uid) on conflict (user_id) do nothing;
  select * into rl from public.rate_limits where user_id = uid for update;
  if rl.last_strike < now() - interval '6 hours' and (rl.locked_until is null or rl.locked_until < now()) then
    rl.strikes := 0; rl.level := 0;
  end if;
  select max(started_at), count(*)
    into last_start, hourly from public.play_sessions where user_id = uid and started_at > now() - interval '1 hour';
  if rl.locked_until > now() or last_start > now() - interval '1 minute' or hourly >= 60 then
    rl.strikes := rl.strikes + 1;
    if rl.strikes >= 3 then
      rl.level := least(rl.level + 1, 5); rl.strikes := 0;
      rl.locked_until := now() + (array['5 minutes', '15 minutes', '1 hour', '3 hours', '6 hours'])[rl.level]::interval;
    elsif rl.locked_until is null or rl.locked_until < now() then
      rl.locked_until := case when hourly >= 60 then now() + interval '1 minute' else last_start + interval '1 minute' end;
    end if;
    update public.rate_limits set strikes = rl.strikes, level = rl.level, locked_until = rl.locked_until, last_strike = now() where user_id = uid;
    return jsonb_build_object('error', 'Rate limited');
  end if;

  -- How many cards: 10, 20, 50 or all.
  n := case o ->> 'count' when '10' then 10 when '20' then 20 when '50' then 50 else 300 end;

  if p_kind = 'cards' then
    p_challenge_id := null;
    if p_mode is null or p_mode not in ('type', 'meaning', 'flip') then raise exception 'Invalid progress data'; end if;

    if src = 'kana' then
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      sc := o ->> 'script';
      if sc is null or sc not in ('hiragana', 'katakana', 'both') then raise exception 'Invalid progress data'; end if;
      d := coalesce((o ->> 'dakuten')::boolean, false); hd := coalesce((o ->> 'handakuten')::boolean, false); y := coalesce((o ->> 'yoon')::boolean, false);
      select array_agg(id) into items from (
        select id from public.items
         where pool = 'k'
           and ((script = 'h' and sc in ('hiragana', 'both')) or (script = 'k' and sc in ('katakana', 'both')))
           and (grp = 'basic' or (grp = 'dakuten' and d) or (grp = 'handakuten' and hd))
           and (not yoon or y)
         order by random() limit n) x;
      label := case sc when 'hiragana' then 'Hiragana' when 'katakana' then 'Katakana' else 'Hiragana + Katakana' end
            || case when d or hd or y then ' + ' || concat_ws(', ', case when d then 'Dakuten' end, case when hd then 'Handakuten' end, case when y then 'Combinations' end) else '' end;

    elsif src = 'kanji' then
      select array_agg(c.id order by c.id) into cats from public.item_cats c
       where jsonb_typeof(o -> 'cats') = 'array' and o -> 'cats' ? c.id;
      select count(*) into all_cats from public.item_cats;
      if cats is null then raise exception 'Invalid progress data'; end if;
      select array_agg(id) into items from (
        select id from public.items where pool = 'j' and cat = any (cats) order by random() limit n) x;
      label := 'N5 Kanji' || case when array_length(cats, 1) = all_cats then '' else
        ' · ' || (select string_agg(name, ', ' order by id) from public.item_cats where id = any (cats)) end;

    elsif src = 'weak' then
      -- The person's own trouble spots: up to 8 weakest kana/kanji, each twice.
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      select array_agg(id order by random()) into items from (
        select i.id from jsonb_each(coalesce((select kana_stats from public.profiles where id = uid), '{}')) e(k, v)
          join public.items i on i.id in ('k:' || e.k, 'j:' || e.k)
         where (v ->> 's')::int >= 3 and (v ->> 'c')::numeric / (v ->> 's')::int < 0.75
         order by (v ->> 'c')::numeric / (v ->> 's')::int limit 8) w, generate_series(1, 2);
      label := 'Trouble Spots Drill';

    elsif src = 'missed' then
      -- The cards answered wrong in one of the person's own finished sessions.
      begin
        select * into prev from public.play_sessions where id = (o ->> 'from')::uuid and user_id = uid and finished and kind = 'cards';
      exception when others then prev := null;
      end;
      if prev.id is null then raise exception 'Invalid progress data'; end if;
      p_mode := prev.mode;
      select array_agg(x.k order by random()) into items
        from jsonb_to_recordset(prev.results) as x(k text, ok boolean) where not x.ok;
      label := 'Missed Cards';
    else
      raise exception 'Invalid progress data';
    end if;

  elsif p_kind = 'challenge' then
    p_mode := 'type';
    if p_challenge_id = 'hiragana' then
      select array_agg(id) into items from (select id from public.items where pool = 'hw' order by random() limit 10) x;
      label := 'Hiragana Words';
    elsif p_challenge_id = 'katakana' then
      select array_agg(id) into items from (select id from public.items where pool = 'kw' order by random() limit 10) x;
      label := 'Katakana Words';
    elsif p_challenge_id = 'kanji' then
      select array_agg(id) into items from (select id from public.items where pool = 'j' order by random() limit 10) x;
      label := 'Kanji Words';
    elsif p_challenge_id = 'daily' then
      -- The same 8 words for everyone on a given day (the person's local date, within a day of the server's).
      day := current_date;
      begin
        if (o ->> 'day')::date between current_date - 1 and current_date + 1 then day := (o ->> 'day')::date; end if;
      exception when others then null;
      end;
      select array_agg(id) into items from (select id from public.items where pool in ('hw', 'kw') order by md5(day::text || id) limit 8) x;
      label := 'Daily Set';
    elsif p_challenge_id = 'sprint' then
      select array_agg(id order by random()) into items from public.items where pool in ('hw', 'kw');
      label := 'Time Attack';
    else
      raise exception 'Invalid progress data';
    end if;
  else
    raise exception 'Invalid progress data';
  end if;

  if items is null or array_length(items, 1) = 0 then raise exception 'Invalid progress data'; end if;
  delete from public.play_sessions where user_id = uid and not finished and started_at < now() - interval '1 day';
  insert into public.play_sessions (user_id, kind, mode, challenge_id, label, items)
  values (uid, p_kind, p_mode, p_challenge_id, label, items)
  returning id into sid;
  return jsonb_build_object('id', sid, 'items', to_jsonb(items), 'mode', p_mode, 'label', label);
end $$;

revoke execute on function public.start_session(text, text, text, jsonb) from public, anon;
grant execute on function public.start_session(text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------- rate limit every action (2026-12-01-rate-limit-everything.sql)
create table if not exists public.rate_hits (
  user_id      uuid not null references auth.users (id) on delete cascade,
  bucket       text not null,
  window_start timestamptz not null default now(),
  hits         int not null default 0,
  primary key (user_id, bucket)
);
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from public, anon, authenticated;

create or replace function public.rate_ok(uid uuid, p_bucket text, per_min int)
returns boolean language plpgsql security definer set search_path = public as $$
declare rl public.rate_limits; h public.rate_hits; blocked boolean := false;
begin
  if uid is null then return true; end if;  -- the action itself refuses signed-out callers
  insert into public.rate_limits (user_id) values (uid) on conflict (user_id) do nothing;
  select * into rl from public.rate_limits where user_id = uid for update;
  if rl.last_strike < now() - interval '6 hours' and (rl.locked_until is null or rl.locked_until < now()) then
    rl.strikes := 0; rl.level := 0;
  end if;
  if rl.locked_until > now() then
    blocked := true;
  else
    insert into public.rate_hits (user_id, bucket) values (uid, p_bucket) on conflict (user_id, bucket) do nothing;
    select * into h from public.rate_hits where user_id = uid and bucket = p_bucket for update;
    if h.window_start < now() - interval '1 minute' then h.window_start := now(); h.hits := 0; end if;
    h.hits := h.hits + 1;
    update public.rate_hits set window_start = h.window_start, hits = h.hits where user_id = uid and bucket = p_bucket;
    blocked := h.hits > per_min;
  end if;
  if blocked then
    rl.strikes := rl.strikes + 1;
    if rl.strikes >= 3 then
      rl.level := least(rl.level + 1, 5); rl.strikes := 0;
      rl.locked_until := now() + (array['5 minutes', '15 minutes', '1 hour', '3 hours', '6 hours'])[rl.level]::interval;
    elsif rl.locked_until is null or rl.locked_until < now() then
      rl.locked_until := coalesce(h.window_start, now()) + interval '1 minute';
    end if;
    update public.rate_limits set strikes = rl.strikes, level = rl.level, locked_until = rl.locked_until, last_strike = now() where user_id = uid;
    return false;
  end if;
  update public.rate_limits set strikes = rl.strikes, level = rl.level where user_id = uid;
  return true;
end $$;
revoke execute on function public.rate_ok(uuid, text, int) from public, anon, authenticated;


create or replace function public.start_session(p_kind text, p_mode text, p_challenge_id text, p_options jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o jsonb := coalesce(p_options, '{}');
  src text := o ->> 'source';
  n int; items text[]; label text; recent int; hourly int; sid uuid; last_start timestamptz; rl public.rate_limits;
  sc text; d boolean; hd boolean; y boolean; cats text[]; all_cats int; day date; prev public.play_sessions;
begin
  if uid is null then raise exception 'Not signed in'; end if;

  -- Rate limit: one new round per minute (shared lockout, see rate_ok).
  if not public.rate_ok(uid, 'start', 1) then return jsonb_build_object('error', 'Rate limited'); end if;

  -- How many cards: 10, 20, 50 or all.
  n := case o ->> 'count' when '10' then 10 when '20' then 20 when '50' then 50 else 300 end;

  if p_kind = 'cards' then
    p_challenge_id := null;
    if p_mode is null or p_mode not in ('type', 'meaning', 'flip') then raise exception 'Invalid progress data'; end if;

    if src = 'kana' then
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      sc := o ->> 'script';
      if sc is null or sc not in ('hiragana', 'katakana', 'both') then raise exception 'Invalid progress data'; end if;
      d := coalesce((o ->> 'dakuten')::boolean, false); hd := coalesce((o ->> 'handakuten')::boolean, false); y := coalesce((o ->> 'yoon')::boolean, false);
      select array_agg(id) into items from (
        select id from public.items
         where pool = 'k'
           and ((script = 'h' and sc in ('hiragana', 'both')) or (script = 'k' and sc in ('katakana', 'both')))
           and (grp = 'basic' or (grp = 'dakuten' and d) or (grp = 'handakuten' and hd))
           and (not yoon or y)
         order by random() limit n) x;
      label := case sc when 'hiragana' then 'Hiragana' when 'katakana' then 'Katakana' else 'Hiragana + Katakana' end
            || case when d or hd or y then ' + ' || concat_ws(', ', case when d then 'Dakuten' end, case when hd then 'Handakuten' end, case when y then 'Combinations' end) else '' end;

    elsif src = 'kanji' then
      select array_agg(c.id order by c.id) into cats from public.item_cats c
       where jsonb_typeof(o -> 'cats') = 'array' and o -> 'cats' ? c.id;
      select count(*) into all_cats from public.item_cats;
      if cats is null then raise exception 'Invalid progress data'; end if;
      select array_agg(id) into items from (
        select id from public.items where pool = 'j' and cat = any (cats) order by random() limit n) x;
      label := 'N5 Kanji' || case when array_length(cats, 1) = all_cats then '' else
        ' · ' || (select string_agg(name, ', ' order by id) from public.item_cats where id = any (cats)) end;

    elsif src = 'weak' then
      -- The person's own trouble spots: up to 8 weakest kana/kanji, each twice.
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      select array_agg(id order by random()) into items from (
        select i.id from jsonb_each(coalesce((select kana_stats from public.profiles where id = uid), '{}')) e(k, v)
          join public.items i on i.id in ('k:' || e.k, 'j:' || e.k)
         where (v ->> 's')::int >= 3 and (v ->> 'c')::numeric / (v ->> 's')::int < 0.75
         order by (v ->> 'c')::numeric / (v ->> 's')::int limit 8) w, generate_series(1, 2);
      label := 'Trouble Spots Drill';

    elsif src = 'missed' then
      -- The cards answered wrong in one of the person's own finished sessions.
      begin
        select * into prev from public.play_sessions where id = (o ->> 'from')::uuid and user_id = uid and finished and kind = 'cards';
      exception when others then prev := null;
      end;
      if prev.id is null then raise exception 'Invalid progress data'; end if;
      p_mode := prev.mode;
      select array_agg(x.k order by random()) into items
        from jsonb_to_recordset(prev.results) as x(k text, ok boolean) where not x.ok;
      label := 'Missed Cards';
    else
      raise exception 'Invalid progress data';
    end if;

  elsif p_kind = 'challenge' then
    p_mode := 'type';
    if p_challenge_id = 'hiragana' then
      select array_agg(id) into items from (select id from public.items where pool = 'hw' order by random() limit 10) x;
      label := 'Hiragana Words';
    elsif p_challenge_id = 'katakana' then
      select array_agg(id) into items from (select id from public.items where pool = 'kw' order by random() limit 10) x;
      label := 'Katakana Words';
    elsif p_challenge_id = 'kanji' then
      select array_agg(id) into items from (select id from public.items where pool = 'j' order by random() limit 10) x;
      label := 'Kanji Words';
    elsif p_challenge_id = 'daily' then
      -- The same 8 words for everyone on a given day (the person's local date, within a day of the server's).
      day := current_date;
      begin
        if (o ->> 'day')::date between current_date - 1 and current_date + 1 then day := (o ->> 'day')::date; end if;
      exception when others then null;
      end;
      select array_agg(id) into items from (select id from public.items where pool in ('hw', 'kw') order by md5(day::text || id) limit 8) x;
      label := 'Daily Set';
    elsif p_challenge_id = 'sprint' then
      select array_agg(id order by random()) into items from public.items where pool in ('hw', 'kw');
      label := 'Time Attack';
    else
      raise exception 'Invalid progress data';
    end if;
  else
    raise exception 'Invalid progress data';
  end if;

  if items is null or array_length(items, 1) = 0 then raise exception 'Invalid progress data'; end if;
  delete from public.play_sessions where user_id = uid and not finished and started_at < now() - interval '1 day';
  insert into public.play_sessions (user_id, kind, mode, challenge_id, label, items)
  values (uid, p_kind, p_mode, p_challenge_id, label, items)
  returning id into sid;
  return jsonb_build_object('id', sid, 'items', to_jsonb(items), 'mode', p_mode, 'label', label);
end $$;

create or replace function public.submit_answer(p_session uuid, p_index int, p_answer text, p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.play_sessions; it public.items;
  elapsed numeric; gap numeric; pace numeric; prev_ok boolean;
  ok boolean := false; counted boolean := true; is_self boolean; pts int := 0; secs numeric; cmb int;
begin
  if not public.rate_ok(auth.uid(), 'answer', 100) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into s from public.play_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or p_index is null or p_index < 0 or p_index >= array_length(s.items, 1) then
    raise exception 'Invalid progress data';
  end if;
  -- A retry of an answer the server already has (the reply got lost): send back what was recorded.
  if p_index < s.answered then
    return (s.results -> p_index) || jsonb_build_object('score', s.score, 'combo', s.combo);
  end if;
  if s.finished or p_index > s.answered then raise exception 'Invalid progress data'; end if;
  elapsed := extract(epoch from now() - s.started_at);
  if elapsed > 10800 then raise exception 'This session expired. Please start a new one.'; end if;
  if s.challenge_id = 'sprint' and elapsed > 65 then
    return jsonb_build_object('ok', false, 'pts', 0, 'score', s.score, 'combo', s.combo, 'counted', false);
  end if;

  select * into it from public.items where id = s.items[p_index + 1];
  p_answer := left(coalesce(p_answer, ''), 60);
  is_self := s.mode = 'flip';
  -- Minimum average pace since the session started (reading the card, typing, and the app's own pause
  -- after each answer): 1.5 s per challenge word, 1 s per meaning, 0.8 s per typed or flipped card,
  -- with 1.5 s of slack so a quick first answer still counts.
  pace := case when s.kind = 'challenge' then 1.5 when s.mode = 'meaning' then 1.0 else 0.8 end;
  counted := elapsed + 1.5 >= (s.answered + 1) * pace;
  if counted then
    ok := case when is_self then p_answer = 'known'
               when s.mode = 'meaning' then p_answer <> '' and p_answer = any (it.meanings)
               else p_answer <> '' and p_answer = any (it.readings) end;
  end if;
  if ok and s.kind = 'challenge' then
    -- Speed bonus timed only by the server: time since the previous answer, minus the app's 1.1 s pause
    -- after a correct answer. After a wrong answer the pause is unknown, so the next word gets no speed bonus.
    gap := extract(epoch from now() - case when s.answered = 0 then s.started_at else s.last_at end);
    prev_ok := case when s.answered = 0 then true else coalesce((s.results -> (s.answered - 1) ->> 'ok')::boolean, false) end;
    secs := case when s.answered = 0 then gap when prev_ok then gap - 1.1 else 1e6 end;
    pts := case when s.challenge_id = 'sprint' then 1
                else greatest(2, 10 + least(5, greatest(0, round(5 - (secs - 3) * 0.7)))::int - s.hints * 3) end;
  end if;
  cmb := case when ok then s.combo + 1 else 0 end;

  update public.play_sessions set
    answered = answered + 1, last_at = now(), hints = 0, score = score + pts, combo = cmb, best_combo = greatest(best_combo, cmb),
    results = results || jsonb_build_array(jsonb_build_object('k', s.items[p_index + 1], 'a', p_answer, 'ok', ok, 'self', is_self, 'pts', pts, 'ms', round(extract(epoch from now() - case when s.answered = 0 then s.started_at else s.last_at end) * 1000)::int, 'at', now()))
  where id = s.id;
  return jsonb_build_object('ok', ok, 'pts', pts, 'score', s.score + pts, 'combo', cmb, 'counted', counted);
end $$;

create or replace function public.finish_session(p_session uuid, p_day date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.play_sessions; prof public.profiles;
  st jsonb; ks jsonb; bst jsonb; r record; k text;
  total int; all_ok int; verified int; v_ok int; self_n int; dur int; p_mode text; stat_key text;
  is_perfect boolean; gain int; xp_24h int; new_best boolean := false; recent int; hourly int; today_count int;
begin
  if not public.rate_ok(auth.uid(), 'finish', 3) then return jsonb_build_object('error', 'Rate limited'); end if;
  if uid is null then raise exception 'Not signed in'; end if;
  select * into s from public.play_sessions where id = p_session and user_id = uid for update;
  if not found or s.finished then raise exception 'Invalid progress data'; end if;
  update public.play_sessions set finished = true where id = s.id;
  total := s.answered;
  if total = 0 then
    return jsonb_build_object('xp_gain', 0, 'new_best', false, 'score', 0, 'correct', 0, 'total', 0, 'best_combo', 0);
  end if;
  p_day := public.study_day(uid, p_day); -- never trust the browser's date

  select count(*) filter (where x.ok), count(*) filter (where not x.self), count(*) filter (where x.ok and not x.self), count(*) filter (where x.self)
    into all_ok, verified, v_ok, self_n
    from jsonb_to_recordset(s.results) as x(k text, ok boolean, self boolean, pts int);
  dur := least(extract(epoch from s.last_at - s.started_at) * 1000, 10800000)::int;
  p_mode := case when s.kind = 'cards' then 'flashcards' else 'challenge' end;

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Profile not found'; end if;
  select count(*) filter (where created_at > now() - interval '1 minute'), count(*) filter (where created_at > now() - interval '1 hour'),
         coalesce(sum(xp), 0)
    into recent, hourly, xp_24h from public.study_sessions where user_id = uid and created_at > now() - interval '24 hours';
  if recent >= 6 or hourly >= 40 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;
  select coalesce(count, 0) into today_count from public.activity where user_id = uid and day = p_day;
  if coalesce(today_count, 0) + total > 2000 then raise exception 'Daily limit reached. See you tomorrow!'; end if;

  is_perfect := verified >= 10 and v_ok = verified and self_n = 0;
  -- Only reading challenges earn XP; flashcards are study-only.
  gain := case when p_mode = 'challenge' then v_ok * 3 + (case when is_perfect then 10 else 0 end) else 0 end;
  gain := least(gain, greatest(0, 1000 - xp_24h));

  st := prof.stats;
  stat_key := case when p_mode = 'flashcards' then 'cards' else 'words' end;
  st := st || jsonb_build_object(
    'reviewed',    coalesce((st ->> 'reviewed')::bigint, 0) + verified,
    'correct',     coalesce((st ->> 'correct')::bigint, 0) + v_ok,
    'selfChecked', coalesce((st ->> 'selfChecked')::bigint, 0) + self_n,
    'sessions',    coalesce((st ->> 'sessions')::bigint, 0) + 1,
    'timeMs',      coalesce((st ->> 'timeMs')::bigint, 0) + dur,
    'perfect',     coalesce((st ->> 'perfect')::bigint, 0) + (case when is_perfect then 1 else 0 end),
    stat_key,      coalesce((st ->> stat_key)::bigint, 0) + total);

  ks := prof.kana_stats;
  if p_mode = 'flashcards' then
    for r in select * from jsonb_to_recordset(s.results) as x(k text, ok boolean) loop
      k := substr(r.k, strpos(r.k, ':') + 1);
      ks := ks || jsonb_build_object(k, jsonb_build_object(
        's', coalesce((ks -> k ->> 's')::int, 0) + 1,
        'c', coalesce((ks -> k ->> 'c')::int, 0) + (case when r.ok then 1 else 0 end)));
    end loop;
  end if;

  bst := prof.best;
  if s.challenge_id is not null and s.score > coalesce((bst ->> s.challenge_id)::int, 0) then
    bst := bst || jsonb_build_object(s.challenge_id, s.score);
    new_best := true;
  end if;

  update public.profiles set xp = xp + gain, stats = st, kana_stats = ks, best = bst where id = uid;
  insert into public.activity (user_id, day, count) values (uid, p_day, total)
  on conflict (user_id, day) do update set count = public.activity.count + excluded.count;
  insert into public.study_sessions (user_id, day, mode, label, challenge_id, total, correct, duration_ms, score, xp)
  values (uid, p_day, p_mode, s.label, s.challenge_id, total, all_ok, dur, s.score, gain);

  return jsonb_build_object('xp_gain', gain, 'new_best', new_best, 'score', s.score, 'correct', all_ok, 'total', total, 'best_combo', s.best_combo);
end $$;

create or replace function public.leaderboard(p_period text default 'week')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  res jsonb;
begin
  if not public.rate_ok(auth.uid(), 'board', 20) then return jsonb_build_object('error', 'Rate limited'); end if;
  if uid is null then raise exception 'Please log in again.'; end if;
  if p_period is null or p_period not in ('week', 'all') then raise exception 'Unknown leaderboard period'; end if;

  with week as (
    select user_id, sum(xp)::int as pts from public.study_sessions
     where created_at > now() - interval '7 days' and xp > 0 group by user_id
  ), scores as (
    select p.id, p.username, p.display_name, p.avatar_url, p.xp as total_xp,
           case when p_period = 'all' then p.xp else coalesce(w.pts, 0) end as pts
      from public.profiles p left join week w on w.user_id = p.id
     where p.on_leaderboard
  ), ranked as (
    select *, rank() over (order by pts desc) as rnk,
           row_number() over (order by pts desc, total_xp desc, lower(username)) as rn
      from scores where pts > 0
  )
  select jsonb_build_object(
    'period', p_period,
    'players', (select count(*) from ranked),
    'top', coalesce((select jsonb_agg(jsonb_build_object(
        'rank', rnk, 'username', username, 'name', display_name, 'avatar', avatar_url,
        'xp', total_xp, 'pts', pts, 'me', id = uid) order by rn)
      from ranked where rn <= 10), '[]'::jsonb),
    'me', (select jsonb_build_object('rank', rnk, 'pts', pts) from ranked where id = uid),
    'hidden', not coalesce((select on_leaderboard from public.profiles where id = uid), true)
  ) into res;
  return res;
end $$;


-- These used to return nothing; they now return {} (or the rate-limit error), so the old versions go first.
drop function if exists public.session_hint(uuid);
create function public.session_hint(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.rate_ok(auth.uid(), 'hint', 20) then return jsonb_build_object('error', 'Rate limited'); end if;
  update public.play_sessions set hints = least(hints + 1, 10)
   where id = p_session and user_id = auth.uid() and not finished and kind = 'challenge' and challenge_id <> 'sprint';
  return '{}'::jsonb;
end $$;

drop function if exists public.reset_progress();
create function public.reset_progress()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(auth.uid(), 'account', 3) then return jsonb_build_object('error', 'Rate limited'); end if;
  update public.profiles set xp = 0, stats = '{}', kana_stats = '{}', best = '{}' where id = auth.uid();
  delete from public.activity where user_id = auth.uid();
  delete from public.study_sessions where user_id = auth.uid();
  delete from public.play_sessions where user_id = auth.uid();
  return '{}'::jsonb;
end $$;

drop function if exists public.delete_account();
create function public.delete_account()
returns jsonb language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(auth.uid(), 'account', 3) then return jsonb_build_object('error', 'Rate limited'); end if;
  delete from auth.users where id = auth.uid();
  return '{}'::jsonb;
end $$;

revoke execute on function public.start_session(text, text, text, jsonb) from public, anon;
grant execute on function public.start_session(text, text, text, jsonb) to authenticated;
revoke execute on function public.submit_answer(uuid, int, text, int) from public, anon;
grant execute on function public.submit_answer(uuid, int, text, int) to authenticated;
revoke execute on function public.finish_session(uuid, date) from public, anon;
grant execute on function public.finish_session(uuid, date) to authenticated;
revoke execute on function public.leaderboard(text) from public, anon;
grant execute on function public.leaderboard(text) to authenticated;
revoke execute on function public.session_hint(uuid) from public, anon;
grant execute on function public.session_hint(uuid) to authenticated;
revoke execute on function public.reset_progress() from public, anon;
grant execute on function public.reset_progress() to authenticated;
revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

-- ---------------------------------------------------------------- live chat (2026-12-01-live-chat.sql)
create table if not exists public.chat_messages (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  username     text not null,
  display_name text not null,
  avatar_url   text,
  body         text not null check (char_length(body) between 1 and 300),
  created_at   timestamptz not null default now()
);
create index if not exists chat_messages_time on public.chat_messages (created_at desc);
alter table public.chat_messages enable row level security;
revoke all on public.chat_messages from public, anon, authenticated;
grant select on public.chat_messages to authenticated;
drop policy if exists "signed-in players read chat" on public.chat_messages;
create policy "signed-in players read chat" on public.chat_messages for select to authenticated using (true);

create or replace function public.send_chat(p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.profiles; msg text; new_id bigint;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'chat', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  -- No control characters, collapse runs of blank lines, trim.
  msg := btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '[\x00-\x09\x0B-\x1F\x7F]', '', 'g'), '\n{3,}', E'\n\n', 'g'));
  if char_length(msg) = 0 then raise exception 'Message is empty.'; end if;
  if char_length(msg) > 300 then raise exception 'Messages can be at most 300 characters.'; end if;
  select * into pr from public.profiles where id = uid;
  if not found then raise exception 'Please log in again.'; end if;
  insert into public.chat_messages (user_id, username, display_name, avatar_url, body)
  values (uid, pr.username, pr.display_name, pr.avatar_url, msg) returning id into new_id;
  delete from public.chat_messages where created_at < now() - interval '30 days';
  return jsonb_build_object('id', new_id);
end $$;
revoke execute on function public.send_chat(text) from public, anon;
grant execute on function public.send_chat(text) to authenticated;

-- Turn on live updates for the table (Supabase Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages') then
    execute 'alter publication supabase_realtime add table public.chat_messages';
  end if;
end $$;

-- ---------------------------------------------------------------- no client date, chat cap (2026-12-01-no-client-date.sql)
-- The browser no longer sends a date. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-rate-limit-everything.sql and 2026-12-01-live-chat.sql first.
-- * finish_session(p_session) takes no p_day any more. The study day is the date the round was started
--   (play_sessions.started_at, set by the server in start_session), in the player's time zone.
-- * Each player's time zone is saved once, automatically, the first time they open the site after this.
--   After that it can't be changed from the browser, so it can't be used to move days around.
--   Until it is saved, Asia/Manila is used.
-- * Live chat keeps only the newest 50 messages (the chat shows 50), plus nothing older than 30 days.

alter table public.profiles add column if not exists time_zone text;

create or replace function public.set_time_zone(p_tz text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(auth.uid(), 'tz', 5) then return jsonb_build_object('error', 'Rate limited'); end if;
  if p_tz is null or not exists (select 1 from pg_timezone_names where name = p_tz) then return '{}'::jsonb; end if;
  update public.profiles set time_zone = p_tz where id = auth.uid() and time_zone is null; -- set once, never changed
  return '{}'::jsonb;
end $$;
revoke execute on function public.set_time_zone(text) from public, anon;
grant execute on function public.set_time_zone(text) to authenticated;

drop function if exists public.finish_session(uuid, date);
drop function if exists public.finish_session(uuid);
create function public.finish_session(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.play_sessions; prof public.profiles;
  st jsonb; ks jsonb; bst jsonb; r record; k text;
  total int; all_ok int; verified int; v_ok int; self_n int; dur int; p_mode text; stat_key text;
  p_day date; tz text; last_day date;
  is_perfect boolean; gain int; xp_24h int; new_best boolean := false; recent int; hourly int; today_count int;
begin
  if not public.rate_ok(auth.uid(), 'finish', 3) then return jsonb_build_object('error', 'Rate limited'); end if;
  if uid is null then raise exception 'Not signed in'; end if;
  select * into s from public.play_sessions where id = p_session and user_id = uid for update;
  if not found or s.finished then raise exception 'Invalid progress data'; end if;
  update public.play_sessions set finished = true where id = s.id;
  total := s.answered;
  if total = 0 then
    return jsonb_build_object('xp_gain', 0, 'new_best', false, 'score', 0, 'correct', 0, 'total', 0, 'best_combo', 0);
  end if;
  -- The study day comes only from the server: the moment start_session created this round, read in the
  -- player's saved time zone. The browser sends no date, so it can't be faked, and it can never land
  -- before the round started or before the last day already on record.
  select coalesce(time_zone, 'Asia/Manila') into tz from public.profiles where id = uid;
  p_day := (s.started_at at time zone tz)::date;
  select max(day) into last_day from public.activity where user_id = uid;
  if last_day is not null and p_day < last_day then p_day := last_day; end if;

  select count(*) filter (where x.ok), count(*) filter (where not x.self), count(*) filter (where x.ok and not x.self), count(*) filter (where x.self)
    into all_ok, verified, v_ok, self_n
    from jsonb_to_recordset(s.results) as x(k text, ok boolean, self boolean, pts int);
  dur := least(extract(epoch from s.last_at - s.started_at) * 1000, 10800000)::int;
  p_mode := case when s.kind = 'cards' then 'flashcards' else 'challenge' end;

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Profile not found'; end if;
  select count(*) filter (where created_at > now() - interval '1 minute'), count(*) filter (where created_at > now() - interval '1 hour'),
         coalesce(sum(xp), 0)
    into recent, hourly, xp_24h from public.study_sessions where user_id = uid and created_at > now() - interval '24 hours';
  if recent >= 6 or hourly >= 40 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;
  select coalesce(count, 0) into today_count from public.activity where user_id = uid and day = p_day;
  if coalesce(today_count, 0) + total > 2000 then raise exception 'Daily limit reached. See you tomorrow!'; end if;

  is_perfect := verified >= 10 and v_ok = verified and self_n = 0;
  -- Only reading challenges earn XP; flashcards are study-only.
  gain := case when p_mode = 'challenge' then v_ok * 3 + (case when is_perfect then 10 else 0 end) else 0 end;
  gain := least(gain, greatest(0, 1000 - xp_24h));

  st := prof.stats;
  stat_key := case when p_mode = 'flashcards' then 'cards' else 'words' end;
  st := st || jsonb_build_object(
    'reviewed',    coalesce((st ->> 'reviewed')::bigint, 0) + verified,
    'correct',     coalesce((st ->> 'correct')::bigint, 0) + v_ok,
    'selfChecked', coalesce((st ->> 'selfChecked')::bigint, 0) + self_n,
    'sessions',    coalesce((st ->> 'sessions')::bigint, 0) + 1,
    'timeMs',      coalesce((st ->> 'timeMs')::bigint, 0) + dur,
    'perfect',     coalesce((st ->> 'perfect')::bigint, 0) + (case when is_perfect then 1 else 0 end),
    stat_key,      coalesce((st ->> stat_key)::bigint, 0) + total);

  ks := prof.kana_stats;
  if p_mode = 'flashcards' then
    for r in select * from jsonb_to_recordset(s.results) as x(k text, ok boolean) loop
      k := substr(r.k, strpos(r.k, ':') + 1);
      ks := ks || jsonb_build_object(k, jsonb_build_object(
        's', coalesce((ks -> k ->> 's')::int, 0) + 1,
        'c', coalesce((ks -> k ->> 'c')::int, 0) + (case when r.ok then 1 else 0 end)));
    end loop;
  end if;

  bst := prof.best;
  if s.challenge_id is not null and s.score > coalesce((bst ->> s.challenge_id)::int, 0) then
    bst := bst || jsonb_build_object(s.challenge_id, s.score);
    new_best := true;
  end if;

  update public.profiles set xp = xp + gain, stats = st, kana_stats = ks, best = bst where id = uid;
  insert into public.activity (user_id, day, count) values (uid, p_day, total)
  on conflict (user_id, day) do update set count = public.activity.count + excluded.count;
  insert into public.study_sessions (user_id, day, mode, label, challenge_id, total, correct, duration_ms, score, xp)
  values (uid, p_day, p_mode, s.label, s.challenge_id, total, all_ok, dur, s.score, gain);

  return jsonb_build_object('xp_gain', gain, 'new_best', new_best, 'score', s.score, 'correct', all_ok, 'total', total, 'best_combo', s.best_combo);
end $$;
revoke execute on function public.finish_session(uuid) from public, anon;
grant execute on function public.finish_session(uuid) to authenticated;
drop function if exists public.study_day(uuid, date);

-- Live chat: keep only the newest 50 messages so the free tier never fills up.
create or replace function public.send_chat(p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.profiles; msg text; new_id bigint;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'chat', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  -- No control characters, collapse runs of blank lines, trim.
  msg := btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '[\x00-\x09\x0B-\x1F\x7F]', '', 'g'), '\n{3,}', E'\n\n', 'g'));
  if char_length(msg) = 0 then raise exception 'Message is empty.'; end if;
  if char_length(msg) > 300 then raise exception 'Messages can be at most 300 characters.'; end if;
  select * into pr from public.profiles where id = uid;
  if not found then raise exception 'Please log in again.'; end if;
  insert into public.chat_messages (user_id, username, display_name, avatar_url, body)
  values (uid, pr.username, pr.display_name, pr.avatar_url, msg) returning id into new_id;
  delete from public.chat_messages where created_at < now() - interval '30 days';
  delete from public.chat_messages where id < (select min(id) from (select id from public.chat_messages order by id desc limit 50) t);
  return jsonb_build_object('id', new_id);
end $$;
revoke execute on function public.send_chat(text) from public, anon;
grant execute on function public.send_chat(text) to authenticated;

-- Trim what is already there.
delete from public.chat_messages where id < (select min(id) from (select id from public.chat_messages order by id desc limit 50) t);

-- ---------------------------------------------------------------- chat reactions and replies (2026-12-01-chat-reactions-replies.sql)
-- Live chat reactions and replies. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-live-chat.sql and 2026-12-01-no-client-date.sql first.
-- * Reactions: a fixed set of six (👍 ❤️ 😂 😮 😢 🎉). Each player can add each one once per message;
--   tapping it again takes it back. Only through toggle_reaction(), 30 a minute, same "Rate limited" lockout.
-- * Replies: send_chat(p_body, p_reply_to). The message being replied to must still exist; its name and the
--   start of its text are copied onto the reply, so the quote still shows after the original is trimmed away.
-- * Both are pushed live over the Realtime WebSocket. Reactions are deleted along with their message
--   when the chat trims down to the newest 50.

alter table public.chat_messages add column if not exists reply_to   bigint;
alter table public.chat_messages add column if not exists reply_name text;
alter table public.chat_messages add column if not exists reply_body text;

create table if not exists public.chat_reactions (
  message_id bigint not null references public.chat_messages (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  emoji      text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🎉')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
alter table public.chat_reactions enable row level security;
alter table public.chat_reactions replica identity full; -- so a removed reaction reaches everyone live
revoke all on public.chat_reactions from public, anon, authenticated;
grant select on public.chat_reactions to authenticated;
drop policy if exists "signed-in players read reactions" on public.chat_reactions;
create policy "signed-in players read reactions" on public.chat_reactions for select to authenticated using (true);

drop function if exists public.send_chat(text);
create or replace function public.send_chat(p_body text, p_reply_to bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.profiles; msg text; new_id bigint; target public.chat_messages;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'chat', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  -- No control characters, collapse runs of blank lines, trim.
  msg := btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '[\x00-\x09\x0B-\x1F\x7F]', '', 'g'), '\n{3,}', E'\n\n', 'g'));
  if char_length(msg) = 0 then raise exception 'Message is empty.'; end if;
  if char_length(msg) > 300 then raise exception 'Messages can be at most 300 characters.'; end if;
  if p_reply_to is not null then
    select * into target from public.chat_messages where id = p_reply_to;
    if not found then raise exception 'That message is no longer available.'; end if;
  end if;
  select * into pr from public.profiles where id = uid;
  if not found then raise exception 'Please log in again.'; end if;
  insert into public.chat_messages (user_id, username, display_name, avatar_url, body, reply_to, reply_name, reply_body)
  values (uid, pr.username, pr.display_name, pr.avatar_url, msg, target.id, target.display_name, left(target.body, 100))
  returning id into new_id;
  -- Keep only the newest 50 messages (their reactions go with them).
  delete from public.chat_messages where created_at < now() - interval '30 days';
  delete from public.chat_messages where id < (select min(id) from (select id from public.chat_messages order by id desc limit 50) t);
  return jsonb_build_object('id', new_id);
end $$;
revoke execute on function public.send_chat(text, bigint) from public, anon;
grant execute on function public.send_chat(text, bigint) to authenticated;

create or replace function public.toggle_reaction(p_message bigint, p_emoji text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'react', 30) then return jsonb_build_object('error', 'Rate limited'); end if;
  if p_emoji is null or p_emoji not in ('👍', '❤️', '😂', '😮', '😢', '🎉') then raise exception 'Unknown reaction'; end if;
  if not exists (select 1 from public.chat_messages where id = p_message) then raise exception 'That message is no longer available.'; end if;
  delete from public.chat_reactions where message_id = p_message and user_id = uid and emoji = p_emoji;
  if found then return jsonb_build_object('on', false); end if;
  insert into public.chat_reactions (message_id, user_id, emoji) values (p_message, uid, p_emoji);
  return jsonb_build_object('on', true);
end $$;
revoke execute on function public.toggle_reaction(bigint, text) from public, anon;
grant execute on function public.toggle_reaction(bigint, text) to authenticated;

-- Push reactions live too (Supabase Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_reactions') then
    execute 'alter publication supabase_realtime add table public.chat_reactions';
  end if;
end $$;

-- ---------------------------------------------------------------- who reacted (2026-12-01-chat-reaction-names.sql)
-- Show who reacted in the live chat. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-chat-reactions-replies.sql first.
-- Each reaction now keeps the reactor's display name (set by the server), so the chat can show "You, Kenji".

alter table public.chat_reactions add column if not exists display_name text;
update public.chat_reactions r set display_name = p.display_name from public.profiles p where p.id = r.user_id and r.display_name is null;

create or replace function public.toggle_reaction(p_message bigint, p_emoji text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'react', 30) then return jsonb_build_object('error', 'Rate limited'); end if;
  if p_emoji is null or p_emoji not in ('👍', '❤️', '😂', '😮', '😢', '🎉') then raise exception 'Unknown reaction'; end if;
  if not exists (select 1 from public.chat_messages where id = p_message) then raise exception 'That message is no longer available.'; end if;
  delete from public.chat_reactions where message_id = p_message and user_id = uid and emoji = p_emoji;
  if found then return jsonb_build_object('on', false); end if;
  insert into public.chat_reactions (message_id, user_id, emoji, display_name)
  select p_message, uid, p_emoji, display_name from public.profiles where id = uid;
  return jsonb_build_object('on', true);
end $$;
revoke execute on function public.toggle_reaction(bigint, text) from public, anon;
grant execute on function public.toggle_reaction(bigint, text) to authenticated;

-- ---------------------------------------------------------------- leaderboard can record its rate limit (2026-12-01-fix-leaderboard.sql)
-- Fix: "The leaderboard could not be loaded". Run once in the Supabase SQL Editor (safe to re-run).
-- The leaderboard was marked STABLE, so Supabase runs it in a read-only transaction. Since the rate limit
-- was added it has to record each call, and that write was refused. Marking it VOLATILE allows the write.
alter function public.leaderboard(text) volatile;

-- ---------------------------------------------------------------- gentler rate limit (2026-12-01-gentler-rate-limit.sql)
-- Gentler rate limit for real players. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-rate-limit-everything.sql first.
-- * Starting rounds: 3 per minute (was 1).
-- * Going over a limit only blocks THAT action until its minute is up. Everything else keeps working.
-- * Only repeated abuse locks the whole account: 5 refused tries (rapid re-taps within 10 seconds count once)
--   lock everything for 5 min, then 15 min, 30 min, and at most 1 hour.
-- * The leaderboard is never blocked by a lockout (it only reads).
-- * Strikes are forgiven after 1 quiet hour (was 6).
-- * Everyone's current lockouts are cleared at the end of this file.

create or replace function public.rate_ok(uid uuid, p_bucket text, per_min int)
returns boolean language plpgsql security definer set search_path = public as $$
declare rl public.rate_limits; h public.rate_hits; blocked boolean := false;
begin
  if uid is null then return true; end if;  -- the action itself refuses signed-out callers
  insert into public.rate_limits (user_id) values (uid) on conflict (user_id) do nothing;
  select * into rl from public.rate_limits where user_id = uid for update;
  if (rl.last_strike is null or rl.last_strike < now() - interval '1 hour') and (rl.locked_until is null or rl.locked_until < now()) then
    rl.strikes := 0; rl.level := 0;
  end if;
  if rl.locked_until > now() and p_bucket <> 'board' then
    blocked := true;  -- account lockout from repeated abuse
  else
    insert into public.rate_hits (user_id, bucket) values (uid, p_bucket) on conflict (user_id, bucket) do nothing;
    select * into h from public.rate_hits where user_id = uid and bucket = p_bucket for update;
    if h.window_start < now() - interval '1 minute' then h.window_start := now(); h.hits := 0; end if;
    if h.hits < per_min then
      h.hits := h.hits + 1;
      update public.rate_hits set window_start = h.window_start, hits = h.hits where user_id = uid and bucket = p_bucket;
    else
      blocked := true;  -- over this action's limit: only this action waits for its minute to end
    end if;
  end if;
  if blocked then
    if rl.last_strike is null or rl.last_strike < now() - interval '10 seconds' then
      rl.strikes := rl.strikes + 1;
      if rl.strikes >= 5 then
        rl.level := least(rl.level + 1, 4); rl.strikes := 0;
        rl.locked_until := now() + (array['5 minutes', '15 minutes', '30 minutes', '1 hour'])[rl.level]::interval;
      end if;
      update public.rate_limits set strikes = rl.strikes, level = rl.level, locked_until = rl.locked_until, last_strike = now() where user_id = uid;
    end if;
    return false;
  end if;
  update public.rate_limits set strikes = rl.strikes, level = rl.level where user_id = uid;
  return true;
end $$;
revoke execute on function public.rate_ok(uuid, text, int) from public, anon, authenticated;

create or replace function public.start_session(p_kind text, p_mode text, p_challenge_id text, p_options jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o jsonb := coalesce(p_options, '{}');
  src text := o ->> 'source';
  n int; items text[]; label text; recent int; hourly int; sid uuid; last_start timestamptz; rl public.rate_limits;
  sc text; d boolean; hd boolean; y boolean; cats text[]; all_cats int; day date; prev public.play_sessions;
begin
  if uid is null then raise exception 'Not signed in'; end if;

  -- Rate limit: three new rounds per minute (see rate_ok).
  if not public.rate_ok(uid, 'start', 3) then return jsonb_build_object('error', 'Rate limited'); end if;

  -- How many cards: 10, 20, 50 or all.
  n := case o ->> 'count' when '10' then 10 when '20' then 20 when '50' then 50 else 300 end;

  if p_kind = 'cards' then
    p_challenge_id := null;
    if p_mode is null or p_mode not in ('type', 'meaning', 'flip') then raise exception 'Invalid progress data'; end if;

    if src = 'kana' then
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      sc := o ->> 'script';
      if sc is null or sc not in ('hiragana', 'katakana', 'both') then raise exception 'Invalid progress data'; end if;
      d := coalesce((o ->> 'dakuten')::boolean, false); hd := coalesce((o ->> 'handakuten')::boolean, false); y := coalesce((o ->> 'yoon')::boolean, false);
      select array_agg(id) into items from (
        select id from public.items
         where pool = 'k'
           and ((script = 'h' and sc in ('hiragana', 'both')) or (script = 'k' and sc in ('katakana', 'both')))
           and (grp = 'basic' or (grp = 'dakuten' and d) or (grp = 'handakuten' and hd))
           and (not yoon or y)
         order by random() limit n) x;
      label := case sc when 'hiragana' then 'Hiragana' when 'katakana' then 'Katakana' else 'Hiragana + Katakana' end
            || case when d or hd or y then ' + ' || concat_ws(', ', case when d then 'Dakuten' end, case when hd then 'Handakuten' end, case when y then 'Combinations' end) else '' end;

    elsif src = 'kanji' then
      select array_agg(c.id order by c.id) into cats from public.item_cats c
       where jsonb_typeof(o -> 'cats') = 'array' and o -> 'cats' ? c.id;
      select count(*) into all_cats from public.item_cats;
      if cats is null then raise exception 'Invalid progress data'; end if;
      select array_agg(id) into items from (
        select id from public.items where pool = 'j' and cat = any (cats) order by random() limit n) x;
      label := 'N5 Kanji' || case when array_length(cats, 1) = all_cats then '' else
        ' · ' || (select string_agg(name, ', ' order by id) from public.item_cats where id = any (cats)) end;

    elsif src = 'weak' then
      -- The person's own trouble spots: up to 8 weakest kana/kanji, each twice.
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      select array_agg(id order by random()) into items from (
        select i.id from jsonb_each(coalesce((select kana_stats from public.profiles where id = uid), '{}')) e(k, v)
          join public.items i on i.id in ('k:' || e.k, 'j:' || e.k)
         where (v ->> 's')::int >= 3 and (v ->> 'c')::numeric / (v ->> 's')::int < 0.75
         order by (v ->> 'c')::numeric / (v ->> 's')::int limit 8) w, generate_series(1, 2);
      label := 'Trouble Spots Drill';

    elsif src = 'missed' then
      -- The cards answered wrong in one of the person's own finished sessions.
      begin
        select * into prev from public.play_sessions where id = (o ->> 'from')::uuid and user_id = uid and finished and kind = 'cards';
      exception when others then prev := null;
      end;
      if prev.id is null then raise exception 'Invalid progress data'; end if;
      p_mode := prev.mode;
      select array_agg(x.k order by random()) into items
        from jsonb_to_recordset(prev.results) as x(k text, ok boolean) where not x.ok;
      label := 'Missed Cards';
    else
      raise exception 'Invalid progress data';
    end if;

  elsif p_kind = 'challenge' then
    p_mode := 'type';
    if p_challenge_id = 'hiragana' then
      select array_agg(id) into items from (select id from public.items where pool = 'hw' order by random() limit 10) x;
      label := 'Hiragana Words';
    elsif p_challenge_id = 'katakana' then
      select array_agg(id) into items from (select id from public.items where pool = 'kw' order by random() limit 10) x;
      label := 'Katakana Words';
    elsif p_challenge_id = 'kanji' then
      select array_agg(id) into items from (select id from public.items where pool = 'j' order by random() limit 10) x;
      label := 'Kanji Words';
    elsif p_challenge_id = 'daily' then
      -- The same 8 words for everyone on a given day (the person's local date, within a day of the server's).
      day := current_date;
      begin
        if (o ->> 'day')::date between current_date - 1 and current_date + 1 then day := (o ->> 'day')::date; end if;
      exception when others then null;
      end;
      select array_agg(id) into items from (select id from public.items where pool in ('hw', 'kw') order by md5(day::text || id) limit 8) x;
      label := 'Daily Set';
    elsif p_challenge_id = 'sprint' then
      select array_agg(id order by random()) into items from public.items where pool in ('hw', 'kw');
      label := 'Time Attack';
    else
      raise exception 'Invalid progress data';
    end if;
  else
    raise exception 'Invalid progress data';
  end if;

  if items is null or array_length(items, 1) = 0 then raise exception 'Invalid progress data'; end if;
  delete from public.play_sessions where user_id = uid and not finished and started_at < now() - interval '1 day';
  insert into public.play_sessions (user_id, kind, mode, challenge_id, label, items)
  values (uid, p_kind, p_mode, p_challenge_id, label, items)
  returning id into sid;
  return jsonb_build_object('id', sid, 'items', to_jsonb(items), 'mode', p_mode, 'label', label);
end $$;

-- Clear everyone's current lockouts and counters.
delete from public.rate_hits;
delete from public.rate_limits;

-- ---------------------------------------------------------------- color theme (2026-12-01-color-theme.sql)
-- Save each player's color theme. Run once in the Supabase SQL Editor (safe to re-run).
-- Sakura is the default. Players can only pick one of the five themes, and only for their own profile.

alter table public.profiles add column if not exists palette text not null default 'sakura';
alter table public.profiles drop constraint if exists profiles_palette_check;
alter table public.profiles add constraint profiles_palette_check check (palette in ('sakura', 'shu', 'ai', 'matcha', 'classic'));
grant update (display_name, bio, daily_goal, avatar_url, on_leaderboard, palette) on public.profiles to authenticated;

-- ---------------------------------------------------------------- classic is the default theme (2026-12-01-classic-default.sql)
-- Make Classic (orange) the default color theme. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-color-theme.sql first.
-- An empty theme now means "not picked yet", which shows Classic. Everyone who still has the old
-- automatic Sakura value is moved to "not picked", so they get Classic too.

alter table public.profiles alter column palette drop not null;
alter table public.profiles alter column palette set default null;
update public.profiles set palette = null where palette = 'sakura';

-- ---------------------------------------------------------------- first sign-in welcome (2026-12-01-first-login.sql)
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
