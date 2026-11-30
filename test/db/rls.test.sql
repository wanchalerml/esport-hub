-- ทดสอบ RLS + RPC เฟส 0 (รันผ่าน test/db/run.sh)
\set ON_ERROR_STOP 1

-- ช่วยสลับผู้ใช้
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false);
  if p is null then execute 'set role anon'; else execute 'set role authenticated'; end if;
end $$;
create or replace function pg_temp.as_root() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
-- ต้อง error (คืน true ถ้า error ตามคาด)
create or replace function pg_temp.fails(sql text) returns boolean language plpgsql as $$
begin
  execute sql;
  return false;
exception when others then
  return true;
end $$;
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ผู้ใช้ทดสอบ
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@x.test', '{"full_name":"Alice"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@x.test', '{}'),
  ('00000000-0000-0000-0000-00000000000c', 'c@x.test', '{}'),
  ('00000000-0000-0000-0000-00000000000d', 'teen@x.test', '{}'),
  ('00000000-0000-0000-0000-00000000000e', 'admin@x.test', '{}');
insert into public.app_admins values ('00000000-0000-0000-0000-00000000000e');

select pg_temp.ok((select count(*) from public.profiles) = 5, 'trigger สร้าง profile ตอนสมัคร');
select pg_temp.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'Alice', 'ชื่อจาก OAuth metadata');

-- ── onboarding ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.complete_onboarding('1995-05-05', 'th', 'Alice_01', null);
select pg_temp.ok((public.get_my_profile()).age_group = 'adult', 'อายุ ≥18 = adult');
select pg_temp.ok((public.get_my_profile()).username = 'alice_01', 'username ตัวเล็ก');
select pg_temp.ok(pg_temp.fails($$update public.profiles set birth_date = '2012-01-01' where id = auth.uid()$$), 'แก้ birth_date ตรงไม่ได้ (column grant)');
select pg_temp.ok(pg_temp.fails($$select birth_date from public.profiles$$), 'อ่าน birth_date ของคนอื่นไม่ได้');
select pg_temp.ok(pg_temp.fails($$update public.profiles set age_group = 'adult' where id = auth.uid()$$), 'ตั้ง age_group เองไม่ได้');
update public.profiles set display_name = 'Alice!' where id = '00000000-0000-0000-0000-00000000000b';
select pg_temp.as_root();
select pg_temp.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b') is distinct from 'Alice!', 'แก้โปรไฟล์คนอื่นไม่ได้');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.complete_onboarding('1990-01-01', 'th', 'bob', 'Bob');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.complete_onboarding('1990-01-01', 'vn', 'carol', 'Carol');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok(pg_temp.fails($$select public.complete_onboarding((current_date - interval '10 years')::date, 'th', 'kid', null)$$), 'อายุ < 13 สมัครไม่ได้');
select public.complete_onboarding((current_date - interval '15 years')::date, 'th', 'teen01', 'Teen');
select pg_temp.ok((public.get_my_profile()).age_group = 'teen', 'อายุ 15 = teen');
select pg_temp.ok(pg_temp.fails($$select public.complete_onboarding('1990-01-01', 'th', 'teen01', null)$$) is false
  and (public.get_my_profile()).age_group = 'teen', 'onboarding ซ้ำไม่เปลี่ยนวันเกิด');
update public.profiles set allow_stranger_dm = true where id = auth.uid();
select pg_temp.ok((public.get_my_profile()).allow_stranger_dm = false, 'teen เปิด DM คนแปลกหน้าไม่ได้');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select public.complete_onboarding('1985-01-01', 'th', 'mod', 'Mod');

-- ── เซิร์ฟเวอร์ ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_server('Thai FPS', 'th', 'ทดสอบ', true) as s1 \gset
select public.create_server('Secret Club', 'th') as s2 \gset
select pg_temp.ok((select count(*) from public.channels where server_id = :'s1') = 1, 'สร้างห้อง general ให้');
select pg_temp.ok(public.server_role(:'s1') = 'owner', 'ผู้สร้าง = owner');
select pg_temp.ok((select count(*) from public.roles where server_id = :'s1') = 3, 'สร้างบทบาท owner/admin/member');
select pg_temp.ok(pg_temp.fails($$insert into public.servers (owner_id, name, country_zone) values (auth.uid(), 'x', 'th')$$), 'insert servers ตรงไม่ได้');
select pg_temp.ok(pg_temp.fails($$insert into public.members (server_id, user_id) values ('$$ || :'s2' || $$', '00000000-0000-0000-0000-00000000000b')$$), 'ยัดคนเข้าเซิร์ฟเวอร์ตรงไม่ได้');
insert into public.invites (server_id, created_by, max_uses) values (:'s2', auth.uid(), 1) returning code as inv \gset
select id as ch2 from public.channels where server_id = :'s2' \gset
select id as ch1 from public.channels where server_id = :'s1' \gset

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select count(*) from public.servers where id = :'s1') = 1, 'เห็นเซิร์ฟเวอร์ discoverable');
select pg_temp.ok((select count(*) from public.servers where id = :'s2') = 0, 'ไม่เห็นเซิร์ฟเวอร์ลับ');
select pg_temp.ok((select count(*) from public.channels where server_id = :'s2') = 0, 'ไม่เห็นห้องของเซิร์ฟเวอร์ที่ไม่ได้เป็นสมาชิก');
select pg_temp.ok((select count(*) from public.invites) = 0, 'ไม่เห็นตาราง invites');
select pg_temp.ok(pg_temp.fails($$insert into public.messages (channel_id, author_id, content) values ('$$ || :'ch2' || $$', auth.uid(), 'hi')$$), 'ส่งข้อความในห้องที่ไม่ได้เป็นสมาชิกไม่ได้');
select pg_temp.ok(pg_temp.fails($$select public.join_server('nope')$$), 'โค้ดเชิญผิด = error');
select public.join_server(:'inv');
select pg_temp.ok(public.server_role(:'s2') = 'member', 'เข้าด้วยลิงก์เชิญ = member');
select pg_temp.ok(pg_temp.fails($$insert into public.channels (server_id, name) values ('$$ || :'s2' || $$', 'x')$$), 'member สร้างห้องไม่ได้');
select pg_temp.ok(pg_temp.fails($$select public.set_member_role('$$ || :'s2' || $$', auth.uid(), 'admin')$$), 'member ตั้งตัวเองเป็น admin ไม่ได้');
select public.join_discoverable_server(:'s1');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.fails($$select public.join_server('$$ || :'inv' || $$')$$), 'ลิงก์เชิญครบ max_uses ใช้ไม่ได้');
select pg_temp.ok(pg_temp.fails($$select public.join_discoverable_server('$$ || :'s2' || $$')$$), 'เข้าเซิร์ฟเวอร์ลับจาก Discover ไม่ได้');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.set_member_role(:'s2', '00000000-0000-0000-0000-00000000000b', 'admin');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.channels (server_id, name) values (:'s2', 'scrims');
select pg_temp.ok(pg_temp.fails($$select public.kick_member('$$ || :'s2' || $$', '00000000-0000-0000-0000-00000000000a')$$), 'admin เตะ owner ไม่ได้');
select pg_temp.as_root();
select pg_temp.ok((select member_count from public.servers where id = :'s2') = 2, 'member_count ถูกต้อง');

-- ── ข้อความ ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.messages (channel_id, author_id, content) values (:'ch2', auth.uid(), 'สวัสดี') returning id as m1 \gset
select pg_temp.ok(pg_temp.fails($$insert into public.messages (channel_id, author_id, content) values ('$$ || :'ch2' || $$', '00000000-0000-0000-0000-00000000000a', 'ปลอม')$$), 'ส่งในนามคนอื่นไม่ได้');
update public.messages set content = 'สวัสดีครับ' where id = :'m1';
select pg_temp.ok((select edited_at is not null from public.messages where id = :'m1'), 'แก้ข้อความ = ตั้ง edited_at');
select pg_temp.ok(pg_temp.fails($$update public.messages set channel_id = '$$ || :'ch1' || $$' where id = '$$ || :'m1' || $$'$$), 'ย้ายข้อความข้ามห้องไม่ได้');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.messages set content = 'hacked' where id = :'m1';
select pg_temp.ok((select content from public.messages where id = :'m1') = 'สวัสดีครับ', 'แก้ข้อความคนอื่นไม่ได้');
select public.mark_read(:'ch2');
select pg_temp.ok((select count(*) from public.read_states) = 1, 'mark_read บันทึก');
select public.delete_message(:'m1');
select pg_temp.ok((select deleted_at is not null and content is null from public.messages where id = :'m1'), 'owner ลบข้อความในเซิร์ฟเวอร์ได้ (soft delete)');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from public.messages) = 0, 'คนนอกไม่เห็นข้อความ');

-- ── DM + teen-by-default + บล็อก ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.fails($$select public.start_dm('00000000-0000-0000-0000-00000000000a')$$), 'คนแปลกหน้า DM ไม่ได้ (ค่าเริ่มต้นปิด)');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.profiles set allow_stranger_dm = true where id = auth.uid();
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.start_dm('00000000-0000-0000-0000-00000000000a') as dm1 \gset
select pg_temp.ok(public.start_dm('00000000-0000-0000-0000-00000000000a') = :'dm1', 'DM 1:1 ไม่สร้างซ้ำ');
insert into public.messages (dm_thread_id, author_id, content) values (:'dm1', auth.uid(), 'hey');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok(pg_temp.fails($$select public.start_dm('00000000-0000-0000-0000-00000000000a')$$), 'teen DM ผู้ใหญ่แปลกหน้าไม่ได้ แม้ผู้ใหญ่เปิดรับ');
select pg_temp.ok((select count(*) from public.messages) = 0, 'คนนอกไม่เห็น DM');
select public.join_discoverable_server(:'s1');
select pg_temp.ok(public.start_dm('00000000-0000-0000-0000-00000000000a') is not null, 'อยู่เซิร์ฟเวอร์เดียวกัน DM ได้');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000c');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.fails($$insert into public.messages (dm_thread_id, author_id, content) values ('$$ || :'dm1' || $$', auth.uid(), 'still?')$$), 'ถูกบล็อกส่ง DM ไม่ได้');
select pg_temp.ok((select count(*) from public.blocks) = 0, 'ไม่เห็นว่าใครบล็อกตัวเอง');

-- กลุ่ม DM
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.create_group_dm(array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d']::uuid[], 'squad') as g1 \gset
select pg_temp.ok((select count(*) from public.dm_members where thread_id = :'g1') = 3, 'กลุ่ม DM 3 คน');
select pg_temp.ok(pg_temp.fails($$select public.create_group_dm(array['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c']::uuid[])$$), 'กลุ่ม DM ใส่คนที่ DM ไม่ได้ไม่ได้');

-- ── รายงาน + คิวรีวิว ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select id as m2 from public.messages where dm_thread_id = :'dm1' limit 1 \gset
select public.submit_report('message', :'m2', 'harassment', 'ทดสอบ') as r1 \gset
select pg_temp.ok((select snapshot->>'content' from public.reports where id = :'r1') = 'hey', 'รายงานเก็บ snapshot');
select pg_temp.ok(pg_temp.fails($$select public.review_report('$$ || :'r1' || $$', 'actioned')$$), 'ผู้ใช้ทั่วไปรีวิวรายงานไม่ได้');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select count(*) from public.reports) = 0, 'ไม่เห็นรายงานของคนอื่น');
select pg_temp.ok(pg_temp.fails($$select public.submit_report('message', '$$ || :'m2' || $$', 'spam')$$), 'รายงานข้อความที่มองไม่เห็นไม่ได้');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok((select count(*) from public.reports where status = 'open') = 1, 'แอดมินเห็นคิวรีวิว');
select public.review_report(:'r1', 'actioned', 'เตือนแล้ว');
select pg_temp.ok((select status from public.reports where id = :'r1') = 'actioned', 'แอดมินปิดรายงานได้');

-- ── anon ──
select pg_temp.as_user(null);
select pg_temp.ok(pg_temp.fails($$select id from public.profiles$$), 'anon อ่าน profiles ไม่ได้');
select pg_temp.ok(pg_temp.fails($$select public.create_server('x','th')$$), 'anon เรียก RPC ไม่ได้');
select pg_temp.ok((select count(*) from public.country_zones) > 0, 'anon อ่านโซนประเทศได้');

-- ── ทุกตารางเปิด RLS ──
select pg_temp.as_root();
select pg_temp.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
), 'ทุกตารางใน public เปิด RLS');
