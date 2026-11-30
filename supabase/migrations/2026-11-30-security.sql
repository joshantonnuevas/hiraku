-- Hiraku security update (2026-11-30).
-- Run once: Supabase Dashboard → SQL Editor → New query → paste this whole file → Run.
-- Safe to run more than once. It does not delete or change anyone's existing progress.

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

-- 3) Stricter progress recording: realistic timing, known challenges, valid kana/kanji keys,
--    a per-minute session limit and a daily cap, so stats and XP can't be pumped up by scripts.
create or replace function public.record_progress(
  p_day date, p_mode text, p_label text, p_challenge_id text,
  p_total int, p_correct int, p_duration_ms int, p_score int, p_results jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  prof public.profiles;
  st jsonb; ks jsonb; bst jsonb; r jsonb; k text;
  is_perfect boolean; gain int; new_best boolean := false;
  stat_key text; last_at timestamptz; recent int; today_count int;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if p_total is null or p_correct is null or p_total < 1 or p_total > 300 or p_correct < 0 or p_correct > p_total then
    raise exception 'Invalid progress data';
  end if;
  if p_day is null or p_day < current_date - 2 or p_day > current_date + 2 then raise exception 'Invalid date'; end if;
  p_mode := case when p_mode = 'challenge' then 'challenge' else 'flashcards' end;
  p_duration_ms := least(greatest(coalesce(p_duration_ms, 0), 0), 10800000);
  -- Nobody answers faster than a quarter of a second per card.
  if p_duration_ms < p_total * 250 then raise exception 'Invalid progress data'; end if;

  p_challenge_id := nullif(coalesce(p_challenge_id, ''), '');
  if p_challenge_id is not null and p_challenge_id not in ('hiragana', 'katakana', 'sprint', 'daily', 'kanji') then
    raise exception 'Invalid progress data';
  end if;
  if p_mode = 'flashcards' then p_challenge_id := null; end if;
  p_score := greatest(coalesce(p_score, 0), 0);
  p_score := least(p_score, case when p_challenge_id = 'sprint' then p_correct else p_correct * 15 end);

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Profile not found'; end if;

  -- A session can't have lasted longer than the time since the previous one was saved,
  -- and at most 12 sessions a minute / 6000 reviews a day are accepted.
  select max(created_at), count(*) filter (where created_at > now() - interval '1 minute')
    into last_at, recent from public.study_sessions where user_id = uid and created_at > now() - interval '1 day';
  if recent >= 12 then raise exception 'Too many sessions. Please wait a minute and try again.'; end if;
  if last_at is not null and now() - last_at < make_interval(secs => p_duration_ms / 2000.0) then
    raise exception 'Invalid progress data';
  end if;
  select coalesce(count, 0) into today_count from public.activity where user_id = uid and day = p_day;
  if coalesce(today_count, 0) + p_total > 6000 then raise exception 'Daily limit reached. See you tomorrow!'; end if;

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
    for r in select value from jsonb_array_elements(p_results) limit p_total loop
      continue when jsonb_typeof(r) <> 'object';
      k := r ->> 'k';
      -- Only real kana / kanji (1–4 characters) are tracked.
      continue when k is null or k !~ '^[ぁ-ゖァ-ヺー一-龯々]{1,4}$';
      ks := ks || jsonb_build_object(k, jsonb_build_object(
        's', coalesce((ks -> k ->> 's')::int, 0) + 1,
        'c', coalesce((ks -> k ->> 'c')::int, 0) + (case when (r ->> 'ok') = 'true' then 1 else 0 end)));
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
  values (uid, p_day, p_mode, left(regexp_replace(coalesce(p_label, ''), '[<>]', '', 'g'), 60), p_challenge_id, p_total, p_correct, p_duration_ms, p_score);

  return jsonb_build_object('xp_gain', gain, 'new_best', new_best);
end $$;

-- 4) Username check: reject junk input early.
create or replace function public.username_available(name text)
returns boolean language sql stable security definer set search_path = public as $$
  select case when name is null or name !~ '^[A-Za-z0-9_]{3,20}$' then false
         else not exists (select 1 from public.profiles where lower(username) = lower(name)) end;
$$;

-- 5) Lock down who can call what. The trigger function is never callable directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.record_progress(date, text, text, text, int, int, int, int, jsonb) from public, anon;
revoke execute on function public.reset_progress() from public, anon;
revoke execute on function public.delete_account() from public, anon;
grant execute on function public.record_progress(date, text, text, text, int, int, int, int, jsonb) to authenticated;
grant execute on function public.reset_progress() to authenticated;
grant execute on function public.delete_account() to authenticated;
grant execute on function public.username_available(text) to anon, authenticated;
