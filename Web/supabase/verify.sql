-- Run in the Supabase SQL Editor to check the database is locked down. Every row should say OK.
select 'record_progress is gone' as check,
       case when count(*) = 0 then 'OK' else 'FAIL: still exists: ' || string_agg(p.oid::regprocedure::text, ', ') end as result
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'record_progress'
union all
select 'function ' || f || ' exists, callable only when signed in',
       case when p.oid is null then 'FAIL: missing'
            when not has_function_privilege('authenticated', p.oid, 'execute') then 'FAIL: signed-in users cannot call it'
            when has_function_privilege('anon', p.oid, 'execute') then 'FAIL: anonymous visitors can call it'
            else 'OK' end
  from unnest(array['start_session', 'submit_answer', 'session_hint', 'finish_session']) as f
  left join pg_proc p on p.proname = f and p.pronamespace = 'public'::regnamespace
union all
select 'table ' || tname || ' hidden from the browser',
       case when has_table_privilege('authenticated', 'public.' || tname, 'select')
              or has_table_privilege('anon', 'public.' || tname, 'select')
              or has_table_privilege('authenticated', 'public.' || tname, 'update') then 'FAIL: readable or writable from the browser'
            else 'OK' end
  from unnest(array['items', 'play_sessions']) as tname
union all
select 'answer key loaded', case when count(*) >= 388 then 'OK (' || count(*) || ' items)' else 'FAIL: only ' || count(*) || ' items' end from public.items
union all
select 'answers are stored with what was typed',
       case when pg_get_functiondef('public.submit_answer(uuid,int,text,int)'::regprocedure) like '%''a'', p_answer%' then 'OK' else 'FAIL: run 2026-11-30-answer-log.sql' end
union all
select 'the server deals the cards (no client-chosen items)',
       case when exists (select 1 from pg_proc where proname = 'start_session' and pronamespace = 'public'::regnamespace and pg_get_function_arguments(oid) like '%p_items%')
            then 'FAIL: old start_session still exists'
            when exists (select 1 from pg_proc where proname = 'start_session' and pronamespace = 'public'::regnamespace and pg_get_function_arguments(oid) like '%p_options%')
            then 'OK' else 'FAIL: run 2026-11-30-server-deals.sql' end
union all
select 'daily XP cap in place',
       case when pg_get_functiondef(coalesce(to_regprocedure('public.finish_session(uuid)'), to_regprocedure('public.finish_session(uuid,date)'))) like '%1000 - xp_24h%' then 'OK' else 'FAIL: run 2026-11-30-server-deals.sql' end
union all
select 'leaderboard ready (signed-in players only)',
       case when to_regprocedure('public.leaderboard(text)') is null then 'FAIL: run 2026-11-30-leaderboard.sql'
            when has_function_privilege('anon', 'public.leaderboard(text)', 'execute') then 'FAIL: anonymous visitors can call it'
            else 'OK' end
union all
select 'flashcards give no XP (challenges only)',
       case when pg_get_functiondef(coalesce(to_regprocedure('public.finish_session(uuid)'), to_regprocedure('public.finish_session(uuid,date)'))) like '%when p_mode = ''challenge'' then v_ok * 3%' then 'OK' else 'FAIL: run 2026-11-30-flashcards-no-xp.sql' end
union all
select 'server decides study dates and answer times',
       case when to_regprocedure('public.finish_session(uuid,date)') is not null
              or to_regprocedure('public.finish_session(uuid)') is null
              or pg_get_functiondef('public.finish_session(uuid)'::regprocedure) not like '%s.started_at at time zone tz%'
              or pg_get_functiondef('public.submit_answer(uuid,int,text,int)'::regprocedure) like '%greatest(coalesce(p_ms%'
            then 'FAIL: run 2026-12-01-server-time.sql and 2026-12-01-no-client-date.sql' else 'OK' end
union all
select 'up to 3 new rounds per minute, gentle lockout',
       case when pg_get_functiondef('public.start_session(text,text,text,jsonb)'::regprocedure) like '%rate_ok(uid, ''start'', 3)%'
             and pg_get_functiondef('public.rate_ok(uuid,text,int)'::regprocedure) like '%10 seconds%' then 'OK' else 'FAIL: run 2026-12-01-gentler-rate-limit.sql' end
union all
select 'rate limit with growing lockout',
       case when to_regclass('public.rate_limits') is null
              or pg_get_functiondef('public.start_session(text,text,text,jsonb)'::regprocedure) not like '%Rate limited%' then 'FAIL: run 2026-12-01-rate-limit-lockout.sql'
            when has_table_privilege('authenticated', 'public.rate_limits', 'select') or has_table_privilege('authenticated', 'public.rate_limits', 'update') then 'FAIL: rate_limits is readable or writable from the browser'
            else 'OK' end
union all
select 'every action is rate limited: ' || f,
       case when p.oid is null then 'FAIL: missing'
            when pg_get_functiondef(p.oid) not like '%rate_ok(%' then 'FAIL: run 2026-12-01-rate-limit-everything.sql'
            else 'OK' end
  from unnest(array['start_session', 'submit_answer', 'session_hint', 'finish_session', 'leaderboard', 'reset_progress', 'delete_account']) as f
  left join pg_proc p on p.proname = f and p.pronamespace = 'public'::regnamespace
union all
select 'live chat: send only through send_chat, signed-in readers only',
       case when to_regclass('public.chat_messages') is null or coalesce(to_regprocedure('public.send_chat(text,bigint)'), to_regprocedure('public.send_chat(text)')) is null then 'FAIL: run 2026-12-01-live-chat.sql'
            when has_table_privilege('authenticated', 'public.chat_messages', 'insert') or has_table_privilege('authenticated', 'public.chat_messages', 'update')
              or has_table_privilege('authenticated', 'public.chat_messages', 'delete') or has_table_privilege('anon', 'public.chat_messages', 'select') then 'FAIL: chat table is writable from the browser'
            when pg_get_functiondef(coalesce(to_regprocedure('public.send_chat(text,bigint)'), to_regprocedure('public.send_chat(text)'))) not like '%rate_ok(%' then 'FAIL: chat is not rate limited'
            else 'OK' end
union all
select 'live chat is pushed live (Realtime)',
       case when not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then 'OK (no Realtime here; skipped)'
            when exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'chat_messages') then 'OK'
            else 'FAIL: run 2026-12-01-live-chat.sql' end
union all
select 'live chat keeps only the newest 50 messages',
       case when pg_get_functiondef(coalesce(to_regprocedure('public.send_chat(text,bigint)'), to_regprocedure('public.send_chat(text)'))) like '%limit 50%' then 'OK' else 'FAIL: run 2026-12-01-no-client-date.sql' end
union all
select 'time zone is saved once, not writable from the browser',
       case when to_regprocedure('public.set_time_zone(text)') is null then 'FAIL: run 2026-12-01-no-client-date.sql'
            when has_column_privilege('authenticated', 'public.profiles', 'time_zone', 'update') then 'FAIL: time_zone is writable from the browser'
            else 'OK' end
union all
select 'chat reactions and replies',
       case when to_regclass('public.chat_reactions') is null or to_regprocedure('public.toggle_reaction(bigint,text)') is null
              or to_regprocedure('public.send_chat(text,bigint)') is null then 'FAIL: run 2026-12-01-chat-reactions-replies.sql'
            when to_regprocedure('public.send_chat(text)') is not null then 'FAIL: old send_chat(text) still exists'
            when has_table_privilege('authenticated', 'public.chat_reactions', 'insert') or has_table_privilege('authenticated', 'public.chat_reactions', 'delete')
              then 'FAIL: reactions are writable from the browser'
            when pg_get_functiondef('public.toggle_reaction(bigint,text)'::regprocedure) not like '%rate_ok(%' then 'FAIL: reactions are not rate limited'
            else 'OK' end
union all
select 'chat shows who reacted',
       case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'chat_reactions' and column_name = 'display_name')
             and pg_get_functiondef('public.toggle_reaction(bigint,text)'::regprocedure) like '%display_name%' then 'OK'
            else 'FAIL: run 2026-12-01-chat-reaction-names.sql' end
union all
select 'leaderboard can run (not read-only)',
       case when (select provolatile from pg_proc where oid = to_regprocedure('public.leaderboard(text)')) = 'v' then 'OK'
            else 'FAIL: run 2026-12-01-fix-leaderboard.sql' end
union all
select 'color theme saved per player',
       case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'palette')
             and has_column_privilege('authenticated', 'public.profiles', 'palette', 'update') then 'OK'
            else 'FAIL: run 2026-12-01-color-theme.sql' end
union all
select 'Classic is the default color theme',
       case when (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'palette') is null
             and (select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'palette') = 'YES'
            then 'OK' else 'FAIL: run 2026-12-01-classic-default.sql' end
union all
select 'first sign-in says Welcome, later ones Welcome back',
       case when to_regprocedure('public.first_login()') is not null
             and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'welcomed')
             and not has_column_privilege('authenticated', 'public.profiles', 'welcomed', 'update') then 'OK'
            else 'FAIL: run 2026-12-01-first-login.sql' end
union all
select 'teacher quizzes are set up and players cannot make themselves teachers',
       case when to_regprocedure('public.quiz_submit(uuid,jsonb)') is null or to_regclass('public.quiz_questions') is null then 'FAIL: run 2026-12-09-teacher-quizzes.sql'
            when has_column_privilege('authenticated', 'public.profiles', 'role', 'update') then 'FAIL: players can change their own role'
            when has_table_privilege('authenticated', 'public.quiz_questions', 'select') or has_table_privilege('authenticated', 'public.quiz_attempts', 'select')
              or has_table_privilege('authenticated', 'public.quiz_attempts', 'update') then 'FAIL: quiz tables are readable or writable from the browser'
            when has_function_privilege('anon', 'public.quiz_start(uuid)', 'execute') then 'FAIL: anonymous visitors can call quiz functions'
            else 'OK' end
union all
select 'admins are set only in SQL',
       case when to_regprocedure('public.admin_set_role(uuid,text)') is null then 'FAIL: run 2026-12-09-admin-role.sql'
            when to_regprocedure('public.admin_users(text,text)') is null then 'FAIL: run 2026-12-09-admin-filter.sql'
            when has_column_privilege('authenticated', 'public.profiles', 'is_admin', 'update') then 'FAIL: players can make themselves admin'
            when has_function_privilege('anon', 'public.admin_set_role(uuid,text)', 'execute') then 'FAIL: anonymous visitors can call admin functions'
            else 'OK' end
union all
select 'quiz deadlines, edit anytime, score release and classes',
       case when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quizzes' and column_name = 'closes_at') then 'FAIL: run 2026-12-09-quiz-deadlines.sql'
            when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quizzes' and column_name = 'score_mode')
              or to_regprocedure('public.quiz_set_score_mode(uuid,text)') is null then 'FAIL: run 2026-12-09-quiz-score-release.sql'
            when to_regclass('public.class_students') is null or to_regprocedure('public.class_list()') is null then 'FAIL: run 2026-12-09-many-classes.sql'
            when has_table_privilege('authenticated', 'public.class_students', 'select') or has_table_privilege('authenticated', 'public.classes', 'select') then 'FAIL: class tables are readable from the browser'
            when has_function_privilege('anon', 'public.quiz_set_score_mode(uuid,text)', 'execute') then 'FAIL: anonymous visitors can change score release'
            else 'OK' end;
