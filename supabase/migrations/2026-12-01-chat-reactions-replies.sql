-- Live chat reactions and replies. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-live-chat.sql and 2026-12-01-no-client-date.sql first.
-- * Reactions: a fixed set of six (👍 ❤️ 😂 😮 😢 🎉). Each player can add each one once per message;
--   tapping it again takes it back. Only through toggle_reaction(), 30 a minute, same "Rate limited" lockout.
-- * Replies: send_chat(p_body, p_reply_to). The message being replied to must still exist; its name and the
--   start of its text are copied onto the reply, so the quote still shows after the original is trimmed away.
-- * Both are pushed live over the Realtime WebSocket. Reactions are deleted along with their message
--   when the chat trims down to the newest 50.

alter table public.chat_messages add column if not exists reply_to   bigint;
alter table public.chat_messages add column if not exists reply_name text;
alter table public.chat_messages add column if not exists reply_body text;

create table if not exists public.chat_reactions (
  message_id bigint not null references public.chat_messages (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  emoji      text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🎉')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
alter table public.chat_reactions enable row level security;
alter table public.chat_reactions replica identity full; -- so a removed reaction reaches everyone live
revoke all on public.chat_reactions from public, anon, authenticated;
grant select on public.chat_reactions to authenticated;
drop policy if exists "signed-in players read reactions" on public.chat_reactions;
create policy "signed-in players read reactions" on public.chat_reactions for select to authenticated using (true);

drop function if exists public.send_chat(text);
create or replace function public.send_chat(p_body text, p_reply_to bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.profiles; msg text; new_id bigint; target public.chat_messages;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'chat', 10) then return jsonb_build_object('error', 'Rate limited'); end if;
  -- No control characters, collapse runs of blank lines, trim.
  msg := btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '[\x00-\x09\x0B-\x1F\x7F]', '', 'g'), '\n{3,}', E'\n\n', 'g'));
  if char_length(msg) = 0 then raise exception 'Message is empty.'; end if;
  if char_length(msg) > 300 then raise exception 'Messages can be at most 300 characters.'; end if;
  if p_reply_to is not null then
    select * into target from public.chat_messages where id = p_reply_to;
    if not found then raise exception 'That message is no longer available.'; end if;
  end if;
  select * into pr from public.profiles where id = uid;
  if not found then raise exception 'Please log in again.'; end if;
  insert into public.chat_messages (user_id, username, display_name, avatar_url, body, reply_to, reply_name, reply_body)
  values (uid, pr.username, pr.display_name, pr.avatar_url, msg, target.id, target.display_name, left(target.body, 100))
  returning id into new_id;
  -- Keep only the newest 50 messages (their reactions go with them).
  delete from public.chat_messages where created_at < now() - interval '30 days';
  delete from public.chat_messages where id < (select min(id) from (select id from public.chat_messages order by id desc limit 50) t);
  return jsonb_build_object('id', new_id);
end $$;
revoke execute on function public.send_chat(text, bigint) from public, anon;
grant execute on function public.send_chat(text, bigint) to authenticated;

create or replace function public.toggle_reaction(p_message bigint, p_emoji text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.rate_ok(uid, 'react', 30) then return jsonb_build_object('error', 'Rate limited'); end if;
  if p_emoji is null or p_emoji not in ('👍', '❤️', '😂', '😮', '😢', '🎉') then raise exception 'Unknown reaction'; end if;
  if not exists (select 1 from public.chat_messages where id = p_message) then raise exception 'That message is no longer available.'; end if;
  delete from public.chat_reactions where message_id = p_message and user_id = uid and emoji = p_emoji;
  if found then return jsonb_build_object('on', false); end if;
  insert into public.chat_reactions (message_id, user_id, emoji) values (p_message, uid, p_emoji);
  return jsonb_build_object('on', true);
end $$;
revoke execute on function public.toggle_reaction(bigint, text) from public, anon;
grant execute on function public.toggle_reaction(bigint, text) to authenticated;

-- Push reactions live too (Supabase Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_reactions') then
    execute 'alter publication supabase_realtime add table public.chat_reactions';
  end if;
end $$;
