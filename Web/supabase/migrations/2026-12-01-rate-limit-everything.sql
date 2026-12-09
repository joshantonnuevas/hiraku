-- Rate limit EVERY server action, with the same growing lockout. Run once in the Supabase SQL Editor (safe to re-run).
-- Run 2026-12-01-rate-limit-lockout.sql first.
-- Per signed-in player, per minute:
--   start a round 1 · answers 100 · hints 20 · finish a round 3 · leaderboard 20 · reset/delete account 3
-- Going over any limit (or trying anything while locked) says "Rate limited" with no countdown.
-- Every 3 tries while limited makes the lockout longer: 5 min, 15 min, 1 hour, 3 hours, then 6 hours.
-- The lockout covers every action, not just the one that tripped it. After 6 quiet hours it resets.
-- Refusals are returned as {"error": "Rate limited"} rather than raised, so the strike is saved.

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
