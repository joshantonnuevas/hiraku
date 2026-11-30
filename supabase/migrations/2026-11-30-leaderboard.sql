-- Leaderboard: ranks players by XP the server awarded (weekly or all time).
-- Only public fields leave the database: rank, display name, username, photo, level XP and points.
-- Players can hide themselves with profiles.on_leaderboard. Safe to re-run.

alter table public.profiles add column if not exists on_leaderboard boolean not null default true;
grant update (display_name, bio, daily_goal, avatar_url, on_leaderboard) on public.profiles to authenticated;
create index if not exists study_sessions_time on public.study_sessions (created_at);

create or replace function public.leaderboard(p_period text default 'week')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  res jsonb;
begin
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

revoke execute on function public.leaderboard(text) from public, anon;
grant execute on function public.leaderboard(text) to authenticated;
