-- OPTIONAL, one time: removes study days that were faked by sending a past date.
-- A real study day always has a session saved on that day (give or take one day for time zones).
-- Any day in the heatmap without one is deleted, which also breaks streaks that relied on it.
begin;
delete from public.activity a
 where not exists (
   select 1 from public.study_sessions s
    where s.user_id = a.user_id
      and a.day between (s.created_at at time zone 'utc')::date - 1 and (s.created_at at time zone 'utc')::date + 1
 );
delete from public.study_sessions
 where day not between (created_at at time zone 'utc')::date - 1 and (created_at at time zone 'utc')::date + 1;
commit;
