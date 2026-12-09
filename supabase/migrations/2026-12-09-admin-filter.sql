-- Admin page: filter players by Students or Teachers.
-- Run once in the Supabase SQL Editor (safe to re-run). Needs 2026-12-09-admin-role.sql first.
-- Until it is run, the Admin page still works and filters the first 100 players in the browser.

drop function if exists public.admin_users(text);
create or replace function public.admin_users(p_search text default '', p_role text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := public.admin_caller(); q text := lower(trim(coalesce(p_search, '')));
begin
  if not public.rate_ok(uid, 'admin', 60) then return jsonb_build_object('error', 'Rate limited'); end if;
  if p_role is not null and p_role not in ('student', 'teacher') then return jsonb_build_object('error', 'Choose Student or Teacher.'); end if;
  q := replace(replace(replace(trim(leading '@' from q), '\', '\\'), '%', '\%'), '_', '\_');
  return jsonb_build_object(
    'teachers', (select count(*) from public.profiles where role = 'teacher'),
    'total', (select count(*) from public.profiles),
    'users', coalesce((select jsonb_agg(u order by (u ->> 'role') = 'teacher' desc, lower(u ->> 'name')) from (
      select jsonb_build_object('id', p.id, 'username', p.username, 'name', p.display_name, 'avatar', p.avatar_url,
               'role', p.role, 'admin', p.is_admin, 'me', p.id = uid, 'joined', p.created_at) u
        from public.profiles p
       where (q = '' or lower(p.username) like '%' || q || '%' or lower(p.display_name) like '%' || q || '%')
         and (p_role is null or p.role = p_role)
       order by p.role = 'teacher' desc, lower(p.display_name)
       limit 100) s), '[]'::jsonb));
end $$;
revoke execute on function public.admin_users(text, text) from public, anon;
grant execute on function public.admin_users(text, text) to authenticated;
