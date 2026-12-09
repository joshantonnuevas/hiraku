-- Teachers can run several classes, each with its own name and join code, and choose per class whether
-- students who enter the code join right away or wait for the teacher to approve them.
-- Quizzes can go to all of a teacher's classes (the default) or only to the classes the teacher picks.
-- Run once in the Supabase SQL Editor (safe to re-run). Needs every 2026-12-09 quiz migration before it.
--
-- Existing data moves over: each teacher's old class becomes a class named "My Class" with the same code
-- and the same students. The old tables (teacher_classes, class_members) are kept but no longer used.

-- ---------------------------------------------------------------- tables
create table if not exists public.classes (
  id             uuid primary key default gen_random_uuid(),
  teacher_id     uuid not null references public.profiles (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 60),
  code           text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  needs_approval boolean not null default false,
  created_at     timestamptz not null default now()
);
create index if not exists classes_teacher on public.classes (teacher_id);

create table if not exists public.class_students (
  class_id   uuid not null references public.classes (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  status     text not null default 'active' check (status in ('active', 'pending')),
  joined_at  timestamptz not null default now(),
  primary key (class_id, student_id)
);
create index if not exists class_students_student on public.class_students (student_id);

alter table public.quizzes add column if not exists class_ids uuid[];   -- null = every class of the teacher

alter table public.classes enable row level security;
alter table public.class_students enable row level security;
revoke all on public.classes, public.class_students from anon, authenticated;

-- Move the old single class over (only once per teacher).
insert into public.classes (teacher_id, name, code, created_at)
  select t.teacher_id, 'My Class', t.code, t.created_at from public.teacher_classes t
   where not exists (select 1 from public.classes c where c.teacher_id = t.teacher_id)
  on conflict (code) do nothing;
insert into public.class_students (class_id, student_id, joined_at)
  select c.id, m.student_id, m.joined_at from public.class_members m
    join lateral (select id from public.classes c where c.teacher_id = m.teacher_id order by created_at limit 1) c on true
  on conflict do nothing;

-- ---------------------------------------------------------------- helpers
create or replace function public.quiz_new_code()
returns text language plpgsql volatile set search_path = public as $$
declare c text; a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    exit when not exists (select 1 from public.classes where code = c) and not exists (select 1 from public.teacher_classes where code = c);
  end loop;
  return c;
end $$;
revoke execute on function public.quiz_new_code() from public, anon, authenticated;

-- Can this student see this quiz? (an approved member of a class the quiz goes to)
create or replace function public.quiz_can_see(p_quiz uuid, p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.quizzes z
      join public.classes c on c.teacher_id = z.teacher_id
      join public.class_students s on s.class_id = c.id and s.student_id = p_student and s.status = 'active'
     where z.id = p_quiz and (z.class_ids is null or c.id = any (z.class_ids)));
$$;
revoke execute on function public.quiz_can_see(uuid, uuid) from public, anon, authenticated;

create or replace function public.class_json(p_class uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'code', c.code, 'needsApproval', c.needs_approval,
    'students', coalesce((select jsonb_agg(public.quiz_person(s.student_id) || jsonb_build_object('joined', s.joined_at) order by p.display_name)
      from public.class_students s join public.profiles p on p.id = s.student_id where s.class_id = c.id and s.status = 'active'), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(public.quiz_person(s.student_id) || jsonb_build_object('joined', s.joined_at) order by s.joined_at)
      from public.class_students s where s.class_id = c.id and s.status = 'pending'), '[]'::jsonb))
  from public.classes c where c.id = p_class;
$$;
revoke execute on function public.class_json(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- old class functions
drop function if exists public.class_info();
drop function if exists public.class_new_code();
drop function if exists public.class_add_student(text);
drop function if exists public.class_remove_student(uuid);
drop function if exists public.class_leave(uuid);

-- ---------------------------------------------------------------- teacher: classes
-- Every class of the teacher, with students and join requests. Makes "My Class" the first time.
create or replace function public.class_list()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  if not exists (select 1 from public.classes where teacher_id = uid) then
    insert into public.classes (teacher_id, name, code) values (uid, 'My Class', public.quiz_new_code());
  end if;
  return jsonb_build_object('classes', (select jsonb_agg(public.class_json(id) order by created_at) from public.classes where teacher_id = uid));
end $$;

create or replace function public.class_create(p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); v_name text := trim(coalesce(p_name, '')); cid uuid;
begin
  if not public.rate_ok(uid, 'join', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  if v_name = '' or char_length(v_name) > 60 then return jsonb_build_object('error', 'Give the class a name (up to 60 characters).'); end if;
  if (select count(*) from public.classes where teacher_id = uid) >= 20 then return jsonb_build_object('error', 'You can have at most 20 classes.'); end if;
  insert into public.classes (teacher_id, name, code) values (uid, v_name, public.quiz_new_code()) returning id into cid;
  return public.class_json(cid);
end $$;

-- Rename and/or change "approve students first". Leave a value null to keep it.
create or replace function public.class_update(p_class uuid, p_name text, p_needs_approval boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); v_name text := trim(p_name);
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  if v_name is not null and (v_name = '' or char_length(v_name) > 60) then return jsonb_build_object('error', 'Give the class a name (up to 60 characters).'); end if;
  update public.classes set name = coalesce(v_name, name), needs_approval = coalesce(p_needs_approval, needs_approval)
   where id = p_class and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Class not found.'); end if;
  return public.class_json(p_class);
end $$;

-- Deleting a class removes its students from it (their handed-in answers stay). Quizzes sent only to
-- this class stop showing to anyone until the teacher picks another class.
create or replace function public.class_delete(p_class uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  if (select count(*) from public.classes where teacher_id = uid) <= 1 then return jsonb_build_object('error', 'You need at least one class.'); end if;
  delete from public.classes where id = p_class and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Class not found.'); end if;
  update public.quizzes set class_ids = array_remove(class_ids, p_class) where teacher_id = uid and p_class = any (class_ids);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.class_new_code(p_class uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); c text := public.quiz_new_code();
begin
  if not public.rate_ok(uid, 'join', 5) then return jsonb_build_object('error', 'Rate limited'); end if;
  update public.classes set code = c where id = p_class and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Class not found.'); end if;
  return jsonb_build_object('code', c);
end $$;

create or replace function public.class_add_student(p_class uuid, p_username text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); s public.profiles;
begin
  if not public.rate_ok(uid, 'join', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  if not exists (select 1 from public.classes where id = p_class and teacher_id = uid) then return jsonb_build_object('error', 'Class not found.'); end if;
  select * into s from public.profiles where lower(username) = lower(trim(leading '@' from trim(coalesce(p_username, ''))));
  if not found then return jsonb_build_object('error', 'No student has that username.'); end if;
  if s.role = 'teacher' then return jsonb_build_object('error', 'That account is a teacher, not a student.'); end if;
  insert into public.class_students (class_id, student_id, status) values (p_class, s.id, 'active')
    on conflict (class_id, student_id) do update set status = 'active';
  return public.quiz_person(s.id);
end $$;

create or replace function public.class_remove_student(p_class uuid, p_student uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  delete from public.class_students s using public.classes c
   where s.class_id = c.id and c.id = p_class and c.teacher_id = uid and s.student_id = p_student;
  return jsonb_build_object('ok', true);
end $$;

-- Approve (p_ok true) or decline (false) a join request.
create or replace function public.class_approve(p_class uuid, p_student uuid, p_ok boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  if not exists (select 1 from public.classes where id = p_class and teacher_id = uid) then return jsonb_build_object('error', 'Class not found.'); end if;
  if coalesce(p_ok, false) then
    update public.class_students set status = 'active' where class_id = p_class and student_id = p_student and status = 'pending';
  else
    delete from public.class_students where class_id = p_class and student_id = p_student and status = 'pending';
  end if;
  return public.class_json(p_class);
end $$;

-- Which classes a quiz goes to: null = every class, or a list of the teacher's own classes.
create or replace function public.quiz_set_classes(p_quiz uuid, p_classes uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); ids uuid[];
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  if p_classes is not null then
    select coalesce(array_agg(id), '{}') into ids from public.classes where teacher_id = uid and id = any (p_classes);
    if cardinality(ids) = 0 then return jsonb_build_object('error', 'Pick at least one class.'); end if;
  end if;
  update public.quizzes set class_ids = ids where id = p_quiz and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  return jsonb_build_object('ok', true, 'classIds', to_jsonb(ids));
end $$;

-- ---------------------------------------------------------------- student: classes
-- Joins with a code. If the class needs approval, the student waits until the teacher approves.
create or replace function public.class_join(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); c public.classes; st text;
begin
  if not public.rate_ok(uid, 'join', 5) then return jsonb_build_object('error', 'Rate limited'); end if;
  select c2.* into c from public.classes c2 join public.profiles p on p.id = c2.teacher_id and p.role = 'teacher'
   where c2.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if not found then return jsonb_build_object('error', 'That class code was not found.'); end if;
  insert into public.class_students (class_id, student_id, status) values (c.id, uid, case when c.needs_approval then 'pending' else 'active' end)
    on conflict (class_id, student_id) do nothing;
  select status into st from public.class_students where class_id = c.id and student_id = uid;
  return public.quiz_person(c.teacher_id) || jsonb_build_object('className', c.name, 'pending', st = 'pending');
end $$;

-- Leave a class, or take back a join request.
create or replace function public.class_leave(p_class uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student');
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  delete from public.class_students where class_id = p_class and student_id = uid;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- quiz functions that read classes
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
          'classIds', to_jsonb(z.class_ids),
          'classNames', (select coalesce(jsonb_agg(c.name order by c.created_at), '[]'::jsonb) from public.classes c where c.id = any (z.class_ids)),
          'questions', (select count(*) from public.quiz_questions q where q.quiz_id = z.id),
          'points', (select coalesce(sum(points), 0) from public.quiz_questions q where q.quiz_id = z.id),
          'submitted', (select count(*) from public.quiz_attempts a where a.quiz_id = z.id and a.status <> 'started'),
          'toGrade', (select count(*) from public.quiz_attempts a where a.quiz_id = z.id and a.status = 'submitted'))
        order by z.created_at desc)
      from public.quizzes z where z.teacher_id = uid), '[]'::jsonb));
  end if;
  return jsonb_build_object('role', 'student',
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'pending', s.status = 'pending', 'teacher', public.quiz_person(c.teacher_id)) order by s.joined_at)
      from public.class_students s join public.classes c on c.id = s.class_id where s.student_id = uid), '[]'::jsonb),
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
      left join public.quiz_attempts a on a.quiz_id = z.id and a.student_id = uid
      where (z.published and public.quiz_can_see(z.id, uid)) or a.status in ('submitted', 'graded')), '[]'::jsonb));
end $$;

create or replace function public.quiz_get(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('teacher'); z public.quizzes;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into z from public.quizzes where id = p_quiz and teacher_id = uid;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  return jsonb_build_object('id', z.id, 'title', z.title, 'description', z.description, 'timeLimit', z.time_limit, 'closesAt', z.closes_at, 'published', z.published,
    'scoreMode', z.score_mode, 'classIds', to_jsonb(z.class_ids), 'locked', exists (select 1 from public.quiz_attempts a where a.quiz_id = z.id),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'answer', q.answer, 'points', q.points) order by q.position)
      from public.quiz_questions q where q.quiz_id = z.id), '[]'::jsonb));
end $$;

create or replace function public.quiz_start(p_quiz uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); z public.quizzes; a public.quiz_attempts;
begin
  if not public.rate_ok(uid, 'quiz', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  select * into a from public.quiz_attempts where quiz_id = p_quiz and student_id = uid;
  if not found and not public.quiz_can_see(p_quiz, uid) then return jsonb_build_object('error', 'Quiz not found.'); end if;
  select * into z from public.quizzes where id = p_quiz;
  if not found then return jsonb_build_object('error', 'Quiz not found.'); end if;
  if a.id is null then
    if not z.published or z.closes_at <= now() then return jsonb_build_object('error', 'This quiz is closed.'); end if;
    insert into public.quiz_attempts (quiz_id, student_id, max_score)
      values (z.id, uid, (select coalesce(sum(points), 0) from public.quiz_questions where quiz_id = z.id)) returning * into a;
  end if;
  return jsonb_build_object('attempt', a.id, 'status', a.status, 'title', z.title, 'description', z.description,
    'timeLimit', z.time_limit, 'closesAt', z.closes_at, 'startedAt', a.started_at, 'now', now(),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'points', q.points) order by q.position)
      from public.quiz_questions q where q.quiz_id = z.id), '[]'::jsonb));
end $$;

-- Everyone in the classes the quiz goes to (and anyone who already answered), with their status.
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
      from (select cs.student_id sid from public.class_students cs join public.classes c on c.id = cs.class_id
             where c.teacher_id = uid and cs.status = 'active' and (z.class_ids is null or c.id = any (z.class_ids))
            union select student_id from public.quiz_attempts where quiz_id = z.id) s
      join public.profiles p on p.id = s.sid
      left join public.quiz_attempts a on a.quiz_id = z.id and a.student_id = s.sid), '[]'::jsonb));
end $$;

-- Becoming a teacher also takes a player out of every class (new tables too).
create or replace function public.admin_set_role(p_user uuid, p_role text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.admin_caller(); old text;
begin
  if not public.rate_ok(uid, 'admin', 30) then return jsonb_build_object('error', 'Rate limited'); end if;
  if p_role not in ('student', 'teacher') then return jsonb_build_object('error', 'Choose Student or Teacher.'); end if;
  select role into old from public.profiles where id = p_user for update;
  if not found then return jsonb_build_object('error', 'That player was not found.'); end if;
  if old = p_role then return jsonb_build_object('ok', true, 'role', p_role); end if;
  update public.profiles set role = p_role where id = p_user;
  if p_role = 'teacher' then
    delete from public.class_members where student_id = p_user;
    delete from public.class_students where student_id = p_user;
    delete from public.quiz_attempts where student_id = p_user and status = 'started';
  else
    update public.quizzes set published = false where teacher_id = p_user;
  end if;
  return jsonb_build_object('ok', true, 'role', p_role);
end $$;

do $$
declare f text;
begin
  foreach f in array array['class_list()', 'class_create(text)', 'class_update(uuid, text, boolean)', 'class_delete(uuid)', 'class_new_code(uuid)',
    'class_add_student(uuid, text)', 'class_remove_student(uuid, uuid)', 'class_approve(uuid, uuid, boolean)', 'quiz_set_classes(uuid, uuid[])',
    'class_join(text)', 'class_leave(uuid)', 'quiz_list()', 'quiz_get(uuid)', 'quiz_start(uuid)', 'quiz_results(uuid)', 'admin_set_role(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
