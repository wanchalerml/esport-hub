-- Esport Hub — Realtime: Broadcast จากฐานข้อมูล + สิทธิ์ห้องส่วนตัว (private channel)
-- topic: 'channel:<uuid>' (ห้องในเซิร์ฟเวอร์) · 'dm:<uuid>' (DM/กลุ่ม DM)
-- event: 'message' (insert/update/delete จาก trigger) · ฝั่ง client ใช้ topic เดียวกันส่ง 'typing' + Presence
-- ห่อด้วย DO: ฐานข้อมูลทดสอบในเครื่องไม่มี schema realtime

create function public.topic_allowed(p_topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_kind text := split_part(p_topic, ':', 1); v_id text := split_part(p_topic, ':', 2);
begin
  if v_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  if v_kind = 'channel' then return public.is_channel_member(v_id::uuid);
  elsif v_kind = 'dm' then return public.is_dm_member(v_id::uuid);
  end if;
  return false;
end $$;
revoke execute on function public.topic_allowed(text) from public, anon;
grant execute on function public.topic_allowed(text) to authenticated;

create function public.messages_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.messages := coalesce(new, old);
begin
  perform realtime.send(
    jsonb_build_object(
      'op', tg_op,
      'id', r.id, 'channel_id', r.channel_id, 'dm_thread_id', r.dm_thread_id,
      'author_id', r.author_id, 'content', r.content, 'attachments', r.attachments,
      'sticker_id', r.sticker_id, 'reply_to', r.reply_to,
      'edited_at', r.edited_at, 'deleted_at', r.deleted_at, 'created_at', r.created_at
    ),
    'message',
    case when r.channel_id is not null then 'channel:' || r.channel_id else 'dm:' || r.dm_thread_id end,
    true
  );
  return null;
end $$;
revoke execute on function public.messages_broadcast() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'realtime') then
    execute 'create trigger messages_broadcast after insert or update on public.messages
             for each row execute function public.messages_broadcast()';
    execute $p$create policy hub_rt_read on realtime.messages for select to authenticated
             using (public.topic_allowed(realtime.topic()))$p$;
    execute $p$create policy hub_rt_write on realtime.messages for insert to authenticated
             with check (extension in ('broadcast', 'presence') and public.topic_allowed(realtime.topic()))$p$;
  end if;
end $$;
