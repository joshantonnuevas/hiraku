-- Show who reacted in the live chat. Run once in the Supabase SQL Editor (safe to re-run).
-- Needs 2026-12-01-chat-reactions-replies.sql first.
-- Each reaction now keeps the reactor's display name (set by the server), so the chat can show "You, Kenji".

alter table public.chat_reactions add column if not exists display_name text;
update public.chat_reactions r set display_name = p.display_name from public.profiles p where p.id = r.user_id and r.display_name is null;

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
  insert into public.chat_reactions (message_id, user_id, emoji, display_name)
  select p_message, uid, p_emoji, display_name from public.profiles where id = uid;
  return jsonb_build_object('on', true);
end $$;
revoke execute on function public.toggle_reaction(bigint, text) from public, anon;
grant execute on function public.toggle_reaction(bigint, text) to authenticated;
