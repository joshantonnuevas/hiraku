-- Live chat. Run once in the Supabase SQL Editor (safe to re-run). Needs 2026-12-01-rate-limit-everything.sql first.
-- * Messages are pushed to the browser over a WebSocket (Supabase Realtime); nothing polls.
-- * Only signed-in players can read or send. Sending goes through send_chat(), never a direct insert:
--   the server sets the time and the name/photo, trims the text and allows 1 to 300 characters.
-- * Rate limit: 10 messages a minute, with the same "Rate limited" growing lockout as everything else.
-- * Messages older than 30 days are cleaned up automatically.

create table if not exists public.chat_messages (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  username     text not null,
  display_name text not null,
  avatar_url   text,
  body         text not null check (char_length(body) between 1 and 300),
  created_at   timestamptz not null default now()
);
create index if not exists chat_messages_time on public.chat_messages (created_at desc);
alter table public.chat_messages enable row level security;
revoke all on public.chat_messages from public, anon, authenticated;
grant select on public.chat_messages to authenticated;
drop policy if exists "signed-in players read chat" on public.chat_messages;
create policy "signed-in players read chat" on public.chat_messages for select to authenticated using (true);

create or replace function public.send_chat(p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.profiles; msg text; new_id bigint;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'chat', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  -- No control characters, collapse runs of blank lines, trim.
  msg := btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '[\x00-\x09\x0B-\x1F\x7F]', '', 'g'), '\n{3,}', E'\n\n', 'g'));
  if char_length(msg) = 0 then raise exception 'Message is empty.'; end if;
  if char_length(msg) > 300 then raise exception 'Messages can be at most 300 characters.'; end if;
  select * into pr from public.profiles where id = uid;
  if not found then raise exception 'Please log in again.'; end if;
  insert into public.chat_messages (user_id, username, display_name, avatar_url, body)
  values (uid, pr.username, pr.display_name, pr.avatar_url, msg) returning id into new_id;
  delete from public.chat_messages where created_at < now() - interval '30 days';
  return jsonb_build_object('id', new_id);
end $$;
revoke execute on function public.send_chat(text) from public, anon;
grant execute on function public.send_chat(text) to authenticated;

-- Turn on live updates for the table (Supabase Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages') then
    execute 'alter publication supabase_realtime add table public.chat_messages';
  end if;
end $$;
