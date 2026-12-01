-- Fix: "The leaderboard could not be loaded". Run once in the Supabase SQL Editor (safe to re-run).
-- The leaderboard was marked STABLE, so Supabase runs it in a read-only transaction. Since the rate limit
-- was added it has to record each call, and that write was refused. Marking it VOLATILE allows the write.
alter function public.leaderboard(text) volatile;
