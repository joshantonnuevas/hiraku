-- Admin role: admins get an Admin page in the app where they can make any player a teacher or a student.
-- Run once in the Supabase SQL Editor (safe to re-run). Needs 2026-12-09-teacher-quizzes.sql first.
--
-- Make yourself an admin (only possible here in the SQL Editor; nobody can do it from the app):
--   update public.profiles set is_admin = true where lower(username) = lower('your_username');
-- Take admin away:
--   update public.profiles set is_admin = false where lower(username) = lower('their_username');
--
-- An admin can also be a teacher or a student; being admin only adds the Admin page.

alter table public.profiles add column if not exists is_admin boolean not null default false;
-- is_admin and role are deliberately NOT in the profiles update grant, so nobody can change their own.
grant update (display_name, bio, daily_goal, avatar_url, on_leaderboard, palette) on public.profiles to authenticated;

create or replace function public.admin_caller()
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not coalesce((select is_admin from public.profiles where id = uid), false) then raise exception 'Only admins can do this.'; end if;
  return uid;
end $$;
revoke execute on function public.admin_caller() from public, anon, authenticated;

-- Players matching a search (username or display name), teachers first. Empty search lists everyone (first 100).
create or replace function public.admin_users(p_search text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.admin_caller(); q text := lower(trim(coalesce(p_search, '')));
begin
  if not public.rate_ok(uid, 'admin', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  q := replace(replace(replace(trim(leading '@' from q), '\', '\\'), '%', '\%'), '_', '\_');
  return jsonb_build_object(
    'teachers', (select count(*) from public.profiles where role = 'teacher'),
    'total', (select count(*) from public.profiles),
    'users', coalesce((select jsonb_agg(u order by (u ->> 'role') = 'teacher' desc, lower(u ->> 'name')) from (
      select jsonb_build_object('id', p.id, 'username', p.username, 'name', p.display_name, 'avatar', p.avatar_url,
               'role', p.role, 'admin', p.is_admin, 'me', p.id = uid, 'joined', p.created_at) u
        from public.profiles p
       where q = '' or lower(p.username) like '%' || q || '%' or lower(p.display_name) like '%' || q || '%'
       order by p.role = 'teacher' desc, lower(p.display_name)
       limit 100) s), '[]'::jsonb));
end $$;

-- Makes a player a teacher or a student.
-- Becoming a teacher takes them out of any classes they joined (teachers can't take quizzes).
-- Becoming a student closes their quizzes so students can't start them; their quizzes, class and answers are kept,
-- so making them a teacher again brings everything back.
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
    delete from public.quiz_attempts where student_id = p_user and status = 'started';
  else
    update public.quizzes set published = false where teacher_id = p_user;
  end if;
  return jsonb_build_object('ok', true, 'role', p_role);
end $$;

-- A class code only works while its owner is still a teacher.
create or replace function public.class_join(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.quiz_caller('student'); tid uuid;
begin
  if not public.rate_ok(uid, 'join', 5) then return jsonb_build_object('error', 'Rate limited'); end if;
  select c.teacher_id into tid from public.teacher_classes c join public.profiles p on p.id = c.teacher_id and p.role = 'teacher'
   where c.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if tid is null then return jsonb_build_object('error', 'That class code was not found.'); end if;
  insert into public.class_members (teacher_id, student_id) values (tid, uid) on conflict do nothing;
  return public.quiz_person(tid);
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_users(text)', 'admin_set_role(uuid, text)', 'class_join(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
