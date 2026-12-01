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
