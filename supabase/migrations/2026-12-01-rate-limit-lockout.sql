-- Rate limit with a growing lockout. Run once in the Supabase SQL Editor (safe to re-run).
-- * One new round per minute. Starting sooner just says "Rate limited" (no countdown is shown).
-- * Every 3 tries while rate limited makes the lockout longer: 5 min, 15 min, 1 hour, 3 hours, then 6 hours.
-- * After 6 quiet hours with no blocked tries, it goes back to normal.
-- The refusal is returned as {"error": "Rate limited"} (not an exception) so the strike is actually saved.

create table if not exists public.rate_limits (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  strikes      int not null default 0,
  level        int not null default 0,
  locked_until timestamptz,
  last_strike  timestamptz
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;

create or replace function public.start_session(p_kind text, p_mode text, p_challenge_id text, p_options jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o jsonb := coalesce(p_options, '{}');
  src text := o ->> 'source';
  n int; items text[]; label text; recent int; hourly int; sid uuid; last_start timestamptz; rl public.rate_limits;
  sc text; d boolean; hd boolean; y boolean; cats text[]; all_cats int; day date; prev public.play_sessions;
begin
  if uid is null then raise exception 'Not signed in'; end if;

  -- Rate limit: one new round per minute, with a lockout that grows when someone keeps trying.
  insert into public.rate_limits (user_id) values (uid) on conflict (user_id) do nothing;
  select * into rl from public.rate_limits where user_id = uid for update;
  if rl.last_strike < now() - interval '6 hours' and (rl.locked_until is null or rl.locked_until < now()) then
    rl.strikes := 0; rl.level := 0;
  end if;
  select max(started_at), count(*)
    into last_start, hourly from public.play_sessions where user_id = uid and started_at > now() - interval '1 hour';
  if rl.locked_until > now() or last_start > now() - interval '1 minute' or hourly >= 60 then
    rl.strikes := rl.strikes + 1;
    if rl.strikes >= 3 then
      rl.level := least(rl.level + 1, 5); rl.strikes := 0;
      rl.locked_until := now() + (array['5 minutes', '15 minutes', '1 hour', '3 hours', '6 hours'])[rl.level]::interval;
    elsif rl.locked_until is null or rl.locked_until < now() then
      rl.locked_until := case when hourly >= 60 then now() + interval '1 minute' else last_start + interval '1 minute' end;
    end if;
    update public.rate_limits set strikes = rl.strikes, level = rl.level, locked_until = rl.locked_until, last_strike = now() where user_id = uid;
    return jsonb_build_object('error', 'Rate limited');
  end if;

  -- How many cards: 10, 20, 50 or all.
  n := case o ->> 'count' when '10' then 10 when '20' then 20 when '50' then 50 else 300 end;

  if p_kind = 'cards' then
    p_challenge_id := null;
    if p_mode is null or p_mode not in ('type', 'meaning', 'flip') then raise exception 'Invalid progress data'; end if;

    if src = 'kana' then
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      sc := o ->> 'script';
      if sc is null or sc not in ('hiragana', 'katakana', 'both') then raise exception 'Invalid progress data'; end if;
      d := coalesce((o ->> 'dakuten')::boolean, false); hd := coalesce((o ->> 'handakuten')::boolean, false); y := coalesce((o ->> 'yoon')::boolean, false);
      select array_agg(id) into items from (
        select id from public.items
         where pool = 'k'
           and ((script = 'h' and sc in ('hiragana', 'both')) or (script = 'k' and sc in ('katakana', 'both')))
           and (grp = 'basic' or (grp = 'dakuten' and d) or (grp = 'handakuten' and hd))
           and (not yoon or y)
         order by random() limit n) x;
      label := case sc when 'hiragana' then 'Hiragana' when 'katakana' then 'Katakana' else 'Hiragana + Katakana' end
            || case when d or hd or y then ' + ' || concat_ws(', ', case when d then 'Dakuten' end, case when hd then 'Handakuten' end, case when y then 'Combinations' end) else '' end;

    elsif src = 'kanji' then
      select array_agg(c.id order by c.id) into cats from public.item_cats c
       where jsonb_typeof(o -> 'cats') = 'array' and o -> 'cats' ? c.id;
      select count(*) into all_cats from public.item_cats;
      if cats is null then raise exception 'Invalid progress data'; end if;
      select array_agg(id) into items from (
        select id from public.items where pool = 'j' and cat = any (cats) order by random() limit n) x;
      label := 'N5 Kanji' || case when array_length(cats, 1) = all_cats then '' else
        ' · ' || (select string_agg(name, ', ' order by id) from public.item_cats where id = any (cats)) end;

    elsif src = 'weak' then
      -- The person's own trouble spots: up to 8 weakest kana/kanji, each twice.
      if p_mode = 'meaning' then raise exception 'Invalid progress data'; end if;
      select array_agg(id order by random()) into items from (
        select i.id from jsonb_each(coalesce((select kana_stats from public.profiles where id = uid), '{}')) e(k, v)
          join public.items i on i.id in ('k:' || e.k, 'j:' || e.k)
         where (v ->> 's')::int >= 3 and (v ->> 'c')::numeric / (v ->> 's')::int < 0.75
         order by (v ->> 'c')::numeric / (v ->> 's')::int limit 8) w, generate_series(1, 2);
      label := 'Trouble Spots Drill';

    elsif src = 'missed' then
      -- The cards answered wrong in one of the person's own finished sessions.
      begin
        select * into prev from public.play_sessions where id = (o ->> 'from')::uuid and user_id = uid and finished and kind = 'cards';
      exception when others then prev := null;
      end;
      if prev.id is null then raise exception 'Invalid progress data'; end if;
      p_mode := prev.mode;
      select array_agg(x.k order by random()) into items
        from jsonb_to_recordset(prev.results) as x(k text, ok boolean) where not x.ok;
      label := 'Missed Cards';
    else
      raise exception 'Invalid progress data';
    end if;

  elsif p_kind = 'challenge' then
    p_mode := 'type';
    if p_challenge_id = 'hiragana' then
      select array_agg(id) into items from (select id from public.items where pool = 'hw' order by random() limit 10) x;
      label := 'Hiragana Words';
    elsif p_challenge_id = 'katakana' then
      select array_agg(id) into items from (select id from public.items where pool = 'kw' order by random() limit 10) x;
      label := 'Katakana Words';
    elsif p_challenge_id = 'kanji' then
      select array_agg(id) into items from (select id from public.items where pool = 'j' order by random() limit 10) x;
      label := 'Kanji Words';
    elsif p_challenge_id = 'daily' then
      -- The same 8 words for everyone on a given day (the person's local date, within a day of the server's).
      day := current_date;
      begin
        if (o ->> 'day')::date between current_date - 1 and current_date + 1 then day := (o ->> 'day')::date; end if;
      exception when others then null;
      end;
      select array_agg(id) into items from (select id from public.items where pool in ('hw', 'kw') order by md5(day::text || id) limit 8) x;
      label := 'Daily Set';
    elsif p_challenge_id = 'sprint' then
      select array_agg(id order by random()) into items from public.items where pool in ('hw', 'kw');
      label := 'Time Attack';
    else
      raise exception 'Invalid progress data';
    end if;
  else
    raise exception 'Invalid progress data';
  end if;

  if items is null or array_length(items, 1) = 0 then raise exception 'Invalid progress data'; end if;
  delete from public.play_sessions where user_id = uid and not finished and started_at < now() - interval '1 day';
  insert into public.play_sessions (user_id, kind, mode, challenge_id, label, items)
  values (uid, p_kind, p_mode, p_challenge_id, label, items)
  returning id into sid;
  return jsonb_build_object('id', sid, 'items', to_jsonb(items), 'mode', p_mode, 'label', label);
end $$;

revoke execute on function public.start_session(text, text, text, jsonb) from public, anon;
grant execute on function public.start_session(text, text, text, jsonb) to authenticated;
