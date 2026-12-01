-- Make Classic (orange) the default color theme. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-color-theme.sql first.
-- An empty theme now means "not picked yet", which shows Classic. Everyone who still has the old
-- automatic Sakura value is moved to "not picked", so they get Classic too.

alter table public.profiles alter column palette drop not null;
alter table public.profiles alter column palette set default null;
update public.profiles set palette = null where palette = 'sakura';
