-- #mascot-guide (issue #256): สติกเกอร์อิ๊กซี่ 12 ตัว ฟรี อยู่ก่อนทุกชุด (created_at -9) · ระบบเดียวกับ 0060 · เพิ่มแถวอย่างเดียว
-- แยกไฟล์จาก 0060 เพราะ 0060 ลงฐานข้อมูลของ preview ไปแล้ว · ถอย: UPDATE sticker_packs SET is_published = 0 WHERE id = 'pack-3d-guide' (ห้ามลบแถว)
INSERT INTO sticker_packs (id, slug, name, is_free, is_published, created_at, source) VALUES
  ('pack-3d-guide', '3d-guide', 'Ixzy''s guide', 1, 1, -9, 'static');
INSERT INTO stickers (id, pack_id, name, r2_key, position, created_at, animated) VALUES
  ('stk-3d-guide-welcome', 'pack-3d-guide', 'Welcome!', 'stk/3d/guide/welcome.svg', 0, 0, 1),
  ('stk-3d-guide-addfriend', 'pack-3d-guide', 'Add me!', 'stk/3d/guide/addfriend.svg', 1, 0, 1),
  ('stk-3d-guide-chat', 'pack-3d-guide', 'Chat with me', 'stk/3d/guide/chat.svg', 2, 0, 1),
  ('stk-3d-guide-group', 'pack-3d-guide', 'Let''s group up', 'stk/3d/guide/group.svg', 3, 0, 1),
  ('stk-3d-guide-call', 'pack-3d-guide', 'Call for free', 'stk/3d/guide/call.svg', 4, 0, 1),
  ('stk-3d-guide-ask', 'pack-3d-guide', 'Ask the AI', 'stk/3d/guide/ask.svg', 5, 0, 1),
  ('stk-3d-guide-bell', 'pack-3d-guide', 'Turn on alerts', 'stk/3d/guide/bell.svg', 6, 0, 1),
  ('stk-3d-guide-ride', 'pack-3d-guide', 'Get a ride', 'stk/3d/guide/ride.svg', 7, 0, 1),
  ('stk-3d-guide-food', 'pack-3d-guide', 'Order food', 'stk/3d/guide/food.svg', 8, 0, 1),
  ('stk-3d-guide-timeline', 'pack-3d-guide', 'See my timeline', 'stk/3d/guide/timeline.svg', 9, 0, 1),
  ('stk-3d-guide-game', 'pack-3d-guide', 'Let''s play', 'stk/3d/guide/game.svg', 10, 0, 1),
  ('stk-3d-guide-atoz', 'pack-3d-guide', 'From A to Z', 'stk/3d/guide/atoz.svg', 11, 0, 1);
