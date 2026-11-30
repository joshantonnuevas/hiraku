-- Flashcards are for studying only: they no longer give XP, so they can't be spammed for the leaderboard.
-- They still count as reviews toward the daily goal, the streak, mastery and stats.
-- XP (and the leaderboard) now comes only from the Reading Challenges. Safe to re-run.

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
