-- Teachers choose when students see their score.
-- Run once in the Supabase SQL Editor (safe to re-run). Needs 2026-12-09-quiz-deadlines.sql first.
--
-- quizzes.score_mode:
--   'instant'  students see their score and points per question as soon as they hand in (the old behaviour)
--   'hidden'   students only see that they handed in; scores, points per question and feedback stay hidden
--   'released' the teacher released the scores, so students see everything again
-- The server hides the numbers, so they never reach a student's browser before release.

alter table public.quizzes add column if not exists score_mode text not null default 'instant';
do $$ begin
  alter table public.quizzes add constraint quizzes_score_mode_check check (score_mode in ('instant', 'hidden', 'released'));
exception when duplicate_object then null; end $$;

-- Teacher: change the setting (also used for Release Scores / Hide Scores on the results page).
create or replace function public.quiz_set_score_mode(p_quiz uuid, p_mode text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  if p_mode is null or p_mode not in ('instant', 'hidden', 'released') then return jsonb_build_object('error', 'Choose when students see their score.'); end if;
  update public.quizzes set score_mode = p_mode where id = p_quiz and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  return jsonb_build_object('ok', true, 'scoreMode', p_mode);
end $$;
revoke execute on function public.quiz_set_score_mode(uuid, text) from public, anon;
grant execute on function public.quiz_set_score_mode(uuid, text) to authenticated;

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
          'updatedAt', z.updated_at, 'closesAt', z.closes_at, 'closed', z.closes_at is not null and z.closes_at <= now(), 'scoreMode', z.score_mode,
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
          'hidden', z.score_mode = 'hidden' and a.status in ('submitted', 'graded'),
          'status', case when z.score_mode = 'hidden' and a.status = 'graded' then 'submitted' else a.status end,
          'score', case when a.status = 'graded' and z.score_mode <> 'hidden' then a.score end, 'startedAt', a.started_at)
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
    'scoreMode', z.score_mode, 'locked', exists (select 1 from public.quiz_attempts a where a.quiz_id = z.id),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'answer', q.answer, 'points', q.points) order by q.position)
      from public.quiz_questions q where q.quiz_id = z.id), '[]'::jsonb));
end $$;

-- The caller's own result. Shows points per question (never the answer key), unless the teacher has not released scores yet.
create or replace function public.quiz_my_result(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); a public.quiz_attempts; z public.quizzes; hide boolean;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into a from public.quiz_attempts where quiz_id = p_quiz and student_id = uid;
  if not found or a.status = 'started' then return jsonb_build_object('error', 'Quiz not found.'); end if;
  select * into z from public.quizzes where id = p_quiz;
  hide := z.score_mode = 'hidden';
  return jsonb_build_object('title', z.title, 'status', case when hide then 'submitted' else a.status end, 'hidden', hide,
    'submittedAt', a.submitted_at, 'late', a.late,
    'score', case when a.status = 'graded' and not hide then a.score end, 'maxScore', a.max_score,
    'feedback', case when hide then '' else a.feedback end,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'points', q.points,
        'given', a.answers -> q.id::text, 'mark', case when hide then null else (a.marks ->> q.id::text)::int end) order by q.position)
      from public.quiz_questions q where q.quiz_id = p_quiz), '[]'::jsonb));
end $$;

create or replace function public.quiz_results(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); z public.quizzes;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into z from public.quizzes where id = p_quiz and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  return jsonb_build_object('id', z.id, 'title', z.title, 'published', z.published, 'scoreMode', z.score_mode,
    'maxScore', (select coalesce(sum(points), 0) from public.quiz_questions where quiz_id = z.id),
    'rows', coalesce((
      select jsonb_agg(public.quiz_person(s.sid) || jsonb_build_object('attempt', a.id, 'status', coalesce(a.status, 'not_started'),
          'score', case when a.status = 'graded' then a.score end, 'submittedAt', a.submitted_at, 'late', a.late)
        order by case coalesce(a.status, 'not_started') when 'submitted' then 0 when 'graded' then 1 when 'started' then 2 else 3 end, p.display_name)
      from (select student_id sid from public.class_members where teacher_id = uid
            union select student_id from public.quiz_attempts where quiz_id = z.id) s
      join public.profiles p on p.id = s.sid
      left join public.quiz_attempts a on a.quiz_id = z.id and a.student_id = s.sid), '[]'::jsonb));
end $$;
