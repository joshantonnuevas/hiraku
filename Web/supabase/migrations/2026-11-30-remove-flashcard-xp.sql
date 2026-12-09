-- OPTIONAL, one time: takes back the XP that was already earned from flashcards,
-- so the leaderboard only reflects Reading Challenges. Run after 2026-11-30-flashcards-no-xp.sql.
-- Only sessions saved since the server started recording XP per session can be counted.
begin;
with fc as (
  select user_id, sum(xp)::int as xp from public.study_sessions
   where mode = 'flashcards' and xp > 0 group by user_id
)
update public.profiles p set xp = greatest(0, p.xp - fc.xp) from fc where fc.user_id = p.id;
update public.study_sessions set xp = 0 where mode = 'flashcards' and xp > 0;
commit;
