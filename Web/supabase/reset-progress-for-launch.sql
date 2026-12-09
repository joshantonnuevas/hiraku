-- Launch reset. Run once in the Supabase SQL Editor when you're ready to go live.
-- KEEPS: every account and login, username, display name, photo, bio, daily goal setting,
--        leaderboard opt-out and time zone. The answer key (items) is untouched.
-- WIPES: XP and levels, all stats, kana mastery, personal bests, streaks and the study heatmap,
--        session history, rounds in progress, rate limits and lockouts, and the whole live chat.
-- This cannot be undone. It runs as one transaction: if anything fails, nothing changes.

begin;

update public.profiles set xp = 0, stats = '{}', kana_stats = '{}', best = '{}';
truncate public.activity, public.study_sessions, public.play_sessions,
         public.rate_hits, public.rate_limits,
         public.chat_reactions, public.chat_messages restart identity;

commit;

-- Check: every number below should be 0 except "players kept".
select (select count(*) from public.profiles) as players_kept,
       (select count(*) from public.profiles where xp <> 0 or stats <> '{}' or kana_stats <> '{}' or best <> '{}') as profiles_with_progress,
       (select count(*) from public.activity) as study_days,
       (select count(*) from public.study_sessions) as sessions,
       (select count(*) from public.play_sessions) as rounds,
       (select count(*) from public.rate_limits) + (select count(*) from public.rate_hits) as rate_limit_rows,
       (select count(*) from public.chat_messages) + (select count(*) from public.chat_reactions) as chat_rows;
