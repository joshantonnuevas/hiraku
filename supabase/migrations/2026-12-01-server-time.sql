-- The server decides the time: no more faked study dates or answer timers. Run once in the Supabase SQL Editor (safe to re-run).
-- 1) Study days: the day the app sends must be today somewhere on Earth right now (UTC-12 to UTC+14),
--    and can never be earlier than a day already recorded. So past days (streaks, heatmap) can't be filled in.
-- 2) Answer timing: the browser's timer (p_ms) is ignored. Speed points use only the server clock.
-- 3) Flip cards need the same minimum pace as typed cards (0.8 s per card).
-- 4) At most 2,000 reviews per day (was 6,000), so review counts can't be blown up by spamming.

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
