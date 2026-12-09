-- Quiz deadlines and changing points after a quiz has started.
-- Run once in the Supabase SQL Editor (safe to re-run). Needs 2026-12-09-teacher-quizzes.sql and 2026-12-09-admin-role.sql first.
--
-- * Teachers can set a deadline (date and time). After it, nobody can start the quiz, and anyone still answering
--   is handed in automatically by the app; answers that reach the server more than 2 minutes late are flagged Late.
-- * Points per question can still change after students have started. Scores are updated: full marks stay full
--   marks at the new value, other marks are capped at the new maximum.

alter table public.quizzes add column if not exists closes_at timestamptz;

create or replace function public.quiz_list()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r text;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select role into r from public.profiles where id = uid;
  if r = 'teacher' then
    return jsonb_build_object('role', 'teacher', 'quizzes', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', z.id, 'title', z.title, 'description', z.description, 'timeLimit', z.time_limit, 'published', z.published,
          'updatedAt', z.updated_at, 'closesAt', z.closes_at, 'closed', z.closes_at is not null and z.closes_at <= now(),
          'questions', (select count(*) from public.quiz_questions q where q.quiz_id = z.id),
          'points', (select coalesce(sum(points), 0) from public.quiz_questions q where q.quiz_id = z.id),
          'submitted', (select count(*) from public.quiz_attempts a where a.quiz_id = z.id and a.status <> 'started'),
          'toGrade', (select count(*) from public.quiz_attempts a where a.quiz_id = z.id and a.status = 'submitted'))
        order by z.created_at desc)
      from public.quizzes z where z.teacher_id = uid), '[]'::jsonb));
  end if;
  return jsonb_build_object('role', 'student',
    'classes', coalesce((select jsonb_agg(public.quiz_person(m.teacher_id) order by m.joined_at) from public.class_members m where m.student_id = uid), '[]'::jsonb),
    'quizzes', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', z.id, 'title', z.title, 'description', z.description, 'timeLimit', z.time_limit, 'publishedAt', z.published_at,
          'closesAt', z.closes_at, 'closed', z.closes_at is not null and z.closes_at <= now(),
          'teacher', (select display_name from public.profiles where id = z.teacher_id),
          'questions', (select count(*) from public.quiz_questions q where q.quiz_id = z.id),
          'points', (select coalesce(sum(points), 0) from public.quiz_questions q where q.quiz_id = z.id),
          'status', a.status, 'score', case when a.status = 'graded' then a.score end, 'startedAt', a.started_at)
        order by z.published_at desc)
      from public.quizzes z
      join public.class_members m on m.teacher_id = z.teacher_id and m.student_id = uid
      left join public.quiz_attempts a on a.quiz_id = z.id and a.student_id = uid
      where z.published or a.status in ('submitted', 'graded')), '[]'::jsonb));
end $$;

create or replace function public.quiz_get(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); z public.quizzes;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into z from public.quizzes where id = p_quiz and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  return jsonb_build_object('id', z.id, 'title', z.title, 'description', z.description, 'timeLimit', z.time_limit, 'closesAt', z.closes_at, 'published', z.published,
    'locked', exists (select 1 from public.quiz_attempts a where a.quiz_id = z.id),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'answer', q.answer, 'points', q.points) order by q.position)
      from public.quiz_questions q where q.quiz_id = z.id), '[]'::jsonb));
end $$;

create or replace function public.quiz_save(p_quiz uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.quiz_caller('teacher'); qid uuid := p_quiz; q jsonb; i int := 0; n int;
  v_title text := trim(coalesce(p_data ->> 'title', '')); descr text := trim(coalesce(p_data ->> 'description', ''));
  tl int; ca timestamptz; old public.quiz_questions; kind text; prompt text; choices jsonb; answer text; pts int; locked boolean := false;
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
    if not exists (select 1 from public.quizzes where id = qid and teacher_id = uid) then return jsonb_build_object('error', 'Quiz not found.'); end if;
    locked := exists (select 1 from public.quiz_attempts where quiz_id = qid);
    update public.quizzes set title = v_title, description = descr, time_limit = tl, closes_at = ca, updated_at = now() where id = qid;
    if locked then
      -- Questions are fixed once students start, but their points can still change. Rescore every attempt.
      if jsonb_array_length(p_data -> 'questions') <> (select count(*) from public.quiz_questions where quiz_id = qid) then
        return jsonb_build_object('error', 'Students have already started this quiz, so questions cannot be added or removed.'); end if;
      for q in select * from jsonb_array_elements(p_data -> 'questions') loop
        i := i + 1;
        if coalesce(q ->> 'points', '1') !~ '^\d{1,3}$' or coalesce(q ->> 'points', '1')::int not between 1 and 100 then raise exception 'Question %: points must be 1 to 100.', i; end if;
        pts := coalesce(q ->> 'points', '1')::int;
        select * into old from public.quiz_questions where quiz_id = qid and position = i;
        if old.points <> pts then
          update public.quiz_questions set points = pts where id = old.id;
          update public.quiz_attempts set marks = jsonb_set(marks, array[old.id::text],
              to_jsonb(case when (marks ->> old.id::text)::int >= old.points then pts else least((marks ->> old.id::text)::int, pts) end))
           where quiz_id = qid and marks ? old.id::text;
        end if;
      end loop;
      update public.quiz_attempts set max_score = (select coalesce(sum(points), 0) from public.quiz_questions where quiz_id = qid),
        score = coalesce(public.quiz_total(quiz_id, marks), 0) where quiz_id = qid;
      return jsonb_build_object('id', qid, 'locked', true);
    end if;
    delete from public.quiz_questions where quiz_id = qid;
  else
    if (select count(*) from public.quizzes where teacher_id = uid) >= 200 then return jsonb_build_object('error', 'You can keep at most 200 quizzes. Delete an old one first.'); end if;
    insert into public.quizzes (teacher_id, title, description, time_limit, closes_at) values (uid, v_title, descr, tl, ca) returning id into qid;
  end if;

  for q in select * from jsonb_array_elements(p_data -> 'questions') loop
    i := i + 1;
    kind := q ->> 'kind'; prompt := trim(coalesce(q ->> 'prompt', '')); answer := trim(coalesce(q ->> 'answer', ''));
    if kind not in ('mc', 'open') then raise exception 'Question %: choose Multiple Choice or Open-Ended.', i; end if;
    if prompt = '' or char_length(prompt) > 2000 then raise exception 'Question %: the question must be 1 to 2000 characters.', i; end if;
    if coalesce(q ->> 'points', '1') !~ '^\d{1,3}$' or coalesce(q ->> 'points', '1')::int not between 1 and 100 then raise exception 'Question %: points must be 1 to 100.', i; end if;
    pts := coalesce(q ->> 'points', '1')::int;
    if kind = 'mc' then
      if jsonb_typeof(q -> 'choices') is distinct from 'array' then raise exception 'Question %: add the choices.', i; end if;
      select jsonb_agg(trim(c) order by o) into choices from jsonb_array_elements_text(q -> 'choices') with ordinality as x(c, o);
      n := jsonb_array_length(choices);
      if n < 2 or n > 6 then raise exception 'Question %: give 2 to 6 choices.', i; end if;
      if exists (select 1 from jsonb_array_elements_text(choices) c where c = '' or char_length(c) > 500) then raise exception 'Question %: every choice needs text (up to 500 characters).', i; end if;
      if answer !~ '^\d$' or answer::int >= n then raise exception 'Question %: pick the correct choice.', i; end if;
    else
      choices := '[]'::jsonb;
      if char_length(answer) > 2000 then raise exception 'Question %: the model answer can be at most 2000 characters.', i; end if;
    end if;
    insert into public.quiz_questions (quiz_id, position, kind, prompt, choices, answer, points) values (qid, i, kind, prompt, choices, answer, pts);
  end loop;
  return jsonb_build_object('id', qid, 'locked', false);
end $$;

create or replace function public.quiz_start(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); z public.quizzes; a public.quiz_attempts;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select z2.* into z from public.quizzes z2 join public.class_members m on m.teacher_id = z2.teacher_id and m.student_id = uid where z2.id = p_quiz;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  select * into a from public.quiz_attempts where quiz_id = z.id and student_id = uid;
  if not found then
    if not z.published or z.closes_at <= now() then return jsonb_build_object('error', 'This quiz is closed.'); end if;
    insert into public.quiz_attempts (quiz_id, student_id, max_score)
      values (z.id, uid, (select coalesce(sum(points), 0) from public.quiz_questions where quiz_id = z.id)) returning * into a;
  end if;
  return jsonb_build_object('attempt', a.id, 'status', a.status, 'title', z.title, 'description', z.description,
    'timeLimit', z.time_limit, 'closesAt', z.closes_at, 'startedAt', a.started_at, 'now', now(),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'points', q.points) order by q.position)
      from public.quiz_questions q where q.quiz_id = z.id), '[]'::jsonb));
end $$;

create or replace function public.quiz_submit(p_attempt uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); a public.quiz_attempts; z public.quizzes; q public.quiz_questions;
  ans jsonb := '{}'::jsonb; v_marks jsonb := '{}'::jsonb; v jsonb; total int;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into a from public.quiz_attempts where id = p_attempt and student_id = uid for update;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  if a.status <> 'started' then return jsonb_build_object('error', 'You already handed in this quiz.'); end if;
  select * into z from public.quizzes where id = a.quiz_id;
  if jsonb_typeof(p_answers) is distinct from 'object' then p_answers := '{}'::jsonb; end if;
  for q in select * from public.quiz_questions where quiz_id = a.quiz_id order by position loop
    v := p_answers -> q.id::text;
    if q.kind = 'mc' then
      if v is not null and jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^\d$' and (v #>> '{}')::int < jsonb_array_length(q.choices) then
        ans := ans || jsonb_build_object(q.id::text, (v #>> '{}')::int);
        v_marks := v_marks || jsonb_build_object(q.id::text, case when (v #>> '{}') = q.answer then q.points else 0 end);
      else
        v_marks := v_marks || jsonb_build_object(q.id::text, 0);   -- left blank
      end if;
    else
      if v is not null and jsonb_typeof(v) = 'string' and trim(v #>> '{}') <> '' then
        ans := ans || jsonb_build_object(q.id::text, left(trim(v #>> '{}'), 2000));
      else
        v_marks := v_marks || jsonb_build_object(q.id::text, 0);   -- left blank: nothing to grade
      end if;
    end if;
  end loop;
  total := public.quiz_total(a.quiz_id, v_marks);
  update public.quiz_attempts set answers = ans, marks = v_marks, submitted_at = now(),
    late = (z.time_limit is not null and now() > a.started_at + make_interval(mins => z.time_limit + 2))
        or (z.closes_at is not null and now() > z.closes_at + interval '2 minutes'),
    status = case when total is null then 'submitted' else 'graded' end,
    graded_at = case when total is null then null else now() end,
    score = coalesce(total, 0)
   where id = a.id;
  return public.quiz_my_result(a.quiz_id);
end $$;


do $$
declare f text;
begin
  foreach f in array array['quiz_list()', 'quiz_get(uuid)', 'quiz_save(uuid, jsonb)', 'quiz_start(uuid)', 'quiz_submit(uuid, jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
