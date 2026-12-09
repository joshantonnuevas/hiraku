-- Teacher quizzes: teacher role, classes (join code or added by username), quizzes with multiple choice and
-- open-ended questions, student attempts, automatic grading for multiple choice and teacher grading for the rest.
-- Run once in the Supabase SQL Editor (safe to re-run). Needs 2026-12-01-rate-limit-everything.sql first (rate_ok).
--
-- Make someone a teacher (only you can do this, here in the SQL Editor):
--   update public.profiles set role = 'teacher' where lower(username) = lower('their_username');
-- Turn them back into a student:
--   update public.profiles set role = 'student' where lower(username) = lower('their_username');
--
-- Every table is hidden from the browser. All reads and writes go through the functions below, which check who
-- is calling. Students never receive the answer key.

-- ---------------------------------------------------------------- role
alter table public.profiles add column if not exists role text not null default 'student';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('student', 'teacher'));
-- role is deliberately NOT in the profiles update grant, so nobody can make themselves a teacher.
grant update (display_name, bio, daily_goal, avatar_url, on_leaderboard, palette) on public.profiles to authenticated;

-- ---------------------------------------------------------------- tables
create table if not exists public.teacher_classes (
  teacher_id uuid primary key references public.profiles (id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.class_members (
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  joined_at  timestamptz not null default now(),
  primary key (teacher_id, student_id)
);
create index if not exists class_members_student on public.class_members (student_id);

create table if not exists public.quizzes (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null references public.profiles (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 120),
  description  text not null default '' check (char_length(description) <= 500),
  time_limit   int check (time_limit between 1 and 300),          -- minutes; null = no limit
  published    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists quizzes_teacher on public.quizzes (teacher_id, created_at desc);

create table if not exists public.quiz_questions (
  id       uuid primary key default gen_random_uuid(),
  quiz_id  uuid not null references public.quizzes (id) on delete cascade,
  position int  not null,
  kind     text not null check (kind in ('mc', 'open')),
  prompt   text not null check (char_length(prompt) between 1 and 2000),
  choices  jsonb not null default '[]'::jsonb,                   -- array of choice texts (multiple choice only)
  answer   text not null default '' check (char_length(answer) <= 2000), -- mc: index of the right choice (0 = A); open: model answer
  points   int  not null default 1 check (points between 1 and 100),
  unique (quiz_id, position)
);

create table if not exists public.quiz_attempts (
  id           uuid primary key default gen_random_uuid(),
  quiz_id      uuid not null references public.quizzes (id) on delete cascade,
  student_id   uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'started' check (status in ('started', 'submitted', 'graded')),
  started_at   timestamptz not null default now(),
  submitted_at timestamptz,
  graded_at    timestamptz,
  late         boolean not null default false,
  answers      jsonb not null default '{}'::jsonb,   -- question id -> choice index (mc) or text (open)
  marks        jsonb not null default '{}'::jsonb,   -- question id -> points given; missing = not graded yet
  feedback     text not null default '' check (char_length(feedback) <= 1000),
  score        int not null default 0,
  max_score    int not null default 0,
  unique (quiz_id, student_id)
);
create index if not exists quiz_attempts_student on public.quiz_attempts (student_id);

alter table public.teacher_classes enable row level security;
alter table public.class_members   enable row level security;
alter table public.quizzes         enable row level security;
alter table public.quiz_questions  enable row level security;
alter table public.quiz_attempts   enable row level security;
revoke all on public.teacher_classes, public.class_members, public.quizzes, public.quiz_questions, public.quiz_attempts
  from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers (not callable from the browser)
create or replace function public.quiz_caller(p_role text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r text;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select role into r from public.profiles where id = uid;
  if p_role = 'teacher' and r is distinct from 'teacher' then raise exception 'Only teachers can do this.'; end if;
  if p_role = 'student' and r is distinct from 'student' then raise exception 'Teachers cannot join classes or take quizzes.'; end if;
  return uid;
end $$;
revoke execute on function public.quiz_caller(text) from public, anon, authenticated;

create or replace function public.quiz_new_code()
returns text language plpgsql volatile set search_path = public as $$
declare c text; a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    exit when not exists (select 1 from public.teacher_classes where code = c);
  end loop;
  return c;
end $$;
revoke execute on function public.quiz_new_code() from public, anon, authenticated;

create or replace function public.quiz_person(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'username', username, 'name', display_name, 'avatar', avatar_url) from public.profiles where id = p_id;
$$;
revoke execute on function public.quiz_person(uuid) from public, anon, authenticated;

-- Totals an attempt from its marks. Returns null while any question still needs grading.
create or replace function public.quiz_total(p_quiz uuid, p_marks jsonb)
returns int language sql stable set search_path = public as $$
  select case when bool_and(p_marks ? q.id::text) then coalesce(sum((p_marks ->> q.id::text)::int), 0) end
    from public.quiz_questions q where q.quiz_id = p_quiz;
$$;
revoke execute on function public.quiz_total(uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- teacher: class
-- The teacher's class: join code and students. Makes a code the first time.
create or replace function public.class_info()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); c text;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select code into c from public.teacher_classes where teacher_id = uid;
  if c is null then
    insert into public.teacher_classes (teacher_id, code) values (uid, public.quiz_new_code()) returning code into c;
  end if;
  return jsonb_build_object('code', c, 'students', coalesce((
    select jsonb_agg(public.quiz_person(m.student_id) || jsonb_build_object('joined', m.joined_at) order by p.display_name)
      from public.class_members m join public.profiles p on p.id = m.student_id where m.teacher_id = uid), '[]'::jsonb));
end $$;

create or replace function public.class_new_code()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); c text := public.quiz_new_code();
begin
  if not public.rate_ok(uid, 'join', 5) then return jsonb_build_object('error', 'Rate limited'); end if;
  insert into public.teacher_classes (teacher_id, code) values (uid, c)
    on conflict (teacher_id) do update set code = excluded.code, created_at = now();
  return jsonb_build_object('code', c);
end $$;

create or replace function public.class_add_student(p_username text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); s public.profiles;
begin
  if not public.rate_ok(uid, 'join', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into s from public.profiles where lower(username) = lower(trim(leading '@' from trim(coalesce(p_username, ''))));
  if not found then return jsonb_build_object('error', 'No student has that username.'); end if;
  if s.role = 'teacher' then return jsonb_build_object('error', 'That account is a teacher, not a student.'); end if;
  insert into public.class_members (teacher_id, student_id) values (uid, s.id) on conflict do nothing;
  return public.quiz_person(s.id);
end $$;

create or replace function public.class_remove_student(p_student uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  delete from public.class_members where teacher_id = uid and student_id = p_student;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- student: class
create or replace function public.class_join(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); tid uuid;
begin
  if not public.rate_ok(uid, 'join', 5) then return jsonb_build_object('error', 'Rate limited'); end if;
  select teacher_id into tid from public.teacher_classes where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if tid is null then return jsonb_build_object('error', 'That class code was not found.'); end if;
  insert into public.class_members (teacher_id, student_id) values (tid, uid) on conflict do nothing;
  return public.quiz_person(tid);
end $$;

create or replace function public.class_leave(p_teacher uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  delete from public.class_members where teacher_id = p_teacher and student_id = uid;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- quiz list (both roles)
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
          'updatedAt', z.updated_at,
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

-- ---------------------------------------------------------------- teacher: build quizzes
create or replace function public.quiz_get(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); z public.quizzes;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into z from public.quizzes where id = p_quiz and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  return jsonb_build_object('id', z.id, 'title', z.title, 'description', z.description, 'timeLimit', z.time_limit, 'published', z.published,
    'locked', exists (select 1 from public.quiz_attempts a where a.quiz_id = z.id),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'answer', q.answer, 'points', q.points) order by q.position)
      from public.quiz_questions q where q.quiz_id = z.id), '[]'::jsonb));
end $$;

-- Creates (p_quiz null) or replaces a quiz. p_data = {title, description, timeLimit, questions:[{kind, prompt, choices, answer, points}]}.
-- Questions can't change once a student has started the quiz; the title and description still can.
create or replace function public.quiz_save(p_quiz uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.quiz_caller('teacher'); qid uuid := p_quiz; q jsonb; i int := 0; n int;
  v_title text := trim(coalesce(p_data ->> 'title', '')); descr text := trim(coalesce(p_data ->> 'description', ''));
  tl int; kind text; prompt text; choices jsonb; answer text; pts int; locked boolean := false;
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
  if jsonb_typeof(p_data -> 'questions') is distinct from 'array' or jsonb_array_length(p_data -> 'questions') = 0 then
    return jsonb_build_object('error', 'Add at least one question.'); end if;
  if jsonb_array_length(p_data -> 'questions') > 200 then return jsonb_build_object('error', 'A quiz can have at most 200 questions.'); end if;

  if qid is not null then
    if not exists (select 1 from public.quizzes where id = qid and teacher_id = uid) then return jsonb_build_object('error', 'Quiz not found.'); end if;
    locked := exists (select 1 from public.quiz_attempts where quiz_id = qid);
    update public.quizzes set title = v_title, description = descr, time_limit = tl, updated_at = now() where id = qid;
    if locked then return jsonb_build_object('id', qid, 'locked', true); end if;
    delete from public.quiz_questions where quiz_id = qid;
  else
    if (select count(*) from public.quizzes where teacher_id = uid) >= 200 then return jsonb_build_object('error', 'You can keep at most 200 quizzes. Delete an old one first.'); end if;
    insert into public.quizzes (teacher_id, title, description, time_limit) values (uid, v_title, descr, tl) returning id into qid;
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

create or replace function public.quiz_publish(p_quiz uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  update public.quizzes set published = coalesce(p_on, false),
    published_at = case when coalesce(p_on, false) then coalesce(published_at, now()) else published_at end
   where id = p_quiz and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.quiz_delete(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  delete from public.quizzes where id = p_quiz and teacher_id = uid;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- student: take a quiz
-- Starts (or resumes) the caller's attempt and returns the questions WITHOUT answers.
create or replace function public.quiz_start(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); z public.quizzes; a public.quiz_attempts;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select z2.* into z from public.quizzes z2 join public.class_members m on m.teacher_id = z2.teacher_id and m.student_id = uid where z2.id = p_quiz;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  select * into a from public.quiz_attempts where quiz_id = z.id and student_id = uid;
  if not found then
    if not z.published then return jsonb_build_object('error', 'This quiz is closed.'); end if;
    insert into public.quiz_attempts (quiz_id, student_id, max_score)
      values (z.id, uid, (select coalesce(sum(points), 0) from public.quiz_questions where quiz_id = z.id)) returning * into a;
  end if;
  return jsonb_build_object('attempt', a.id, 'status', a.status, 'title', z.title, 'description', z.description,
    'timeLimit', z.time_limit, 'startedAt', a.started_at, 'now', now(),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'points', q.points) order by q.position)
      from public.quiz_questions q where q.quiz_id = z.id), '[]'::jsonb));
end $$;

-- Hands in the answers once. Multiple choice is graded here; open-ended waits for the teacher.
-- p_answers = {question id: choice index (mc) or text (open)}. Answers after the time limit (+2 min grace) are flagged late.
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
    late = z.time_limit is not null and now() > a.started_at + make_interval(mins => z.time_limit + 2),
    status = case when total is null then 'submitted' else 'graded' end,
    graded_at = case when total is null then null else now() end,
    score = coalesce(total, 0)
   where id = a.id;
  return public.quiz_my_result(a.quiz_id);
end $$;

-- The caller's own result. Shows points per question, not the answer key.
create or replace function public.quiz_my_result(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); a public.quiz_attempts; z public.quizzes;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into a from public.quiz_attempts where quiz_id = p_quiz and student_id = uid;
  if not found or a.status = 'started' then return jsonb_build_object('error', 'Quiz not found.'); end if;
  select * into z from public.quizzes where id = p_quiz;
  return jsonb_build_object('title', z.title, 'status', a.status, 'submittedAt', a.submitted_at, 'late', a.late,
    'score', case when a.status = 'graded' then a.score end, 'maxScore', a.max_score, 'feedback', a.feedback,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'points', q.points,
        'given', a.answers -> q.id::text, 'mark', (a.marks ->> q.id::text)::int) order by q.position)
      from public.quiz_questions q where q.quiz_id = p_quiz), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- teacher: results and grading
-- Everyone in the class (and anyone who already answered) with their status for one quiz.
create or replace function public.quiz_results(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); z public.quizzes;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into z from public.quizzes where id = p_quiz and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  return jsonb_build_object('id', z.id, 'title', z.title, 'published', z.published,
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

-- One student's answers next to the answer key, for grading.
create or replace function public.quiz_attempt_detail(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); a public.quiz_attempts; z public.quizzes;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select a2.* into a from public.quiz_attempts a2 join public.quizzes z2 on z2.id = a2.quiz_id where a2.id = p_attempt and z2.teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  select * into z from public.quizzes where id = a.quiz_id;
  return jsonb_build_object('attempt', a.id, 'quiz', z.id, 'title', z.title, 'student', public.quiz_person(a.student_id),
    'status', a.status, 'submittedAt', a.submitted_at, 'late', a.late, 'score', a.score, 'maxScore', a.max_score, 'feedback', a.feedback,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'answer', q.answer, 'points', q.points,
        'given', a.answers -> q.id::text, 'mark', (a.marks ->> q.id::text)::int) order by q.position)
      from public.quiz_questions q where q.quiz_id = a.quiz_id), '[]'::jsonb));
end $$;

-- Sets the points for any question (grading open-ended answers, or fixing an automatic mark if the key was wrong).
-- p_marks = {question id: points}. The attempt counts as graded once every question has a mark.
create or replace function public.quiz_grade(p_attempt uuid, p_marks jsonb, p_feedback text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); a public.quiz_attempts; q public.quiz_questions; m jsonb; v jsonb; total int;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select a2.* into a from public.quiz_attempts a2 join public.quizzes z2 on z2.id = a2.quiz_id where a2.id = p_attempt and z2.teacher_id = uid for update of a2;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  if a.status = 'started' then return jsonb_build_object('error', 'This student has not handed in the quiz yet.'); end if;
  m := a.marks;
  if jsonb_typeof(p_marks) = 'object' then
    for q in select * from public.quiz_questions where quiz_id = a.quiz_id loop
      v := p_marks -> q.id::text;
      if v is null or jsonb_typeof(v) = 'null' then continue; end if;
      if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^\d{1,3}$' or (v #>> '{}')::int > q.points then
        raise exception 'Points for a question must be 0 to %.', q.points; end if;
      m := m || jsonb_build_object(q.id::text, (v #>> '{}')::int);
    end loop;
  end if;
  total := public.quiz_total(a.quiz_id, m);
  update public.quiz_attempts set marks = m, feedback = left(trim(coalesce(p_feedback, '')), 1000),
    status = case when total is null then 'submitted' else 'graded' end,
    graded_at = case when total is null then null else now() end, score = coalesce(total, 0)
   where id = a.id;
  return public.quiz_attempt_detail(a.id);
end $$;

-- Lets a student take the quiz again (deletes their attempt).
create or replace function public.quiz_reset_attempt(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  delete from public.quiz_attempts a using public.quizzes z where a.id = p_attempt and z.id = a.quiz_id and z.teacher_id = uid;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- who may call what
do $$
declare f text;
begin
  foreach f in array array[
    'class_info()', 'class_new_code()', 'class_add_student(text)', 'class_remove_student(uuid)', 'class_join(text)', 'class_leave(uuid)',
    'quiz_list()', 'quiz_get(uuid)', 'quiz_save(uuid, jsonb)', 'quiz_publish(uuid, boolean)', 'quiz_delete(uuid)',
    'quiz_start(uuid)', 'quiz_submit(uuid, jsonb)', 'quiz_my_result(uuid)',
    'quiz_results(uuid)', 'quiz_attempt_detail(uuid)', 'quiz_grade(uuid, jsonb, text)', 'quiz_reset_attempt(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Ask the API to pick up the new functions right away.
notify pgrst, 'reload schema';
