-- Save each player's color theme. Run once in the Supabase SQL Editor (safe to re-run).
-- Sakura is the default. Players can only pick one of the five themes, and only for their own profile.

alter table public.profiles add column if not exists palette text not null default 'sakura';
alter table public.profiles drop constraint if exists profiles_palette_check;
alter table public.profiles add constraint profiles_palette_check check (palette in ('sakura', 'shu', 'ai', 'matcha', 'classic'));
grant update (display_name, bio, daily_goal, avatar_url, on_leaderboard, palette) on public.profiles to authenticated;
