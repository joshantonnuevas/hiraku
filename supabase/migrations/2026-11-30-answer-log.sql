-- Follow-up to 2026-11-30-server-grading.sql. Run once in the Supabase SQL Editor (safe to run again).
-- 1) Removes every remaining version of record_progress, whatever its arguments.
-- 2) Stores every answer (what was typed, the result, think time and server time) in play_sessions.results,
--    and keeps finished sessions as a permanent answer log.

-- The old "send me your results" endpoint is gone: remove every version of it, whatever its arguments.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'record_progress' loop
    execute 'drop function ' || f;
  end loop;
end $$;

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
