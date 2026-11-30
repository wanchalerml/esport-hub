-- Esport Hub — เฟส 0: ตารางหลัก + RLS ทุกตาราง
-- ห้ามแก้ไฟล์นี้หลัง apply แล้ว ให้สร้าง migration ใหม่แทน
-- กติกา: RPC = security definer + set search_path = '' · อ้างชื่อเต็ม schema ทุกที่

create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────── โซนประเทศ ─────────────────────────
create table public.country_zones (
  code     text primary key check (code ~ '^[a-z_]{2,16}$'),
  name_th  text not null,
  name_en  text not null,
  sort     int  not null default 100
);
insert into public.country_zones (code, name_th, name_en, sort) values
  ('th', 'ไทย', 'Thailand', 1),
  ('vn', 'เวียดนาม', 'Vietnam', 10),
  ('id', 'อินโดนีเซีย', 'Indonesia', 11),
  ('ph', 'ฟิลิปปินส์', 'Philippines', 12),
  ('my', 'มาเลเซีย', 'Malaysia', 13),
  ('sg', 'สิงคโปร์', 'Singapore', 14),
  ('la', 'ลาว', 'Laos', 15),
  ('kh', 'กัมพูชา', 'Cambodia', 16),
  ('mm', 'เมียนมา', 'Myanmar', 17),
  ('jp', 'ญี่ปุ่น', 'Japan', 30),
  ('kr', 'เกาหลีใต้', 'South Korea', 31),
  ('tw', 'ไต้หวัน', 'Taiwan', 32),
  ('global', 'ทั่วโลก', 'Global', 99);

-- ───────────────────────── ผู้ใช้ ─────────────────────────
create table public.profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  username             text unique check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name         text check (char_length(display_name) between 1 and 40),
  avatar_url           text,
  country_zone         text references public.country_zones (code),
  birth_date           date,
  -- คำนวณโดย trigger จาก birth_date (ไม่ให้ผู้ใช้ตั้งเอง)
  age_group            text not null default 'unknown'
                       check (age_group in ('unknown', 'teen', 'adult')),
  -- teen-by-default: ปิด DM จากคนแปลกหน้าตั้งแต่แรก · teen เปิดไม่ได้ (บังคับใน trigger)
  allow_stranger_dm    boolean not null default false,
  onboarded_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ผู้ดูแลระบบ (ดูคิวรีวิวรายงาน) — เพิ่มด้วยมือผ่าน SQL เท่านั้น
create table public.app_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);

-- ───────────────────────── เซิร์ฟเวอร์ ─────────────────────────
create table public.servers (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users (id) on delete restrict,
  name          text not null check (char_length(name) between 2 and 60),
  description   text check (char_length(description) <= 500),
  icon_url      text,
  country_zone  text not null references public.country_zones (code),
  -- แสดงในหน้า Discover หรือไม่
  is_discoverable boolean not null default false,
  member_count  int not null default 0,
  created_at    timestamptz not null default now()
);
create index servers_discover_idx on public.servers (country_zone, member_count desc) where is_discoverable;

-- บทบาทของแต่ละเซิร์ฟเวอร์ (เฟส 1 มี owner/admin/member ที่ระบบสร้างให้ · เฟสหลังเพิ่มบทบาทเองได้)
create table public.roles (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.servers (id) on delete cascade,
  key        text not null check (key in ('owner', 'admin', 'member')),
  name       text not null check (char_length(name) between 1 and 32),
  color      text check (color ~ '^#[0-9a-fA-F]{6}$'),
  position   int not null default 0,
  created_at timestamptz not null default now(),
  unique (server_id, key)
);

create table public.members (
  server_id  uuid not null references public.servers (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'admin', 'member')),
  nickname   text check (char_length(nickname) between 1 and 32),
  joined_at  timestamptz not null default now(),
  primary key (server_id, user_id)
);
create index members_user_idx on public.members (user_id);
-- เซิร์ฟเวอร์ละ 1 owner
create unique index members_one_owner on public.members (server_id) where role = 'owner';

create table public.channels (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.servers (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 32 and name !~ '\s'),
  kind       text not null default 'text' check (kind in ('text')),
  topic      text check (char_length(topic) <= 300),
  position   int not null default 0,
  created_at timestamptz not null default now()
);
create index channels_server_idx on public.channels (server_id, position);

create table public.invites (
  code       text primary key default encode(extensions.gen_random_bytes(6), 'hex'),
  server_id  uuid not null references public.servers (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  max_uses   int check (max_uses is null or max_uses > 0),
  uses       int not null default 0,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index invites_server_idx on public.invites (server_id);

-- ───────────────────────── DM ─────────────────────────
create table public.dm_threads (
  id         uuid primary key default gen_random_uuid(),
  is_group   boolean not null default false,
  name       text check (char_length(name) between 1 and 60),
  created_by uuid references auth.users (id) on delete set null,
  -- กันห้อง 1:1 ซ้ำ: '<uuid เล็ก>:<uuid ใหญ่>'
  pair_key   text unique,
  created_at timestamptz not null default now(),
  check ((is_group and pair_key is null) or (not is_group and pair_key is not null))
);

create table public.dm_members (
  thread_id  uuid not null references public.dm_threads (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  joined_at  timestamptz not null default now(),
  primary key (thread_id, user_id)
);
create index dm_members_user_idx on public.dm_members (user_id);

-- ───────────────────────── สติกเกอร์ ─────────────────────────
create table public.sticker_packs (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name        text not null,
  -- เฟสนี้มีแต่แพ็กฟรี (ห้ามระบบรับเงิน)
  is_free     boolean not null default true check (is_free),
  is_published boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.stickers (
  id         uuid primary key default gen_random_uuid(),
  pack_id    uuid not null references public.sticker_packs (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 32),
  -- object key ใน Cloudflare R2 เช่น 'packs/starter/gg.webp'
  r2_key     text not null unique,
  position   int not null default 0,
  created_at timestamptz not null default now()
);
create index stickers_pack_idx on public.stickers (pack_id, position);

-- ───────────────────────── ข้อความ ─────────────────────────
create table public.messages (
  id           uuid primary key default gen_random_uuid(),
  channel_id   uuid references public.channels (id) on delete cascade,
  dm_thread_id uuid references public.dm_threads (id) on delete cascade,
  author_id    uuid references auth.users (id) on delete set null,
  content      text check (char_length(content) <= 4000),
  -- [{ "path": "...", "w": 0, "h": 0, "mime": "image/webp" }] ใน Storage/R2
  attachments  jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10),
  sticker_id   uuid references public.stickers (id) on delete set null,
  reply_to     uuid references public.messages (id) on delete set null,
  edited_at    timestamptz,
  deleted_at   timestamptz,
  created_at   timestamptz not null default now(),
  check (num_nonnulls(channel_id, dm_thread_id) = 1),
  check (deleted_at is not null or content is not null or sticker_id is not null or jsonb_array_length(attachments) > 0)
);
create index messages_channel_idx on public.messages (channel_id, created_at desc) where channel_id is not null;
create index messages_dm_idx on public.messages (dm_thread_id, created_at desc) where dm_thread_id is not null;

-- ยังไม่อ่าน: เก็บเวลาที่อ่านล่าสุดต่อห้อง
create table public.read_states (
  user_id      uuid not null references auth.users (id) on delete cascade,
  channel_id   uuid references public.channels (id) on delete cascade,
  dm_thread_id uuid references public.dm_threads (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  check (num_nonnulls(channel_id, dm_thread_id) = 1)
);
create unique index read_states_channel_uq on public.read_states (user_id, channel_id) where channel_id is not null;
create unique index read_states_dm_uq on public.read_states (user_id, dm_thread_id) where dm_thread_id is not null;

-- ───────────────────────── รายงาน ─────────────────────────
create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users (id) on delete set null,
  target_type text not null check (target_type in ('message', 'user', 'server')),
  target_id   uuid not null,
  reason      text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'minor_safety', 'violence', 'scam', 'other')),
  details     text check (char_length(details) <= 1000),
  -- ภาพข้อความตอนรายงาน (กันผู้กระทำลบหลักฐาน)
  snapshot    jsonb,
  status      text not null default 'open' check (status in ('open', 'reviewing', 'actioned', 'dismissed')),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 1000),
  created_at  timestamptz not null default now()
);
create index reports_queue_idx on public.reports (status, created_at);

-- ═════════════════════════ ฟังก์ชันช่วย RLS ═════════════════════════
-- security definer เพื่อไม่ให้ policy เรียกวนกันเอง (เช่น members ↔ members)

create function public.is_app_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid());
$$;

create function public.server_role(p_server uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.members where server_id = p_server and user_id = auth.uid();
$$;

create function public.is_server_member(p_server uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where server_id = p_server and user_id = auth.uid());
$$;

create function public.is_server_admin(p_server uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members
                 where server_id = p_server and user_id = auth.uid() and role in ('owner', 'admin'));
$$;

create function public.is_channel_member(p_channel uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.channels c
                 join public.members m on m.server_id = c.server_id
                 where c.id = p_channel and m.user_id = auth.uid());
$$;

create function public.is_dm_member(p_thread uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_members where thread_id = p_thread and user_id = auth.uid());
$$;

-- บล็อกกันไม่ว่าฝั่งไหนบล็อก
create function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks
                 where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

create function public.shares_server(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m1
                 join public.members m2 on m2.server_id = m1.server_id
                 where m1.user_id = a and m2.user_id = b);
$$;

-- ═════════════════════════ Triggers ═════════════════════════

-- สร้าง profile อัตโนมัติเมื่อสมัคร
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name',
                  split_part(new.email, '@', 1), 'player'), 40),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- age_group จาก birth_date + บังคับ teen ห้ามเปิด DM คนแปลกหน้า
create function public.profiles_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare v_age int;
begin
  if new.birth_date is null then
    new.age_group := 'unknown';
  else
    if new.birth_date > current_date then
      raise exception 'birth_date_in_future' using errcode = '22023';
    end if;
    v_age := extract(year from age(current_date, new.birth_date))::int;
    if v_age < 13 then
      raise exception 'under_minimum_age' using errcode = '22023';
    end if;
    new.age_group := case when v_age < 18 then 'teen' else 'adult' end;
  end if;
  -- วันเกิดตั้งได้ครั้งเดียว (กันเด็กแก้อายุเพื่อปลดล็อก) · แอดมินแก้ผ่าน SQL
  if tg_op = 'UPDATE' and old.birth_date is not null and new.birth_date is distinct from old.birth_date
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and auth.uid() is not null then
    raise exception 'birth_date_locked' using errcode = '42501';
  end if;
  if new.age_group <> 'adult' then
    new.allow_stranger_dm := false;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_before_write before insert or update on public.profiles
  for each row execute function public.profiles_before_write();

-- member_count
create function public.members_count_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.servers set member_count = member_count + 1 where id = new.server_id;
  elsif tg_op = 'DELETE' then
    update public.servers set member_count = greatest(member_count - 1, 0) where id = old.server_id;
  end if;
  return null;
end $$;
create trigger members_count_sync after insert or delete on public.members
  for each row execute function public.members_count_sync();

-- ข้อความ: แก้ได้เฉพาะ content (ตั้ง edited_at ให้) · ลบ = soft delete ผ่าน delete_message()
create function public.messages_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.channel_id is distinct from old.channel_id or new.dm_thread_id is distinct from old.dm_thread_id
     or new.author_id is distinct from old.author_id or new.created_at is distinct from old.created_at
     or new.sticker_id is distinct from old.sticker_id or new.attachments is distinct from old.attachments
     or new.reply_to is distinct from old.reply_to then
    raise exception 'immutable_message_fields' using errcode = '42501';
  end if;
  if old.deleted_at is not null then
    raise exception 'message_deleted' using errcode = '42501';
  end if;
  if new.content is distinct from old.content and new.deleted_at is null then
    new.edited_at := now();
  end if;
  return new;
end $$;
create trigger messages_before_update before update on public.messages
  for each row execute function public.messages_before_update();

-- ═════════════════════════ RPC ═════════════════════════

-- โปรไฟล์ตัวเอง (รวม birth_date ซึ่งคนอื่นอ่านไม่ได้)
create function public.get_my_profile() returns public.profiles
language sql stable security definer set search_path = '' as $$
  select * from public.profiles where id = auth.uid();
$$;

-- ขั้น onboarding: วันเกิด (ครั้งเดียว) + โซน + ชื่อผู้ใช้
create function public.complete_onboarding(p_birth_date date, p_country_zone text, p_username text, p_display_name text)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare v public.profiles;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  update public.profiles set
    birth_date   = coalesce(birth_date, p_birth_date),
    country_zone = p_country_zone,
    username     = lower(p_username),
    display_name = coalesce(nullif(trim(p_display_name), ''), display_name),
    onboarded_at = coalesce(onboarded_at, now())
  where id = auth.uid()
  returning * into v;
  return v;
end $$;

create function public.create_server(p_name text, p_country_zone text, p_description text default null, p_discoverable boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  insert into public.servers (owner_id, name, description, country_zone, is_discoverable)
  values (auth.uid(), trim(p_name), p_description, p_country_zone, p_discoverable)
  returning id into v_id;
  insert into public.roles (server_id, key, name, position) values
    (v_id, 'owner', 'Owner', 0), (v_id, 'admin', 'Admin', 1), (v_id, 'member', 'Member', 2);
  insert into public.members (server_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.channels (server_id, name, position) values (v_id, 'general', 0);
  return v_id;
end $$;

-- เข้าเซิร์ฟเวอร์ด้วยลิงก์เชิญ (ล็อกแถว invite กันใช้เกิน max_uses)
create function public.join_server(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.invites;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v from public.invites where code = p_code for update;
  if not found or v.revoked_at is not null or (v.expires_at is not null and v.expires_at < now())
     or (v.max_uses is not null and v.uses >= v.max_uses) then
    raise exception 'invite_invalid' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.members where server_id = v.server_id and user_id = auth.uid()) then
    return v.server_id;
  end if;
  insert into public.members (server_id, user_id, role) values (v.server_id, auth.uid(), 'member');
  update public.invites set uses = uses + 1 where code = v.code;
  return v.server_id;
end $$;

-- เข้าเซิร์ฟเวอร์สาธารณะจากหน้า Discover
create function public.join_discoverable_server(p_server uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.servers where id = p_server and is_discoverable) then
    raise exception 'server_not_discoverable' using errcode = 'P0002';
  end if;
  insert into public.members (server_id, user_id, role) values (p_server, auth.uid(), 'member')
  on conflict do nothing;
  return p_server;
end $$;

create function public.leave_server(p_server uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.server_role(p_server) = 'owner' then
    raise exception 'owner_cannot_leave' using errcode = '42501';
  end if;
  delete from public.members where server_id = p_server and user_id = auth.uid();
end $$;

-- ตั้งบทบาท: owner ตั้ง admin/member ได้ · admin เตะ member ได้ (ใน kick_member)
create function public.set_member_role(p_server uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.server_role(p_server) is distinct from 'owner' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'member') or p_user = auth.uid() then
    raise exception 'invalid_role_change' using errcode = '22023';
  end if;
  update public.members set role = p_role where server_id = p_server and user_id = p_user and role <> 'owner';
end $$;

create function public.kick_member(p_server uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_my text := public.server_role(p_server);
  v_their text;
begin
  select role into v_their from public.members where server_id = p_server and user_id = p_user;
  if v_their is null then return; end if;
  if v_my = 'owner' and v_their <> 'owner' or v_my = 'admin' and v_their = 'member' then
    delete from public.members where server_id = p_server and user_id = p_user;
  else
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

-- DM 1:1 — teen-by-default: ถ้าอีกฝ่ายไม่เปิด DM คนแปลกหน้า ต้องอยู่เซิร์ฟเวอร์เดียวกัน
-- teen ทักผู้ใหญ่ที่ไม่ได้อยู่เซิร์ฟเวอร์เดียวกันไม่ได้ด้วย
create function public.can_dm(p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_from <> p_to
     and not public.is_blocked_between(p_from, p_to)
     and (
       public.shares_server(p_from, p_to)
       or exists (
         select 1 from public.profiles a, public.profiles b
         where a.id = p_from and b.id = p_to
           and a.age_group = 'adult' and b.age_group = 'adult' and b.allow_stranger_dm
       )
     );
$$;

create function public.start_dm(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_key text; v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.can_dm(auth.uid(), p_user) then
    raise exception 'dm_not_allowed' using errcode = '42501';
  end if;
  v_key := least(auth.uid()::text, p_user::text) || ':' || greatest(auth.uid()::text, p_user::text);
  select id into v_id from public.dm_threads where pair_key = v_key;
  if v_id is null then
    insert into public.dm_threads (is_group, created_by, pair_key) values (false, auth.uid(), v_key)
    on conflict (pair_key) do nothing returning id into v_id;
    if v_id is null then
      select id into v_id from public.dm_threads where pair_key = v_key;
    else
      insert into public.dm_members (thread_id, user_id) values (v_id, auth.uid()), (v_id, p_user);
    end if;
  end if;
  return v_id;
end $$;

-- กลุ่ม DM สูงสุด 10 คน · ผู้สร้างต้อง DM ทุกคนได้
create function public.create_group_dm(p_users uuid[], p_name text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; u uuid; v_users uuid[];
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select array_agg(distinct x) into v_users from unnest(p_users) x where x <> auth.uid();
  if v_users is null or cardinality(v_users) < 2 or cardinality(v_users) > 9 then
    raise exception 'group_size_invalid' using errcode = '22023';
  end if;
  foreach u in array v_users loop
    if not public.can_dm(auth.uid(), u) then
      raise exception 'dm_not_allowed' using errcode = '42501';
    end if;
  end loop;
  insert into public.dm_threads (is_group, name, created_by) values (true, p_name, auth.uid()) returning id into v_id;
  insert into public.dm_members (thread_id, user_id)
    select v_id, x from unnest(v_users || auth.uid()) x;
  return v_id;
end $$;

-- ลบข้อความ: ผู้เขียน หรือ admin/owner ของเซิร์ฟเวอร์ (soft delete เก็บไว้ให้คิวรีวิว)
create function public.delete_message(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.messages; v_server uuid;
begin
  select * into v from public.messages where id = p_id;
  if not found or v.deleted_at is not null then return; end if;
  if v.channel_id is not null then
    select server_id into v_server from public.channels where id = v.channel_id;
  end if;
  if v.author_id = auth.uid() or (v_server is not null and public.is_server_admin(v_server)) or public.is_app_admin() then
    update public.messages set deleted_at = now(), content = null where id = p_id;
  else
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

create function public.mark_read(p_channel uuid default null, p_dm_thread uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_channel is not null and public.is_channel_member(p_channel) then
    insert into public.read_states (user_id, channel_id, last_read_at) values (auth.uid(), p_channel, now())
    on conflict (user_id, channel_id) where channel_id is not null do update set last_read_at = excluded.last_read_at;
  elsif p_dm_thread is not null and public.is_dm_member(p_dm_thread) then
    insert into public.read_states (user_id, dm_thread_id, last_read_at) values (auth.uid(), p_dm_thread, now())
    on conflict (user_id, dm_thread_id) where dm_thread_id is not null do update set last_read_at = excluded.last_read_at;
  end if;
end $$;

-- รายงาน: เก็บ snapshot ข้อความตอนรายงาน
create function public.submit_report(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_snap jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_target_type = 'message' then
    select to_jsonb(m) into v_snap from public.messages m
    where m.id = p_target_id
      and ((m.channel_id is not null and public.is_channel_member(m.channel_id))
        or (m.dm_thread_id is not null and public.is_dm_member(m.dm_thread_id)));
    if v_snap is null then raise exception 'target_not_visible' using errcode = '42501'; end if;
  end if;
  insert into public.reports (reporter_id, target_type, target_id, reason, details, snapshot)
  values (auth.uid(), p_target_type, p_target_id, p_reason, p_details, v_snap)
  returning id into v_id;
  return v_id;
end $$;

create function public.review_report(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_app_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('reviewing', 'actioned', 'dismissed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  update public.reports set status = p_status, review_note = p_note, reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id;
end $$;

-- ═════════════════════════ RLS ═════════════════════════
alter table public.country_zones enable row level security;
alter table public.profiles      enable row level security;
alter table public.app_admins    enable row level security;
alter table public.blocks        enable row level security;
alter table public.servers       enable row level security;
alter table public.roles         enable row level security;
alter table public.members       enable row level security;
alter table public.channels      enable row level security;
alter table public.invites       enable row level security;
alter table public.dm_threads    enable row level security;
alter table public.dm_members    enable row level security;
alter table public.sticker_packs enable row level security;
alter table public.stickers      enable row level security;
alter table public.messages      enable row level security;
alter table public.read_states   enable row level security;
alter table public.reports       enable row level security;

-- country_zones: ทุกคนอ่านได้
create policy zones_read on public.country_zones for select to anon, authenticated using (true);

-- profiles: ผู้ล็อกอินอ่านโปรไฟล์คนอื่นได้ (เฉพาะคอลัมน์สาธารณะ — ดู grant ด้านล่าง) · แก้เฉพาะของตัวเอง
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- app_admins: อ่านได้เฉพาะตัวเอง (ให้ UI รู้ว่าเป็นแอดมิน) · ไม่มี policy เขียน
create policy app_admins_read_self on public.app_admins for select to authenticated using (user_id = auth.uid());

-- blocks: เห็น/เพิ่ม/ลบ เฉพาะที่ตัวเองบล็อก
create policy blocks_read on public.blocks for select to authenticated using (blocker_id = auth.uid());
create policy blocks_insert on public.blocks for insert to authenticated with check (blocker_id = auth.uid());
create policy blocks_delete on public.blocks for delete to authenticated using (blocker_id = auth.uid());

-- servers: สมาชิกเห็น + เซิร์ฟเวอร์ discoverable ทุกคนที่ล็อกอินเห็น · สร้างผ่าน create_server() · owner/admin แก้
create policy servers_read on public.servers for select to authenticated
  using (is_discoverable or public.is_server_member(id) or public.is_app_admin());
create policy servers_update on public.servers for update to authenticated
  using (public.is_server_admin(id)) with check (public.is_server_admin(id));
create policy servers_delete on public.servers for delete to authenticated using (owner_id = auth.uid());

-- roles: สมาชิกอ่าน · owner แก้ชื่อ/สี
create policy roles_read on public.roles for select to authenticated using (public.is_server_member(server_id));
create policy roles_update on public.roles for update to authenticated
  using (public.server_role(server_id) = 'owner') with check (public.server_role(server_id) = 'owner');

-- members: สมาชิกในเซิร์ฟเวอร์เดียวกันเห็นกัน · เปลี่ยนผ่าน RPC · แก้ nickname ตัวเองได้
create policy members_read on public.members for select to authenticated using (public.is_server_member(server_id));
create policy members_update_self on public.members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- channels: สมาชิกอ่าน · owner/admin จัดการ
create policy channels_read on public.channels for select to authenticated using (public.is_server_member(server_id));
create policy channels_insert on public.channels for insert to authenticated with check (public.is_server_admin(server_id));
create policy channels_update on public.channels for update to authenticated
  using (public.is_server_admin(server_id)) with check (public.is_server_admin(server_id));
create policy channels_delete on public.channels for delete to authenticated using (public.is_server_admin(server_id));

-- invites: owner/admin สร้าง/เห็น/ยกเลิก · คนที่ได้ลิงก์ใช้ join_server() (ไม่ต้องเห็นตาราง)
create policy invites_read on public.invites for select to authenticated using (public.is_server_admin(server_id));
create policy invites_insert on public.invites for insert to authenticated
  with check (public.is_server_admin(server_id) and created_by = auth.uid() and uses = 0);
create policy invites_update on public.invites for update to authenticated
  using (public.is_server_admin(server_id)) with check (public.is_server_admin(server_id));

-- DM: สมาชิกห้องเท่านั้น · สร้างผ่าน start_dm()/create_group_dm()
create policy dm_threads_read on public.dm_threads for select to authenticated using (public.is_dm_member(id));
create policy dm_threads_update on public.dm_threads for update to authenticated
  using (is_group and public.is_dm_member(id)) with check (is_group and public.is_dm_member(id));
create policy dm_members_read on public.dm_members for select to authenticated using (public.is_dm_member(thread_id));
create policy dm_members_leave on public.dm_members for delete to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.dm_threads t where t.id = thread_id and t.is_group));

-- สติกเกอร์: แพ็กที่เผยแพร่แล้วทุกคนเห็น · เพิ่ม/แก้ผ่าน service role (แอดมินระบบ)
create policy sticker_packs_read on public.sticker_packs for select to anon, authenticated
  using (is_published or public.is_app_admin());
create policy stickers_read on public.stickers for select to anon, authenticated
  using (exists (select 1 from public.sticker_packs p where p.id = pack_id and (p.is_published or public.is_app_admin())));

-- messages
create policy messages_read on public.messages for select to authenticated using (
  (channel_id is not null and public.is_channel_member(channel_id))
  or (dm_thread_id is not null and public.is_dm_member(dm_thread_id))
);
create policy messages_insert on public.messages for insert to authenticated with check (
  author_id = auth.uid()
  and deleted_at is null and edited_at is null
  and (
    (channel_id is not null and public.is_channel_member(channel_id))
    or (
      dm_thread_id is not null and public.is_dm_member(dm_thread_id)
      -- DM 1:1: ส่งไม่ได้ถ้าฝั่งใดฝั่งหนึ่งบล็อก
      and not exists (
        select 1 from public.dm_members o
        join public.dm_threads t on t.id = o.thread_id
        where o.thread_id = dm_thread_id and o.user_id <> auth.uid()
          and not t.is_group and public.is_blocked_between(auth.uid(), o.user_id)
      )
    )
  )
  and (sticker_id is null or exists (
    select 1 from public.stickers s join public.sticker_packs p on p.id = s.pack_id
    where s.id = sticker_id and p.is_published))
);
-- แก้เฉพาะข้อความตัวเอง (trigger กันแก้ช่องอื่น) · ลบผ่าน delete_message()
create policy messages_update_own on public.messages for update to authenticated
  using (author_id = auth.uid() and deleted_at is null) with check (author_id = auth.uid() and deleted_at is null);

-- read_states: ของตัวเอง (เขียนผ่าน mark_read())
create policy read_states_own on public.read_states for select to authenticated using (user_id = auth.uid());

-- reports: ผู้รายงานเห็นของตัวเอง · แอดมินระบบเห็นทั้งหมด (คิวรีวิว) · สร้างผ่าน submit_report()
create policy reports_read on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_app_admin());

-- ═════════════════════════ สิทธิ์ระดับคอลัมน์ ═════════════════════════
-- birth_date / age_group / allow_stranger_dm ของคนอื่นห้ามอ่าน → ของตัวเองใช้ get_my_profile()
revoke all on public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, country_zone, created_at) on public.profiles to authenticated;
grant update (username, display_name, avatar_url, country_zone, allow_stranger_dm) on public.profiles to authenticated;

-- ตารางที่เปลี่ยนผ่าน RPC เท่านั้น: ไม่ให้ insert/delete ตรง
revoke insert, delete on public.servers, public.members, public.roles, public.dm_threads, public.reports, public.read_states
  from anon, authenticated;
revoke insert, update, delete on public.dm_members, public.app_admins, public.sticker_packs, public.stickers, public.country_zones
  from anon, authenticated;
grant delete on public.dm_members to authenticated;
grant delete on public.servers to authenticated;
revoke update on public.messages from anon, authenticated;
grant update (content) on public.messages to authenticated;
revoke delete on public.messages from anon, authenticated;
revoke update on public.members from anon, authenticated;
grant update (nickname) on public.members to authenticated;
revoke update on public.invites from anon, authenticated;
grant update (revoked_at) on public.invites to authenticated;
revoke update on public.servers from anon, authenticated;
grant update (name, description, icon_url, country_zone, is_discoverable) on public.servers to authenticated;
revoke update on public.roles from anon, authenticated;
grant update (name, color) on public.roles to authenticated;
revoke update on public.channels from anon, authenticated;
grant update (name, topic, position) on public.channels to authenticated;
revoke update on public.dm_threads from anon, authenticated;
grant update (name) on public.dm_threads to authenticated;

-- ฟังก์ชัน: ไม่ให้ anon เรียก
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.handle_new_user(), public.profiles_before_write(),
  public.members_count_sync(), public.messages_before_update() from authenticated;
