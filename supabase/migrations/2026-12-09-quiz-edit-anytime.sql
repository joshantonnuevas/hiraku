-- Edit a quiz any time, even after students have started or handed it in.
-- Run once in the Supabase SQL Editor (safe to re-run). Needs 2026-12-09-quiz-deadlines.sql first.
--
-- Questions sent with their id are updated, questions without an id are added, and questions left out are deleted.
-- What happens to answers already handed in:
--   * Deleted question: its answer and points are removed from every score.
--   * New question: students who already handed in get 0 for it (they never saw it).
--   * Multiple choice with a new correct answer or new choices: graded again automatically.
--     A picked choice that no longer exists counts as no answer.
--   * Changed from multiple choice to open-ended: the picked choice is kept as text and waits for the teacher.
--   * Changed from open-ended to multiple choice: the written answer cannot be a choice, so it counts as no answer.
--   * Only the points changed: full marks stay full marks at the new value; other marks are capped at the new maximum.
--   * Only the wording changed: marks stay as they are.
-- Scores and totals are recalculated, and an attempt goes back to "To Grade" if it has an answer without points.

create or replace function public.quiz_save(p_quiz uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.quiz_caller('teacher'); qid uuid := p_quiz; q jsonb; i int := 0; n int;
  v_title text := trim(coalesce(p_data ->> 'title', '')); descr text := trim(coalesce(p_data ->> 'description', ''));
  tl int; ca timestamptz; v_kind text; v_prompt text; v_choices jsonb; v_answer text; pts int; keep uuid[] := '{}';
  old public.quiz_questions; nid uuid; a public.quiz_attempts; regrade boolean; v jsonb; locked boolean := false;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  if v_title = '' then return jsonb_build_object('error', 'Give the quiz a title.'); end if;
  if char_length(v_title) > 120 then return jsonb_build_object('error', 'The title can be at most 120 characters.'); end if;
  if char_length(descr) > 500 then return jsonb_build_object('error', 'The description can be at most 500 characters.'); end if;
  if nullif(p_data ->> 'timeLimit', '') is not null then
    if (p_data ->> 'timeLimit') !~ '^\d{1,3}$' or (p_data ->> 'timeLimit')::int not between 1 and 300 then
      return jsonb_build_object('error', 'The time limit must be 1 to 300 minutes.'); end if;
    tl := (p_data ->> 'timeLimit')::int;
  end if;
  if nullif(p_data ->> 'closesAt', '') is not null then
    begin ca := (p_data ->> 'closesAt')::timestamptz;
    exception when others then return jsonb_build_object('error', 'The deadline is not a valid date and time.'); end;
    if ca > now() + interval '2 years' then return jsonb_build_object('error', 'The deadline must be within 2 years.'); end if;
  end if;
  if jsonb_typeof(p_data -> 'questions') is distinct from 'array' or jsonb_array_length(p_data -> 'questions') = 0 then
    return jsonb_build_object('error', 'Add at least one question.'); end if;
  if jsonb_array_length(p_data -> 'questions') > 200 then return jsonb_build_object('error', 'A quiz can have at most 200 questions.'); end if;

  if qid is not null then
    if not exists (select 1 from public.quizzes where id = qid and teacher_id = uid for update) then return jsonb_build_object('error', 'Quiz not found.'); end if;
    update public.quizzes set title = v_title, description = descr, time_limit = tl, closes_at = ca, updated_at = now() where id = qid;
    locked := exists (select 1 from public.quiz_attempts where quiz_id = qid);
  else
    if (select count(*) from public.quizzes where teacher_id = uid) >= 200 then return jsonb_build_object('error', 'You can keep at most 200 quizzes. Delete an old one first.'); end if;
    insert into public.quizzes (teacher_id, title, description, time_limit, closes_at) values (uid, v_title, descr, tl, ca) returning id into qid;
  end if;

  -- Free the positions so questions can be reordered without clashing.
  update public.quiz_questions set position = -position - 1000 where quiz_id = qid;

  for q in select * from jsonb_array_elements(p_data -> 'questions') loop
    i := i + 1;
    v_kind := q ->> 'kind'; v_prompt := trim(coalesce(q ->> 'prompt', '')); v_answer := trim(coalesce(q ->> 'answer', ''));
    if v_kind not in ('mc', 'open') then raise exception 'Question %: choose Multiple Choice or Open-Ended.', i; end if;
    if v_prompt = '' or char_length(v_prompt) > 2000 then raise exception 'Question %: the question must be 1 to 2000 characters.', i; end if;
    if coalesce(q ->> 'points', '1') !~ '^\d{1,3}$' or coalesce(q ->> 'points', '1')::int not between 1 and 100 then raise exception 'Question %: points must be 1 to 100.', i; end if;
    pts := coalesce(q ->> 'points', '1')::int;
    if v_kind = 'mc' then
      if jsonb_typeof(q -> 'choices') is distinct from 'array' then raise exception 'Question %: add the choices.', i; end if;
      select coalesce(jsonb_agg(trim(c) order by o), '[]'::jsonb) into v_choices from jsonb_array_elements_text(q -> 'choices') with ordinality as x(c, o);
      n := jsonb_array_length(v_choices);
      if n < 2 or n > 6 then raise exception 'Question %: give 2 to 6 choices.', i; end if;
      if exists (select 1 from jsonb_array_elements_text(v_choices) c where c = '' or char_length(c) > 500) then raise exception 'Question %: every choice needs text (up to 500 characters).', i; end if;
      if v_answer !~ '^\d$' or v_answer::int >= n then raise exception 'Question %: pick the correct choice.', i; end if;
    else
      v_choices := '[]'::jsonb;
      if char_length(v_answer) > 2000 then raise exception 'Question %: the model answer can be at most 2000 characters.', i; end if;
    end if;

    old := null;
    if coalesce(q ->> 'id', '') ~ '^[0-9a-fA-F-]{36}$' then
      select * into old from public.quiz_questions where id = (q ->> 'id')::uuid and quiz_id = qid;
    end if;

    if old.id is null then
      insert into public.quiz_questions (quiz_id, position, kind, prompt, choices, answer, points) values (qid, i, v_kind, v_prompt, v_choices, v_answer, pts) returning id into nid;
      -- Students who already handed in never saw it.
      update public.quiz_attempts set marks = marks || jsonb_build_object(nid::text, 0) where quiz_id = qid and status <> 'started';
    else
      nid := old.id;
      update public.quiz_questions set position = i, kind = v_kind, prompt = v_prompt, choices = v_choices,
        answer = v_answer, points = pts where id = nid;
      regrade := old.kind <> v_kind or (v_kind = 'mc' and (old.answer <> v_answer or old.choices <> v_choices));
      for a in select * from public.quiz_attempts where quiz_id = qid and status <> 'started' for update loop
        v := a.answers -> nid::text;
        if old.kind = 'mc' and v_kind = 'open' then
          -- Keep what they picked as text for the teacher to grade.
          if v is not null and jsonb_typeof(v) = 'number' and (v #>> '{}')::int < jsonb_array_length(old.choices) then
            a.answers := jsonb_set(a.answers, array[nid::text], to_jsonb(chr(65 + (v #>> '{}')::int) || '. ' || (old.choices ->> (v #>> '{}')::int)));
            a.marks := a.marks - nid::text;
          else
            a.answers := a.answers - nid::text; a.marks := jsonb_set(a.marks, array[nid::text], '0');
          end if;
        elsif old.kind = 'open' and v_kind = 'mc' then
          a.answers := a.answers - nid::text; a.marks := jsonb_set(a.marks, array[nid::text], '0');
        elsif regrade then
          if v is not null and jsonb_typeof(v) = 'number' and (v #>> '{}')::int < n then
            a.marks := jsonb_set(a.marks, array[nid::text], to_jsonb(case when (v #>> '{}') = v_answer then pts else 0 end));
          else
            a.answers := a.answers - nid::text; a.marks := jsonb_set(a.marks, array[nid::text], '0');
          end if;
        elsif old.points <> pts and a.marks ? nid::text then
          a.marks := jsonb_set(a.marks, array[nid::text],
            to_jsonb(case when (a.marks ->> nid::text)::int >= old.points then pts else least((a.marks ->> nid::text)::int, pts) end));
        else
          continue;
        end if;
        update public.quiz_attempts set answers = a.answers, marks = a.marks where id = a.id;
      end loop;
    end if;
    keep := keep || nid;
  end loop;

  -- Questions left out are deleted, with their answers and points.
  update public.quiz_attempts qa set
    answers = (select coalesce(jsonb_object_agg(k, qa.answers -> k), '{}'::jsonb) from jsonb_object_keys(qa.answers) k where k::uuid = any(keep)),
    marks = (select coalesce(jsonb_object_agg(k, qa.marks -> k), '{}'::jsonb) from jsonb_object_keys(qa.marks) k where k::uuid = any(keep))
   where quiz_id = qid;
  delete from public.quiz_questions where quiz_id = qid and not (id = any(keep));

  -- Recalculate every score.
  update public.quiz_attempts set
    max_score = (select coalesce(sum(points), 0) from public.quiz_questions where quiz_id = qid),
    score = coalesce(public.quiz_total(quiz_id, marks), 0),
    status = case when status = 'started' then 'started' when public.quiz_total(quiz_id, marks) is null then 'submitted' else 'graded' end,
    graded_at = case when status = 'started' then graded_at when public.quiz_total(quiz_id, marks) is null then null else coalesce(graded_at, now()) end
   where quiz_id = qid;
  return jsonb_build_object('id', qid, 'locked', locked);
end $$;
revoke execute on function public.quiz_save(uuid, jsonb) from public, anon;
grant execute on function public.quiz_save(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
