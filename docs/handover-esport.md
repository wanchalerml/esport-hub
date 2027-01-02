# Handover — AaiixZ Arena (repo esport-hub)

## #chat-accuracy แปลและถอดเสียงให้แม่นขึ้น (issue #292) · แปลวัดผ่านแล้ว · ถอดเสียงปิดไว้จนวัดผลผ่าน
- แปล: ตัวหลัก `DEFAULT_ENGINE` ใน `translate/core.ts` (gemma4 · ผลวัด `eval/translate/RESULT.md` · กลับตัวเดิม = var `TRANSLATE_ENGINE=m2m100`) · ตัวเลือก + ราคา + prompt + ตัวตรวจผลอยู่ใน `translate/llm.ts` · ไม่ผ่านตัวตรวจ/ล้ม/โควตาวันเกิน 60% = m2m100 พร้อมป้าย "แปลแบบเร็ว" · ไม่ผ่านทั้งคู่ = ไม่แสดง (`translate_unsure`) · ตาราง `translations.model` ต่างรุ่น = แปลใหม่เมื่อมีคนดู ไม่ backfill
- ถอดเสียง: `translate/refine.ts` · `STT_ROOM_HINTS=1` = ชื่อคนในห้อง + คำแอป + stt_vocab เป็นคำช่วย · `STT_REFINE=1` = เกลาคำพ้องเสียง อยู่ในเพดาน 40% เดิม · คำดิบเก็บใน `transcripts.raw` แตะป้ายดูได้ · เจ้าของแก้แล้วไม่ถูกทับ
- วัด: push ที่ข้อความ commit มี `[ai-probe]` / `[ai-translate]` / `[ai-stt]` → `free-ai-eval.yml` (ต้องมี secret `CF_AI_TOKEN` สิทธิ์ Workers AI อย่างเดียว · เพดานรวม 4,000 neurons/วัน UTC · จุดเริ่มต่อรอบอยู่ใน `eval/translate/plan.json`) · ชุดทดสอบแต่งขึ้นเอง/FLEURS เท่านั้น ห้ามข้อความหรือเสียงผู้ใช้

## #live-location + #live-arrive ขั้น 1 แชร์ตำแหน่งสด 1:1 (issue #284) · สวิตช์ปิด
- สวิตช์ `LIVE_LOCATION_ENABLED` = "0" ทั้ง 2 ที่ใน `wrangler.jsonc` จน Kelvin อนุมัติข้อความนโยบาย (ใช้จริงต้องเปลี่ยน LEGAL_VERSION) · งานนี้ไม่แตะข้อความกฎหมาย
- พิกัดอยู่ที่เดียว: ตาราง `live` ใน DO ของห้อง (1 แถวต่อคน เขียนทับ) · จบ = ลบแถว · คอลัมน์ `messages.live` มีแค่เวลา · `Message.live` ห้ามมีพิกัด (ลงแคชเครื่อง/รายงาน/ไฟล์ข้อมูล) จุดส่งทาง `t:"live"` และ `hello.live` เท่านั้น
- สิทธิ์ `liveAllowed` ใน `chat-room.ts` ตรวจตอนเริ่ม ทุกอัปเดต และตอนเปิดห้อง: สวิตช์ + DM 1:1 + เพื่อน + ไม่บล็อก + ใช้งานได้ + ผู้ใหญ่ทั้งคู่ (`isMinorForCalls`) · ตอบ `live_unavailable` เหมือนกันทุกเหตุ ยกเว้นตัวเองไม่มีวันเกิด = `age_required`
- จบทันที: กดหยุด · หมดเวลา (alarm + ตรวจก่อนส่งทุกครั้ง) · เลิกเป็นเพื่อน · บล็อก · ระงับ/ออกจากระบบ (`UserHub.kick`) · ลบการ์ด
- `UserHub` จองได้ 1 ชุดต่อคน (ตาราง `live` ไม่มีพิกัด) → แถบ `LiveBar` ทุกหน้าทุกเครื่อง · เครื่องที่กดเริ่มอ่าน GPS (`lib/live-share.ts`) ทาง socket ห้อง ไม่ได้เปิดห้อง = ทาง hub
- จุดหมายอยู่ใน localStorage ของเครื่องคนแชร์จนจบ ไม่ส่งออกถ้าไม่เปิดให้เห็น · กติกาถึงแล้วอยู่ใน `lib/live-track.ts` · ข้อความ "ถึงแล้ว" nonce `arrive:<id>` = ครั้งเดียว
- เทส: `test/live-location.test.ts` · `test/live-track.test.ts` · `e2e/live-location.e2e.ts`

## #chat-video-p2p ส่งวิดีโอจากเครื่องถึงเครื่อง 1:1 (issue #265) · สวิตช์ปิด
- สวิตช์ `CHAT_VIDEO_ENABLED` = "0" ทั้ง 2 ที่ใน `wrangler.jsonc` · ปิด = ไม่มีปุ่ม และ API ตอบ `vid_unavailable`
- เงื่อนไขทั้งหมดตัดสินที่ server (`vidAllowed` ใน `chat-room.ts`): DM 1:1 · เพื่อนกัน · ไม่บล็อก · ผู้ใหญ่ทั้งคู่ (`isMinorForCalls`) · ตรวจซ้ำตอนกดรับและทุก `stat` · ผู้ส่งไม่มีทางรู้ว่าเพราะอายุของอีกฝั่ง
- เพดานอยู่ที่เดียว: `VID` ใน `src/realtime/protocol.ts` (100 MB · 20 ครั้ง/วัน · 1 ไฟล์ต่อคู่ · TURN ของวันเกิน 80% = ต่อตรงเท่านั้น)
- ลำดับ: POST `/rooms/:room/video` (ขนาด+ชนิด ไม่มีชื่อไฟล์) → ผู้รับกดรับ → `go` → GET `…/ice` → offer/answer ผ่าน `t:"vid"` → data channel · ก่อนกดรับไม่มี WebRTC
- ไฟล์: `src/lib/p2p-video.ts` (ตรวจไบต์หัวไฟล์ · ช่วงละ 4 MB + SHA-256) · `p2p-link.ts` (WebRTC) · `VideoP2P.tsx` (การ์ด) · ผู้รับตรวจครบแล้วจึงเปิด
- ห้องเก็บแค่บรรทัดบันทึก (`messages.vid`) · เหตุการณ์ 90 วันใน `vid_log` ของห้อง อ่านได้เฉพาะ super admin ที่ GET `/api/admin/video-events?room=`
- แอป Android บันทึกไฟล์จากหน้าเว็บไม่ได้ = ดูได้อย่างเดียว รอสะพานบันทึกไฟล์ (ใบเดียวกับ #call-record)
- ก่อนเปิดจริง: ประโยคนโยบายผ่าน Kelvin และทนาย + ลองมือถือจริง 2 เครื่อง (Wi-Fi กับ 4G/5G)

## #call-sound-2 ทุกสายเริ่มที่ลำโพง + เตือนไมค์ดับ (2 ม.ค. 2570 · issue #293)
- #call-out-default (Kelvin เลือก ข): `pickStart` = เลือกบนจอสายเข้า > หูฟังที่ต่ออยู่ > ลำโพง · เสียง วิดีโอ กลุ่ม โทรออกและรับ · แนบหูที่จำไว้ไม่ใช้กับสายใหม่
- ค่าที่เลือกบนจอสายเข้าผูกกับ callId (กลุ่ม = ห้อง) · สลับไม่เสร็จ/ไม่สำเร็จ = ป้าย "ตามที่เครื่องเลือก" ไม่อ้างว่าออกลำโพง · Android เปิด Speakerphone ไม่ติด = ลองอีกครั้งเดียว
- iPhone: เลิกใช้ `audioSession.type` (playback = ไมค์ดับ) · ดูเหตุผลใน `docs/call-audio-output.md`
- #mic-quiet-tip: `src/lib/mic-tip.ts` ใช้เฉพาะไมค์ ended/muted เกิน 5 วิ · **ไม่ใช้เกณฑ์เงียบสนิท** (ยังไม่ได้วัดบนมือถือจริง แยกจากคนไม่ได้พูดไม่ได้แน่) · ≤ 2 ครั้ง/สาย · รหัสรวมต่อวัน `info:mic_tip` `info:mic_tip_ok`

## #call-no-sound ต่อติดแต่ไม่ได้ยินเสียง (issue #290 · 2 ม.ค. 2570)
- ต่อติด → `fixSound()` ทันที: ตัวเล่นหยุด = สั่งเล่นซ้ำ · ไม่ได้ = ปุ่ม `call-resume` ทุกเครื่อง · ระบบหยุดเสียงกลางสาย = เล่นต่อเอง (≤ 5 ครั้ง/สาย)
- รหัส (area call · นิยามใน `src/lib/call-sound.ts`) ท้ายรหัส = ทางเสียงออก `ear|spk|bt|wire|auto`: `no_audio_5s:` ไม่มีแพ็กเก็ต · `player_stopped:` · `no_playout:` เครื่องไม่ดึงเสียงไปเล่น · `info:peer_quiet:` เสียงที่มาถึงเงียบ · `info:sound_ok:` ปกติ · ไมค์ตัวเอง `mic_ended` `mic_muted` `info:mic_zero`
- ขึ้นต้น `info:` = ยอดรวมต่อวันใน `error_daily` (key `client:call:info:…:<android|ios|desktop>`) ไม่มี user_hash/เวลาในวัน ไม่เข้าตัวเตือน · เพิ่มรหัสใหม่ = แก้ `INFO_RE` ใน `client-errors.ts` · `info:sound_ok:ear` + ผู้ใช้บอกว่าไม่ได้ยิน = เสียงออกลำโพงแนบหู หรือระดับเสียงสายของเครื่องต่ำ
- แก้ไมค์ค้าง: สลับไมค์ช้าแล้ววางสายก่อนเสร็จ ไมค์ใหม่เคยเปิดค้าง/หลุดเข้าสายถัดไป (`swapMic` ใน `audio-output.ts`)
- จอสายเสียงมีบรรทัด `OutputLine` บอกทางเสียงออก · ค่าเริ่ม ดู #call-sound-2
- `D1 read` เลือกฐาน `-apac` เองตาม `_d1_cutover` (กติกาเดียวกับ `ci-wrangler-config.mjs`) · ล็อก deploy production ยืนยันว่าเว็บจริงใช้ `aaiixz-arena-apac`

## #chat-domain chat.aaiixz.com = ที่อยู่ที่สองของแชท (issue #283 ขั้น 1ข) · คู่กับ arena-superapp 1ก
- **ลำดับขึ้นจริง**: 1ก ของ shell ขึ้นและเขียว → Kelvin เพิ่ม redirect ใน Google (`https://chat.aaiixz.com/api/auth/callback/google`) → 1ข · merge = สร้างโดเมนทันที
- รายการที่อยู่คงที่ = `SITE_URL` (arena ยังเป็นตัวหลัก) + `WEB_ORIGINS` (`src/lib/web-origins.ts`) · `allowedOrigin` คืนเฉพาะ origin ของโดเมนที่คำขอเข้ามา → เขียนข้าม arena ↔ chat ไม่ได้ รวม WebSocket · โฮสต์นอกรายการ = arena
- ล็อกอินที่ chat: ปุ่ม Google → SSO เดิมของ app (ส่ง `return_to` ของ chat) · app ปิด SSO = ไป Google ตรงด้วย `?direct=1` · `SSO_AUD` ยังเป็น arena · cookie `__Host-` แยกโดเมน
- แจ้งเตือนที่สมัครจาก chat เก็บ `push_subscriptions.origin` = chat → ลิงก์เปิดที่ chat · ไม่มี migration
- `/.well-known/assetlinks.json` ตอบเองใน `worker.ts` ทั้งสองโดเมน · `ANDROID_CERT_SHA256` ต้องเท่ากับของ app (smoke เทียบ) · แอปเปลี่ยนกุญแจ = แก้ทั้งสอง repo
- ก่อน deploy: `scripts/chat-domain-check.mjs` (อ่านอย่างเดียว) · DNS ที่ไม่ใช่ของ Worker นี้ / อ่านไม่ได้ / 1ก ยังไม่ขึ้น = แดงและหยุด · หลัง deploy: `scripts/smoke-chat-domain.sh` + smoke ชุดเดิมบน chat
- **ถอย**: เอา chat ออกจาก `WEB_ORIGINS` และ `routes` แล้ว deploy · ลบโดเมนใน Cloudflare ด้วยมือ · rollback Worker ไปรุ่นก่อน 1ข = chat เปิดดูได้แต่เขียน/ล็อกอินไม่ได้ (arena ปกติ)
- ยังไม่ทำ: ย้ายคนจาก arena (ขั้น 3) · APK รับลิงก์ chat (ขั้น 2) · ข้อความกฎหมาย 2 บรรทัดที่มีชื่อ arena

## #notify-look แจ้งเตือนเป็นคำ + รูปคนส่ง (issue #281) · คู่กับ arena-superapp
- คิว push เก็บรูปแบบเดียวกับรายการแชท (รวม U+2060 ของข้อความที่คนพิมพ์เอง) → `messagePush` ใน `push.ts` แปลงเป็นคำตอนส่งด้วย `parsePreview`/`pushLabel` · D1/ห้องไม่เปลี่ยน · คำอยู่ใน `u.pushN.p*` 6 ภาษา
- FCM data เพิ่ม `sender` `room_name` `ptype` (`docs/fcm-contract.md`) · web push เพิ่ม `icon` · ซ่อนเนื้อหา = ไม่ส่งทั้งหมด
- รูปในแจ้งเตือนทั้งข้อความและสาย = รูปที่เจ้าตัวเลือก (`avatarSql`) · เดิมสายส่งรูป Google แม้เลือกตัวอักษรไว้

## #call-record บันทึกเสียงสาย 1:1 (issue #280) · สวิตช์ปิด
- สวิตช์ `CALL_RECORD_ENABLED` = "0" ทั้ง 2 ที่ใน `wrangler.jsonc` จน Kelvin อนุมัติข้อความนโยบาย · ข้อความกฎหมายยังไม่แก้ในงานนี้
- เซิร์ฟเวอร์ (`recordOp` ใน `chat-room.ts`) ตัดสิน: ผู้ใหญ่ทั้งคู่ (`callNeedsRelay` ตรวจทั้งตอนขอและตอนอนุญาต) · คำขออายุ 20 วิ · 3 ครั้งต่อสาย · ปฏิเสธด้วยคำเดียวกันหมด (`no`) ไม่เผยอายุ · ส่งต่อแค่สถานะ ไม่มีเสียงผ่าน
- หน้าเก่าไม่ตอบ `seen` ใน 5 วิ = อัดไม่ได้ + บอกให้อัปเดต · `src/lib/use-call-record.ts` (ขั้นตอน) · `src/lib/call-record.ts` (รวมเสียง + ไฟล์) · `src/components/CallRecord.tsx` (ป้าย แผ่นถาม ถาด)
- สัญญาณฝั่งใดหลุด = หยุดอัดชั่วคราว (สั่งหยุดไม่ถึงกัน) · ต่อกลับเซิร์ฟเวอร์ส่งสถานะจริงให้ก่อนอัดต่อ
- ป้ายถูกบัง = ลอยบนสุดเอง · ไฟล์อยู่ในหน่วยความจำของหน้าจนกดบันทึก (ปิดหน้า = เตือนก่อน)
- แอป Android: ซ่อนปุ่ม รอสะพานบันทึกไฟล์ใน arena-superapp (ใบแยก ต้องออก APK) แล้วค่อยแก้ `canRecordCall`

## #call-answer-silent กดรับแล้วเงียบ ขึ้นเป็นสายที่ไม่ได้รับ (issue #277 · 2 ม.ค. 2570)
- จำลองได้บนโค้ดเดิม 3 ทาง: กดรับตอน socket หลุด (accept ถูกทิ้ง) · `/calls/ice` ช้า 20 วิ · ไมค์ช้า 20 วิ → คนโทรครบ 30 วิแล้ววาง การ์ด "สายที่ไม่ได้รับ" · ไม่รู้ว่าเครื่องจริงเจอทางไหน ให้ดูรหัสใน client_errors
- ลำดับใหม่: กดรับ → `answering` ทันที (คนโทรเลิกนับ 30 วิ เห็น "รับสายแล้ว กำลังต่อ…") → ไมค์ + เส้นทาง → `accept` → server ตอบคนรับ `accepted` · เพดาน `ANSWER_MS` 30 วิ (คนโทร +5 · server +10) · หลัง accept ต้องติดใน 45 วิ · เกิน = จบพร้อมบอกเหตุ + ปุ่มโทรกลับ
- server: answering/accept ตรวจสิทธิ์ชุดเดียวกัน แล้วอ่านสถานะซ้ำหลังตรวจ (ห้ามฟื้นสายที่วางไปแล้ว) · SDP/ICE ก่อน accept = ทิ้ง · กติกา relay ของผู้เยาว์ไม่เปลี่ยน
- `queueCall` เก็บ answering/accept/SDP/ICE ของสายเดียว วาง/สายอื่น = ทิ้ง · socket ที่ตายแล้วแต่ดูเหมือนเปิด: ต่อใหม่แล้ว server ยังเรียก = ส่ง accept ซ้ำ · `gen` ใน DirectCall กันไมค์เปิดค้างหลังสายจบ
- รหัสใน client_errors (area call): `accept_slow:2_5|5_10|10_20|20_30` · `accept_offline` · `accept_lost` · `answer_timeout` · `peer_answer_timeout` · `connect_timeout` · `no_audio_5s` · `no_call`
- เทสต์: `test/call-answer.test.ts` · `test/call-line.test.ts` · `e2e/call-bg-keep.e2e.ts` (หัวข้อ #call-answer-silent)
- error ของข้อความแชท (มี nonce เช่น rate_limited) ไม่ใช่ของสาย → `isCallError` ใน `src/lib/call-line.ts` ที่เดียว

## #tap-callback แตะไอคอนสายที่ไม่ได้รับ แล้วโทรกลับ (issue #274 · 1 ม.ค. 2570)
- รายการแชท: DM ที่ข้อความล่าสุดเป็นสายที่เราไม่ได้รับ → ไอคอนแตะได้ (`.chatrow-call` 44 px พี่น้องของลิงก์ แถวไม่สูงขึ้น) → แผ่น "โทรกลับ <ชื่อ>" (`home/CallBackSheet.tsx`) → เปิดห้องแล้วโทรด้วยชนิดสายเดิม · เงื่อนไขอยู่ที่ `missedFrom` ใน `lib/chat-preview.ts`
- ทางโทรเดิมทั้งหมด: ตั๋วใช้ครั้งเดียวย้ายไป `lib/call-ticket.ts` และรับได้ทั้ง id คู่สนทนาหรือรหัสห้อง · ลิงก์ `?call=` จากข้างนอกยังต้องกดยืนยัน · ไม่แตะ server ไม่มี migration
- แผ่นถามค้างบังจอจนห้องเปิด (แตะรัวครั้งที่สองเคยทะลุไปโดนเมนูล่าง) · ติดสายอยู่ = `u.callStay.busy` ในแผ่น · บล็อก/โทรไม่ได้ = เข้าห้องเฉย ๆ
- ห้องที่เปิดอยู่แล้ว (จอคอม) รับ `?call=` ใหม่ได้ผ่าน `useSearchParams`

## #link-preview-yt + #link-daily-check การ์ดคลิป YouTube และตัวตรวจลิงก์ (issue #273 · 1 ม.ค. 2570)
- การ์ด: `youtubeId` (`src/lib/youtube.ts`) → `ClipCard.tsx` → `GET /api/rooms/:room/yt/:id` และ `/cover` (`src/server/services/link-preview.ts`) · ต้องอยู่ในห้อง · 120 คำขอ/นาที/คน (นับใน isolate) · แคช edge 24 ชม. ไม่ลง D1/R2 · เบราว์เซอร์ไม่ต่อ Google เอง · ไม่ฝัง iframe
- ไม่ใช่เพื่อน = ไม่โหลดปกและถามก่อนเปิด · วัยรุ่นที่ถูกซ่อนลิงก์ = ไม่มีการ์ด · YouTube อยู่ใน blocked_domains = ไม่มีการ์ด · การ์ดสูงคงที่ทุกสถานะ
- ตัวตรวจลิงก์: `scripts/link-check.mjs` (ส่วนคำนวณ `link-check-lib.mjs`) รัน `link-check.yml` 06:17 ทุกวัน เฉพาะเมื่ออยู่ใน main · เสีย = issue เดียว `[link-check]` ปิดเองเมื่อเขียว · repo เป็น public จึงใช้เครื่อง GitHub ที่ฟรี ไม่ใช้ kool-oracle
- เพิ่มหน้าใหม่ที่มีตัวแปร `[x]` = ใส่ค่าสมมติใน `SAMPLE` · หน้าที่ปิดด้วยสวิตช์ = `SWITCHED_OFF` · `test/links-exist.test.ts` ทำให้ CI แดงเมื่อโค้ดสร้างลิงก์ไปหน้าที่ไม่มี (เคส /chat/out)

## #ixzy-voice + #ixzy-season เสียงการ์ตูนและชุดเทศกาล (issue #272 · 1 ม.ค. 2570)
- เสียง: ค่า pitch/rate ทั้งหมดอยู่ที่ `VOICE` ใน `src/lib/ixzy-voice.ts` · พูดจริงใน `src/lib/ixzy-speak.ts` (เบราว์เซอร์ → หรือ `ArenaAndroid.speak` ผลกลับเป็น event `arena-speak` detail `{id, state}`) · เรื่องจริงจัง (`isSerious`) = เสียงปกติเสมอ · ผู้ใช้เลือกใน ตั้งค่าผู้ช่วย จำใน localStorage `aaiixz-ixzy-voice`
- คลิปสำเร็จรูป: วางไฟล์ที่ `public/ai/voice/th/<id>.mp3` แล้วเติม id ใน `CLIP_FILES` (`src/lib/voice-clips.ts`) · ข้อความต้องตรง i18n (มี test) · ห้ามเรียก API เสียงภายนอก/ใส่คีย์
- คำลงท้ายไทย คับ/ค้าบบ อยู่ใน `brain.ts` แต่กติกาแอดมินใน D1 (/admin/support) ชนะ → ต้องแก้ค่า "ลงท้าย ครับ" ที่นั่นตอนขึ้นจริง
- ชุดเทศกาล: `src/lib/ixzy-season.ts` ใช้ปฏิทินสติกเกอร์ `festivalSpans` · ภาพ `public/ai/season/` จากสาขา `claude/ixzy-assets` · กรอบวาง `DRESS` ใน `IxzyFace.tsx` วัดจากการซ้อนภาพต้นแบบ (ไม่ใช่ 0 0 128 128) · ลอยกระทงขึ้นเองเมื่อเติมวันทางการใน `festivals.ts` · ดูทุกชุดที่ `/support?preview=eyes`

## #chat-list-icons ไอคอนข้อความล่าสุด (issue #271 · 1 ม.ค. 2570) · รวมในใบเดียวกับ #ixzy-assistant + #links-tap-outside + #text-size-web (PR #270)
- D1/ห้องยังเก็บข้อความสั้นเดิม (`🎤 0:12` `📞` `📷 3` …) · หน้าเว็บแยกชนิดด้วย `parsePreview` ใน `src/lib/chat-preview.ts` ที่เดียว · เพิ่มชนิดใหม่ใน `chat-room.ts` = เพิ่มที่นี่ + รูปใน `src/components/PreviewLine.tsx` + สี `.pv-*`
- ข้อความที่คนพิมพ์เองแต่หน้าตาเหมือนของระบบ นำหน้าด้วย U+2060 (`typedPreview`) ทั้งตอนส่งและแก้ไข · คิว push ใช้ด้วย (#notify-look ถอดออกก่อนแสดง)
- `ChatRow.preview_mine` = ฉันเป็นคนส่ง/คนโทร → สายที่โทรไปแล้วไม่รับขึ้น "ไม่มีผู้รับสาย" ไม่ใช่ "สายที่ไม่ได้รับ"
- คอม: ชี้/โฟกัสแถว ปุ่ม ⋯ มาแทนเวลา (เวลากว้าง ≥ 44px ไว้ก่อน แถวจึงไม่ขยับ) · เทสต์ `test/chat-preview.test.ts` · `e2e/chat-list-icons.e2e.ts`

## #ixzy-assistant น้อง AaiixZ = อิ๊กซี่ (issue #267 · 1 ม.ค. 2570)
- `src/components/IxzyFace.tsx`: `IxzyFace` (ตัวเต็ม) + `IxzySmall` (เต็มตัว 48×56 px ใช้ `ixzy-body-sm.webp` ย่อจากตัวใหญ่ · #ixzy-full Kelvin ขอเต็มตัวทุกจุด ห้ามกลับไปครอปหน้า) รับ props ชุดเดียวกับ `RobotFace` · ตัว = `public/ai/ixzy-body.webp` ปั้นจาก `src/mascot.py` (สาขา `claude/ixzy-assets`) ท่า wave แบบไม่เรียกตาและปาก ห้ามวาดหรือแก้สีเอง · ตาและปาก = ทรงของ `face()` วาดทับเป็น SVG ครบ 11 โหมด
- หุ่นเดิมเหลือใน `/support?preview=eyes` (เปิดดูได้ทุกบัญชี) → เครดิตหุ่นใน /help ยังต้องอยู่
- ห้องผู้ช่วย: คำเตือน "AI อาจผิดพลาด" ขึ้นบรรทัดใหม่ได้ ห้ามกลับไปตัดท้าย · พื้นแถบพิมพ์ต่อถึงขอบล่างด้วย `.support-room .composer::after`
- เทสต์: `e2e/ixzy-assistant.e2e.ts` · `e2e/robot-face.e2e.ts` · ภาพคู่มือ assistant-1..3 ถ่ายใหม่ 6 ภาษา

## #links-tap-outside ลิงก์ในแชท + แตะที่ว่าง = เมนูปิด (issue #268 · 1 ม.ค. 2570)
- หน้า `/out` ไม่เคยขึ้นเว็บจริง เพราะ `.gitignore` เขียน `out/` (ตัดทุกโฟลเดอร์ชื่อ out) → แก้เป็น `/out/` และเลิกใช้หน้านี้ · ลิงก์ทุกจุดใช้ `src/components/ExtLink.tsx` ชี้ปลายทางจริง เปิดหน้าใหม่ ห้องและสายอยู่ที่เดิม · แอป Android = `ArenaAndroid.openLink` ก่อน
- เปิดทันที: ของตัวเอง · เพื่อน (`RoomInfo.friends`) · ห้องที่ผู้ส่งอยู่ใน `trusted` · นอกนั้นแผ่นถาม "เปิด <โดเมน> ไหม" (โดเมนเป็น punycode · ลิงก์ที่มี user@ หน้าโดเมนถามเสมอ)
- เมนูลอยทุกตัวใช้ `src/lib/use-outside-close.ts`: แตะนอก = ปิดอย่างเดียว ไม่กดสิ่งใต้นิ้ว · แถบพิมพ์ (`.composer`) ทำงานต่อในแตะเดียว · เปิดได้ครั้งละ 1 · Esc/ย้อนกลับของแอปปิดแล้วโฟกัสกลับปุ่ม · ฟอร์มหรือการยืนยันที่ค้าง (`form`, `data-hold`) ไม่ปิดเอง · **เมนูใหม่ต้องใช้ hook นี้**
- เทสต์กดจริง: `e2e/links-tap-outside.e2e.ts` (ห้ามกลับไปเทียบแค่ href) · `test/ext-link.test.ts`

## #text-size-web ขนาดตัวหนังสือ 70–150% (issue #244 · 1 ม.ค. 2570) · คู่กับ arena-superapp issue #156 (PR 160)
- `src/lib/text-size.ts`: localStorage `aaiixz-text-size` = 70|80|90|100|115|130|150 (อื่น ๆ = 100) · จำในเครื่อง ไม่ส่งเซิร์ฟเวอร์ ไม่มี migration · สคริปต์ใน `<head>` ตั้ง `--arena-ts` ก่อนวาดหน้า กติกาเดียวกับ `textScale()` ใน nav.js ของแอป
- **font-size ใหม่ทุกจุดต้องคูณ** `calc(Npx * var(--arena-ts, 1))` · ใน React ใช้ `ts(N)` · `test/text-size.test.ts` แดงถ้าลืม · ไม่ใช้ `zoom`
- แอป Android = ไม่คูณ + ซ่อนการ์ด (TextZoom ของแอปทำแล้ว) · หน้าสายตั้ง `--arena-ts: 1` เพราะมี 4 ระดับของตัวเอง · ช่องพิมพ์ ≥ 16px · แถบล่าง ≥ 10px และมีเพดานตามความกว้างจอ ชื่อจึงไม่ถูกตัด
- กติกา "ทุกข้อความ ≥ 13px" ใช้ที่ 100% ขึ้นไป · การ์ดอยู่หน้าตั้งค่าใต้ "หน้าตาแอป" · arena กับ app คนละโดเมน จำแยกกัน

## #glass-ui (issue #252 · 1 ม.ค. 2570) · PR #264 เข้า main แล้ว (f7a7055) ขึ้นคู่กับแอป PR 173
- `html[data-arena-look]` = glass-b (ค่าเริ่มต้น) | glass-a | solid · cookie `arena_look` · ค่าสี/ความโปร่ง/แถบลอย = `docs/look-contract.md` ใน arena-superapp (ห้ามแก้ฝั่งเดียว) · CSS ท้าย `globals.css` · `src/lib/look.ts` ตั้งค่าก่อนวาด + `window.arenaLook.get/set` แบบเดียวกับ nav.js
- เบลอเฉพาะหัวหน้าและเมนู 4 ปุ่ม · การ์ดโปร่งไม่เบลอ · ห้องแชท: พื้นกับฟองทึบ หัวกับแถบพิมพ์โปร่ง · ทึบเสมอ: จอโทร กฎหมาย ล็อกอิน แอดมิน (`<AppShell solid>`) กล่องยินยอมเก็บเสียง (`.solid`) ป๊อปอัปทุกแผ่น
- เทสต์: `test/glass-ui.test.ts` (contrast จุดแย่สุด + ค่าตรงสัญญา) · `e2e/look.e2e.ts` · `e2e/theme-rrevx.e2e.ts` (3 พื้นผิว × สว่าง/มืด)

## #theme-toggle สีของแอป สว่าง/มืด/ตามเครื่อง (issue #260 · 1 ม.ค. 2570)
- ที่เดียว: `src/lib/look.ts` · cookie `arena_theme` = light|dark|auto (host-only · Path=/ · 1 ปี) ใช้ร่วมกับแอปบน app.aaiixz.com · ไม่มี/ค่าแปลก = สว่าง
- เซิร์ฟเวอร์ใส่ `data-arena-theme="dark"` มาในหน้าแรก + `LOOK_SCRIPT` ใน `<head>` อ่าน cookie ซ้ำก่อนวาด (หน้าที่ service worker เก็บไว้ · ตามเครื่อง) · CSP เดิม
- `prefers-color-scheme` มีได้เฉพาะ look.ts (เทสต์ล็อก) · การ์ด `LookCard` ในตั้งค่า เปลี่ยนแล้วเรียก `swWipe()` · e2e: `e2e/look.e2e.ts`

## #ai-name (issue #262 · 1 ม.ค. 2570) — "ผู้ช่วย AI" → "คุยกับน้อง AaiixZ"
- ชื่อทางเข้าเปลี่ยน 6 ภาษา + คู่มือ · หัวห้อง = ชื่อบรรทัดบน + "AI" บรรทัดล่าง · ป้าย AI / "ตอบโดย AI" / คำเตือน คงเดิม
- ชื่อเริ่มต้น `src/lib/assistant-name.ts` ตามภาษา · คนตั้งชื่อเองแล้วไม่เปลี่ยน ไม่มี migration · persona ใน D1 ยังชื่อ KOOL: `personaAs` เปลี่ยนเฉพาะชื่อตอนส่ง AI · เสียงไทยอ่าน "อิ๊กซี่" (`spokenNames`)
- รูปคู่มือ /help ถ่ายใหม่แล้ว 6 ภาษา (หน้าตากระจก + ชื่อใหม่ · `scripts/guide-shots.mjs`)

## #chat-light แชทสว่างสำหรับทุกคน (issue #259 · 31 ธ.ค. 2569)
- ไม่ตามโหมดมืดของเครื่องแล้ว · ห้ามใช้ `prefers-color-scheme` ใน `src` และ `public` (เทสต์ `test/ui-refresh.test.ts` ล็อก)
- ชุดสีมืดเดิมยังครบ อยู่หลัง `html[data-arena-theme="dark"]` ชื่อเดียวกับแอปหลัก · ยังไม่มีอะไรตั้งค่านี้ รอ #theme-toggle · e2e เปิดด้วย `darkTheme()` ใน `e2e/theme.ts`
- `color-scheme: only light` กัน Chrome Android แปลงสีมืดให้เอง · theme-color ค่าเดียว `#FFFFFF` · service worker เปลี่ยน cache หน้าเป็น `arena-pages-v2` (ลบหน้าเก่าที่ผูก CSS เดิม) ชื่อนี้ใช้ใน `src/lib/local-store.ts` ด้วย
- **#contact-color**: `PlusKey` ใหม่ต้องมี `.plus-ico-<key>` ใน globals.css (เทสต์ล็อก) · ช่องพิมพ์ปรับความสูงใน `ComposerBar` ที่เดียว (แชท + ห้องผู้ช่วย) แถบเลื่อนขึ้นเมื่อสูงเกิน 160px

## #server-to-group ห้องเซิร์ฟเวอร์เดิม → กลุ่มแชท (issue #248 · Kelvin 31 ธ.ค. 2569)
- แถบเดียวในห้องเดิม (`ToGroupBar`): เจ้าของที่มีคน 3–10 คน = เปลี่ยนเป็นกลุ่ม (ยืนยัน 1 ครั้ง) · 2 คน = เปิดแชทส่วนตัว (`startDm` เดิม) · 1 คนหรือเกิน 10 = ไม่มี · เปลี่ยนแล้ว สมาชิกของกลุ่มใหม่เห็นลิงก์
- `services/server-to-group.ts` เรียก `createGroupDm` ตัวเดิม (canDm · `assertGroupSafe` · เพดาน 10 คน · 10 กลุ่มต่อวัน) + ตรวจเพิ่ม: ทุกบัญชีใช้งานได้ และไม่มีคู่ไหนบล็อกกัน เพราะปุ่มนี้รวมคนทีเดียวโดยไม่ได้เลือกเอง
- เพิ่มใครไม่ได้สักคน = ไม่สร้าง และตอบ `to_group_blocked` เหมือนกันทุกเหตุผล ห้ามแยก (จะรู้ว่าใครเป็นผู้เยาว์หรือใครบล็อก)
- ไม่มี migration: id กลุ่ม = SHA-256 ของ id เซิร์ฟเวอร์ (`groupIdOf`) → PRIMARY KEY กันซ้ำ · **ห้ามเปลี่ยนสูตร** ห้องที่เปลี่ยนไปแล้วจะหากลุ่มไม่เจอและสร้างซ้ำได้
- คนที่ออกจากกลุ่มใหม่ไม่ถูกดึงกลับ และไม่เห็นแถบอีก · ห้องเดิม ข้อความ สมาชิก ไม่ถูกแตะ

## #chat-simple เลิกเซิร์ฟเวอร์ · เกม · ชวนเข้าตี้ (issue #247 · Kelvin 31 ธ.ค. 2569 01:22)
- เมนูหลัก 4 ปุ่ม แชท · เพื่อน · ไทม์ไลน์ · ตั้งค่า มาจาก `navTabs()` ใน `MainNav.tsx` ที่เดียว (แถบล่าง แถบซ้าย และแท็บบนของโหมด Super Apps) · ปิด `TIMELINE_ENABLED` = ปุ่มหายด้วย
- API ที่ปิดตอบ `410 feature_closed` ทุกคน: รายชื่ออยู่ในบล็อกเดียวใน `router.ts` (สร้าง/ค้นหา/เข้าร่วม/ลิงก์เชิญเซิร์ฟเวอร์ · เกม · หาทีม · เข้าร่วม/ปิดตี้) · `createPost` ที่มี `party` = 410 · cron ไม่ดึงข้อมูลเกมแล้ว
- ลิงก์เก่า `/servers` `/discover` `/games` `/g/*` → `/home` · `/settings/games` → `/settings` (redirect ชั่วคราวใน `next.config.ts`) · `/invite/*` = หน้าบอกว่าปิดแล้ว ไม่ตรวจโค้ด
- **ห้องเซิร์ฟเวอร์เดิมยังใช้ได้** จากรายการแชท (ห้องแรกของแต่ละเซิร์ฟเวอร์ + ห้องที่ติดตาม) และ `/s/[id]` สำหรับสมาชิก · โหมด Super Apps ซ่อนห้องพวกนี้เหมือนเดิม · รอ Kelvin ว่าจะซ่อนเมื่อไร
- โพสต์ตี้เก่า: เหลือข้อความ · ไม่มีข้อความ = เจ้าของเห็นใน "โพสต์ของฉัน" คนเดียวเพื่อลบ · กลุ่มแชทคงอยู่ · กติกา `meet` (ผู้ใหญ่เท่านั้น) ใน `visiblePosts`/`assertMeetAdults` **ห้ามเอาออก**
- **#one-app** (Kelvin 31 ธ.ค. 01:46): แอปรวมชื่อ AaiixZ · One App · ข้อความที่ผู้ใช้เห็นใน repo นี้เรียก "AaiixZ" คำเดียว ห้ามใช้ Super Apps (เทสต์ล็อก i18n 6 ภาษา) · `?app=superapp` โดเมน cookie ตัวแปร คงเดิม
- ไม่ลบข้อมูล ไม่มี migration · service เดิม (`servers.ts` `games.ts` `lfg.ts`) ยังอยู่เพราะห้องเดิม บัญชีผู้ตรวจ Play และกิลด์ Lumivara ใช้ · e2e สร้างห้องเดิมด้วย `oldServer()` ใน `e2e/local-d1.ts`
- ไฟล์กฎหมายและข้อความยินยอมยังพูดถึงเซิร์ฟเวอร์/เกม = รอ Kelvin/ทนาย · test: `test/chat-simple.test.ts` · `e2e/chat-simple.e2e.ts`

## #ui-refresh-chat ชุดสีเดียวกับแอป + ภาพ 3D (issue #241 ขั้น 1 · 30 ธ.ค. 2569)
- สีทั้งเว็บอยู่ที่ `:root` ต้นไฟล์ `globals.css` (ค่าจาก `_shell/tokens.css` ของแอป) · หัว/แถบ = `--card` ไม่ใช่ navy แล้ว · ห้ามไล่แก้สีทีละหน้า
- `--btn` = ปุ่มหลัก · `--hero` = ปุ่มสำคัญปุ่มเดียวต่อหน้า (แชทใหม่ · ส่งข้อความ · เพิ่มเพื่อน) · Kelvin เลือกแบบ ข (30 ธ.ค. 23:10): ไล่สีฟ้า→เขียว ตัวหนังสือ navy · รายการแชทว่าง = ปุ่มเพิ่มเพื่อนไล่สี ปุ่มแชทใหม่เป็นน้ำเงิน (`.fab.quiet`) · ห้ามเกิน 1 ปุ่มต่อหน้า
- ภาพ 3D `public/ui-3d` ≤ 25/12 KB ใช้ผ่าน `Pic3d` 3 จุดเท่านั้น (เข้าสู่ระบบ · รายการแชทว่าง · เพื่อนว่าง) · ห้ามใช้ในห้องแชท หน้าโทร หน้ากฎหมาย · ต้นฉบับ `scripts/ui-3d.py`
- test: `test/ui-refresh.test.ts` (contrast ทุกคู่สี) · `e2e/ui-refresh.e2e.ts` · `e2e/theme-rrevx.e2e.ts` · หน้าอื่น = ขั้น 2 รอแผน

## #ios-call-sound เสียงบน iPhone (issue #233 · 29 ธ.ค. 2569)
- `lib/ring.ts` `wakeAudio()`: iOS พัก AudioContext ทุกครั้งที่ไปพื้นหลัง → ปลุกเมื่อกลับมา/ทุกการแตะ/ก่อนส่งเสียง · ปลุกไม่ขึ้นใน 0.8 วิ = สร้างใหม่ · **ห้าม**กลับไปปลดล็อกครั้งเดียว (Safari ไม่นับ `pointerdown` ของนิ้วเป็นการแตะ)
- `DirectCall` `fixSound()`: กลับมาระหว่างสาย ไมค์ตาย = getUserMedia + `replaceTrack` (ไม่ renegotiate · relay ผู้เยาว์คงเดิม · คงสถานะปิดไมค์) · ไม่ได้ = ปุ่ม `call-resume`
- สัญญาณ `bg` (ส่งจาก iPhone เท่านั้น) → อีกฝั่งเห็นว่าสลับแอป · wakeLock เฉพาะ iPhone · iOS ตัดไมค์ตอนพื้นหลัง = เว็บแก้ไม่ได้ ต้องแอป iOS จริง
- test: `test/ios-ring.test.ts` · `e2e/ios-call-sound.e2e.ts`

## #call-minimize ย่อจอโทร 1:1 (issue #222 · 29 ธ.ค. 2569)
- ปุ่มลูกศรลงมุมซ้ายบน / ปุ่มย้อนกลับ = ย่อ → แถบสายใต้หัวห้อง (ชื่อ เวลา ไมค์ วางสาย) อ่าน/พิมพ์แชทได้ · แตะแถบ = เต็มจอ · วิดีโอ = `<video>` ตัวเดิมลอยใต้แถบ ลากได้ ไม่บังช่องพิมพ์ (`src/lib/use-call-mini.ts`)
- `DirectCall` state `mini` เปลี่ยนแค่ CSS `[data-mini]` · **ห้าม** render แยก/ถอด element ตอนย่อ (เสียง/ภาพจะหยุด) · ไม่แตะสัญญาณโทร/relay/native-call
- #call-expand-btn (issue #231): ปุ่ม "ขยายจอ" มีป้ายข้างไมค์ · แตะที่ว่างของแถบ/ภาพลอยก็ขยาย · นิ้วขยับ < 15px = แตะ (`DRAG_MIN`) ห้ามลดกลับ 6 (แตะภาพแล้วไม่ขยาย) · ยังไม่มีเฟรมภาพ = รูปโปรไฟล์ (`remoteFrame`)
- `__arenaBack()`: จอเต็ม = "handled" (ย่อ) ผ่าน `pushLayer` · ย่อแล้ว = "background" · ย้อนกลับเบราว์เซอร์ตอนย่อ = ข้อความเดิม ไม่วาง
- (เปลี่ยนแล้วโดย #call-stay: ถามเฉพาะออกจากแชท) ตอนย่อ แตะลิงก์ที่ออกจากห้อง = ถามก่อน (`useLeaveAsk`) เพราะออกจากหน้า = วางสาย · ลิงก์ที่เปิดในหน้าเดิมใส่ `data-stay`
- test: `e2e/call-ui.e2e.ts` (ท้ายไฟล์) · `call-bg-keep` · `call-native-state` · `call-speaker` · `photo-viewer-call`

## #stt-spoken-lang ถอดเสียงตามภาษาที่พูด (issue #232 · 29 ธ.ค. 2569)
- ภาษาเสียง ≠ ภาษาเมนู: `services/speech-lang.ts` `spokenLang()` จุดเดียว (ห้อง + ผู้ช่วย AI) = `profiles.speech_lang` → ตัวอักษรของข้อความที่พิมพ์เอง (`lib/typed-lang.ts`) → `ui_locale` · **ห้าม**ส่งภาษาว่างให้โมเดลเดาเอง
- ห้องแชท `runWhisper(strict)`: turbo ล้ม = error ให้กดใหม่ (ผลเก็บถาวร ห้ามตกไปตัวที่เดาภาษา)
- เจ้าของเสียงกด "ภาษาไม่ตรง?" → `transcribe {key, lang, replace}` ≤ 3 ครั้ง/คลิป นับโควตาเดิม → WS `{t:"transcript", key}` (ไม่มีคำถอด · ผู้รับโหลดใหม่ผ่านการตรวจสิทธิ์เดิม)
- `support_messages.spoken`: 0 พิมพ์เอง · 1 ถอดเสียง · null ก่อน 0059
- test: `test/speech-lang.test.ts` · `e2e/speech-lang.e2e.ts`

## สถานะ (1 ธ.ค. 2569 · #esport-cf)
ย้ายจาก Supabase/Netlify (PR #1) → **Cloudflare ทั้งหมด** ตามที่ Kelvin ยืนยัน · PR ใหม่ต่อจาก PR #1

| ข้อ | งาน | สถานะ |
| --- | --- | --- |
| 1 | Next.js บน Workers (`@opennextjs/cloudflare` + wrangler, custom entry `worker.ts`) | ✅ build ผ่าน · gzip 929 KiB (เพดาน Free 3 MiB) |
| 2 | D1: schema 16 ตาราง (Postgres → SQLite) + ตาราง auth 5 ตาราง | ✅ `migrations/0001_init.sql` |
| 3 | แทน RLS: `src/server/authz.ts` + `services/*` · ESLint ห้ามหน้า/route query ตรง | ✅ |
| 4 | Durable Object `ChatRoom` (SQLite + WebSocket Hibernation) 1 ตัว/ห้อง: ข้อความสด, presence, typing, ยังไม่อ่าน | ✅ |
| 5 | Auth ทำเอง: Google OAuth (state + PKCE) + ลิงก์อีเมล (Discord เอาออกแล้ว #esport-no-discord 1 ธ.ค. 2569) · cookie HttpOnly + CSRF | ✅ โค้ด · ⏳ รอ Kelvin ใส่ client/secret |
| 6 | R2 รูปแนบ + สติกเกอร์ | ✅ โค้ด + test (miniflare) · ⏳ R2 ยังไม่เปิดบนบัญชี |
| 7 | Test | ✅ 148 ข้อผ่าน (+ความปลอดภัย 17) · เดิม 131 (สิทธิ์ 56 ข้อเดิมครบ + DO/WebSocket 13 + auth 11 + ยินยอมผู้ปกครอง 16 + security 6 + เฟส 1 8 + โทร 13 + เกม/LFG/กิลด์ 11) |
| 8 | Preview workers.dev | ⏳ sandbox เข้า api.cloudflare.com ไม่ได้ → ตั้ง GitHub Actions แล้ว รอ secret |
| name | #esport-name: ชื่อ AaiixZ Arena + env production arena.aaiixz.com (ยังไม่ผูก) + cookie host-only + CSP/CORS | ✅ test 6 ข้อ |
| age | #esport-age: MIN_AGE 13 + ยินยอมผู้ปกครองไทย 13–19 + ถอน + ลบ 14 วัน | ✅ `migrations/0002_parental_consent.sql` + test 16 ข้อ |

### ที่เก็บข้อความถาวร: เลือก **DO SQLite** (ไม่ใช่ D1)
1. ข้อความ 1 ห้องอยู่ในที่เดียวกับ WebSocket → ส่ง/บันทึก/กระจาย ในคำขอเดียว ลำดับข้อความแน่นอน (DO ทำงานทีละคำขอ) และกันส่งซ้ำด้วย nonce ได้ง่าย
2. ไม่แย่งโควตาเขียนของ D1 (Free: 100k แถว/วัน ทั้งฐาน) — DO SQLite มีโควตาแยก · D1 เก็บแค่ `last_message_at` แบบหน่วงรวบ ≤ 1 ครั้ง/15 วินาที/ห้อง
3. ขยายตามจำนวนห้องได้เอง (ห้องละ DO) ไม่มีจุดคอขวดเดียว
ข้อเสีย: ค้นข้อความข้ามห้องไม่ได้ตรง ๆ (ยังไม่มีในแผน) · รายงาน/คิวรีวิวใช้ snapshot ที่เก็บใน D1 ตอนรายงาน

### ตัวส่งอีเมล (ฟรี) — แนะนำ **Resend** แผนฟรี
- ฟรี 3,000 ฉบับ/เดือน (100/วัน) API ง่าย (โค้ดรองรับแล้ว: secret `RESEND_API_KEY` + var `EMAIL_FROM`)
- ต้องยืนยันโดเมนผู้ส่ง (เพิ่ม DNS) ถึงจะส่งหาใครก็ได้ · ถ้ายังไม่มีโดเมน ใช้ได้แค่ส่งหาอีเมลเจ้าของบัญชี
- ทางเลือก: Brevo ฟรี 300 ฉบับ/วัน (ยืนยันอีเมลผู้ส่งได้โดยไม่ต้องมีโดเมน แต่ต้องเปลี่ยนโค้ดส่ง)
- `DEV_EMAIL_ECHO=1` แสดงลิงก์บนหน้าเว็บแทนส่งอีเมล — **ใช้ในเครื่องเท่านั้น ห้ามเปิดบน preview** (ใครก็ล็อกอินเป็นอีเมลใดก็ได้)

### อายุ / ยินยอมผู้ปกครอง (#esport-age · Kelvin ตัดสิน ง1 = ค, 1 ธ.ค. 2569 01:43)
- `MIN_AGE=13` ทุกโซน · `PARENTAL_CONSENT_TH_UNDER20=1` (เปิดเป็นค่าเริ่มต้น · ปิดได้ด้วย "0")
- โซนไทย 13–19: สถานะ `pending_consent` → ใช้ได้แค่ `/consent` (router บล็อก API อื่นด้วย 403 · roomAccess/DO ปฏิเสธ · ไม่มีโปรไฟล์สาธารณะ)
- Flow: วัยรุ่นกรอกอีเมลผู้ปกครอง (≤ 5 ครั้ง, เว้น 60 วิ) → ลิงก์ `/consent/parent?token=` → ยินยอม (ต้องตรงเวอร์ชันข้อความ) / ไม่ยินยอม (ลบบัญชีทันที)
- เก็บใน `parental_consents`: เวลา (`granted_at`), อีเมลผู้ปกครอง, เวอร์ชัน + ภาษาข้อความที่กด · token เก็บแค่ hash
- ถอนยินยอม: ลิงก์ `/consent/withdraw?token=` ในอีเมลยืนยัน → `suspended_at` + ลบ session + ตัด WebSocket ทุกห้อง
- ไม่ยินยอมใน 14 วัน → cron รายวัน (`17 3 * * *` UTC) ลบบัญชี: ข้อความใน DO, เซิร์ฟเวอร์ที่เป็นเจ้าของ, ทุกแถวใน D1
- ย้ายโซนออกจากไทยไม่พ้นการยืนยัน · โซนอื่นย้ายเข้าไทยตอนอายุ < 20 → ต้องยืนยัน
- โซนอื่น 13–17 = teen-by-default เหมือนเดิม
- **ข้อความยินยอม `src/consent/texts.ts` = ร่าง `draft-2026-12-01` (th/en) ต้องให้ทนายตรวจก่อนเบต้า** · เปลี่ยนข้อความ = เพิ่มเวอร์ชันใหม่

### ชื่อ / โดเมน (#esport-name · Kelvin เลือก 1 ธ.ค. 2569 01:56)
- ชื่อแอป **AaiixZ Arena** ทุกจุด (หน้าเว็บ, manifest PWA "Arena", title, อีเมลล็อกอิน/ผู้ปกครอง, ข้อความยินยอม) · repo ยังชื่อ esport-hub
- ข้อความยินยอมเปลี่ยนชื่อแอป = เวอร์ชันใหม่ `draft-2026-12-01-arena` (เวอร์ชันเดิมเก็บไว้)
- `wrangler.jsonc` → `env.production`: Worker `aaiixz-arena`, custom domain `arena.aaiixz.com`, D1 `aaiixz-arena`, `SITE_URL=https://arena.aaiixz.com` · **ยังไม่ผูกจริง** (deploy ผ่าน workflow "Deploy production" ที่ต้องกดเอง + พิมพ์ยืนยัน)
- cookie `__Host-eh_sid` / `__Host-eh_csrf` = host-only (ไม่มี `Domain=`) → ไม่ชนกับเกม AaiixZ บน aaiixz.com
- CORS: ตอบ `Access-Control-Allow-Origin` เฉพาะ origin ของ arena (production = SITE_URL เท่านั้น) · preflight origin อื่น = 403 · CSRF/WebSocket ตรวจ Origin เดียวกัน
- CSP หน้าเว็บ: `default-src 'self'`, `connect-src 'self' wss://arena.aaiixz.com`, `frame-ancestors 'none'` (ยังต้อง `'unsafe-inline'` สำหรับ Next) · API: `default-src 'none'`
- บัญชี AaiixZ Arena แยกจากบัญชีเกม aaiixz.com (คนละฐาน คนละ cookie) — เชื่อมบัญชีรอคำสั่ง

### ขั้นตอนผูก arena.aaiixz.com (Kelvin ทำ · ห้ามแตะ record อื่นของ aaiixz.com)
1. Cloudflare → Websites: ตรวจว่า zone `aaiixz.com` อยู่บัญชีเดียวกับ Workers (ถ้าไม่ใช่ แจ้ง DEV)
2. aaiixz.com → DNS → Records: ค้น `arena` ต้อง **ไม่มี** record ชื่อนี้ (ถ้ามี หยุดแล้วแจ้ง DEV — ห้ามลบเอง)
3. API token (ตัวเดียวกับ preview) เพิ่มสิทธิ์ Zone: Workers Routes Edit + DNS Edit โดย Zone Resources = **เฉพาะ aaiixz.com**
4. GitHub → esport-hub → Actions → "Deploy production (arena.aaiixz.com)" → Run workflow → พิมพ์ `arena.aaiixz.com`
5. ตรวจ: DNS มี record ใหม่ `arena` (Worker) แค่ตัวเดียว record อื่นเหมือนเดิม · เปิด https://arena.aaiixz.com ได้
6. Worker `aaiixz-arena` → Settings → Variables and Secrets: ใส่ `GOOGLE_*`, `RESEND_API_KEY` (แยกจาก preview) · OAuth redirect = `https://arena.aaiixz.com/api/auth/callback/google`
7. อีเมล: Resend → Add domain `arena.aaiixz.com` → เพิ่มเฉพาะ record ที่ Resend ให้ (`resend._domainkey.arena`, `send.arena`) — ไม่แตะ MX/SPF ของ aaiixz.com
8. ถอนการผูก: Worker → Settings → Domains & Routes → ลบ custom domain (Cloudflare ลบเฉพาะ record ของ arena)

## #call-stay สาย 1:1 อยู่เหนือหน้าห้อง (issue #231 PR 2 · 29 ธ.ค. 2569)
- `src/lib/call-line.ts` (ไม่มี React) = ที่เก็บสายเส้นเดียวของแอป · `CallHost` (layout ราก) วาด `DirectCall` ลง element เดียวที่**ย้าย**ไปช่อง `CallSlot` ของหน้าที่เปิดอยู่ → RTC/ไมค์/เสียงไม่ถูกถอด · หน้าใหม่ที่มีหัวเองต้องวาง `<CallSlot />` ใต้หัว (ไม่มี = แถบไปอยู่บนสุดของหน้า)
- ออกจากห้องระหว่างสาย = `keep()` รับ WebSocket **เส้นเดิม** ไปถือต่อ (อีกฝั่งไม่เห็นว่าหลุด) · หลุด = ต่อใหม่พร้อม `hold` · วาง → `call_mb` → ปิดเส้น · กลับเข้าห้อง = ห้องเปิดเส้นของแชทเอง สายใช้เส้นเดิม
- **ห้าม** `location.href/assign/reload` ในหน้าแชทตรง ๆ → ใช้ `chatGo()` / `chatReload()` (`src/lib/chat-go.ts`): ระหว่างสายเปลี่ยนหน้าแบบไม่โหลดใหม่
- ปุ่มย้อนกลับ: ห้องของสาย = กติกาเดิม (ย่อ → เตือน) · หน้าอื่น = หน้าก่อนหน้า (`setCallAway` → `__arenaBack()` คืน `""`)
- ถามก่อนออกเฉพาะลิงก์ที่ออกจากแชท (หน้าแรก Super Apps / Ride / ส่งของ = คนละแอปบนโดเมนเดียว โหลดหน้าใหม่ สายจบ)
- ระหว่างสาย: อัดข้อความเสียง โทรห้องอื่น ห้องเสียง และคุยเสียงกับผู้ช่วย = ปิดพร้อมเหตุผล (ไม่แย่งไมค์)
- test: `test/call-line.test.ts` · `e2e/call-stay.e2e.ts` (คู่ `sy*` แยกต่อเบราว์เซอร์)

## เฟส 1 เทียบแผนทีละข้อ (#esport-p1 · 1 ธ.ค. 2569)
| # | ข้อในแผน | สถานะ | หน้า / ที่อยู่ |
| --- | --- | --- | --- |
| 5 | แชทสด Realtime: ส่ง แก้ ลบ แนบรูป สติกเกอร์ กำลังพิมพ์ ยังไม่อ่าน | ✅ | `/c/<room>` · DO `ChatRoom` (WebSocket) · ยังไม่อ่าน = จุดในรายการห้อง/DM (ขึ้นช้าได้ ≤ 15 วิ: รวบเขียน D1) |
| 6 | DM ตัวต่อตัว + กลุ่ม DM | ✅ | `/dm` (เลือกคนเซิร์ฟเวอร์เดียวกัน · กลุ่ม ≤ 10) · `/u/<id>` ปุ่มส่งข้อความ |
| 7 | เซิร์ฟเวอร์ + ห้องย่อย + ลิงก์เชิญ + บทบาท | ✅ | `/home` สร้าง/เข้าด้วยโค้ด · `/s/<id>` ห้อง (สร้าง/เปลี่ยนชื่อ/ลบ), ลิงก์เชิญ (จำกัดครั้ง/หมดอายุ/คัดลอก/ยกเลิก), สมาชิก (ตั้ง admin/ลด/เตะ), ตั้งค่า, ออก/ลบ · `/invite/<code>` |
| 8 | สติกเกอร์แพ็กฟรีชุดแรก (R2) | ✅* | แพ็ก Starter 12 ชิ้น (ออกแบบเอง SVG) เป็นไฟล์ static `public/stickers` — ไม่ต้องมี R2 · *R2 รอ Kelvin (โค้ดรองรับแพ็ก R2 แล้ว) |
| 9 | โซนประเทศ: เลือกตอนสมัคร เปลี่ยนได้ Discover กรองโซน | ✅ | onboarding · `/settings` เปลี่ยนโซน · `/discover?zone=` |
| 10 | วันเกิด, teen-by-default, รายงาน/บล็อก, คิวรีวิวแอดมิน | ✅ | รายงาน: ข้อความ (แตะข้อความ)/ผู้ใช้/เซิร์ฟเวอร์ · บล็อก: `/u/<id>`, เลิกบล็อกใน `/settings` · `/admin` คิวรีวิว + ซ่อนข้อความ |
| – | รูปแนบโดยไม่มี R2 | ✅ | เก็บใน SQLite ของห้อง (DO) ≤ 1 MB/รูป · client ย่อรูปเหลือ ≤ 1280px ก่อนส่ง · มี R2 เมื่อไรใช้ R2 อัตโนมัติ |
| – | ลดคำขอ + ตัวนับรายวัน | ✅ | ปิด prefetch ของลิงก์ทั้งหมด · manifest/ไอคอน/สติกเกอร์เป็น static · ไม่มี polling (WebSocket + reconnect แบบถอยเวลา) · typing ≤ 1 ครั้ง/3 วิ · read ≤ 1 ครั้ง/5 วิ · รูปแนบ cache 7 วัน · `/admin` แสดงคำขอวันนี้/14 วัน + ทั้งบัญชี (ถ้าตั้ง `CF_ANALYTICS_TOKEN`) |

## เฟส 2 โทรเสียง/วิดีโอ (#esport-p2 · Kelvin อนุมัติ ง2 ง3 1 ธ.ค. 2569)
| # | งาน | สถานะ | ที่อยู่ |
| --- | --- | --- | --- |
| 1 | โทร 1:1 WebRTC P2P + TURN เฉพาะต่อตรงไม่ได้ · signaling ผ่าน DO ของ DM | ✅ ทดสอบจริงในเบราว์เซอร์ (ต่อตรง + ผ่าน TURN ด้วย coturn) | `DirectCall.tsx`, DO `onCall` |
| 2 | ห้องเสียงกลุ่มใน channel ผ่าน Cloudflare Realtime SFU | ✅ โค้ด + test (mock API) · ⏳ ยังไม่ได้ต่อ SFU จริง (รอ secret) | `VoiceRoom.tsx`, `services/calls.ts`, `calls/sfu.ts` |
| 3 | วิดีโอกลุ่มฟรี ≤ 360p, ≤ 8 จอ, simulcast · 720p/HD = flag พรีเมียม ปิดไว้ | ✅ จอที่ 9 ได้เสียงแต่ถูกปฏิเสธวิดีโอ (test) | `calls/config.ts` `PREMIUM_VIDEO_ENABLED=0` |
| 4 | แชร์จอกลุ่ม 720p/15fps | ✅ โค้ด (นับเป็น 1 จอใน 8) | `VoiceRoom.tsx` |
| 5 | สิทธิ์โทร = สิทธิ์ DM (teen-by-default) · pending/บล็อก/ระงับโทรไม่ได้ · ถอนยินยอม = ตัดสาย | ✅ test | DO `callAllowed` |
| 6 | มิเตอร์ GB ขาออก/วัน (Realtime + TURN) ใน /admin · เพดาน 100 GB/วัน, 3,000 GB/เดือน | ✅ | `calls/meter.ts`, `/admin` |
| 7 | ≥ 80% แจ้งแอดมิน (ครั้งเดียว/วัน, อีเมลถ้ามี Resend + แถบเตือนใน /admin) · ≥ 100% ปิดวิดีโอกลุ่มใหม่ถึงวันถัดไป (เสียงได้) | ✅ test | `checkMediaAlerts` (cron รายชั่วโมง + ตอนเปิดวิดีโอ) |
| 8 | signaling ผ่าน WebSocket เดิม ไม่มี polling · Workers Free | ✅ | cron เปลี่ยนเป็นรายชั่วโมง (24 คำขอ/วัน) |

### ข้อมูลที่วัดจริง (Chromium กล้อง/ไมค์จำลอง, เครื่อง DEV, 31.5 วินาทีต่อสาย, รวมสองทิศทาง)
| สาย | ไบต์ที่มิเตอร์บันทึก | ต่อชั่วโมง/สาย |
| --- | --- | --- |
| วิดีโอ 1:1 ต่อตรง 640×360 | 1.61 MB (p2p) | ≈ 0.18 GB (ไม่เสียเงิน: ไม่ผ่าน Cloudflare) |
| วิดีโอ 1:1 ผ่าน TURN (บังคับ relay, coturn ในเครื่อง) | 1.72 MB (turn_est) | ≈ 0.20 GB |
| เสียง 1:1 ต่อตรง | 0.19 MB (p2p) | ≈ 0.02 GB |
- ภาพจำลองนิ่งกว่ากล้องจริง → กล้องจริงสูงสุดตามเพดาน bitrate 500 kbps/ทิศ ≈ 0.45 GB/ชม./ทิศ
- SFU กลุ่ม (คำนวณ ยังไม่ได้วัด): 8 คนเปิดกล้อง (ดึงชั้นเล็ก 150 kbps) ≈ 8 × 7 × 150 kbps ≈ 3.8 GB/ชม./ห้อง · ห้องเสียง 10 คน ≈ 10 × 9 × 32 kbps ≈ 1.3 GB/ชม. → เพดาน 100 GB/วัน ≈ 26 ชั่วโมง-ห้องวิดีโอ 8 จอ

### รอ Kelvin (เงิน — เปิดเอง)
1. **Realtime SFU**: Cloudflare dashboard → Realtime → SFU → Create application → ได้ App ID + App Token
   → Worker (preview/production) → Settings → Variables and Secrets: `REALTIME_APP_ID` (Text) + `REALTIME_APP_SECRET` (Secret)
2. **TURN**: Realtime → TURN → Create TURN key → ได้ Key ID + API Token → Secret `TURN_KEY_ID` + `TURN_KEY_API_TOKEN`
3. ถ้าขั้น 1–2 ขอผูกบัตร/อัปเกรดแพ็กเกจ → **หยุด** แล้วตัดสินเอง (ฟรี 1,000 GB/เดือน แล้ว $0.05/GB · Workers ยังเป็น Free)
4. **แจ้งเตือนบิล $50 / $90**: dashboard → Manage Account → Notifications → Add → Billing → "Usage Based Billing" → เลือกบริการ Realtime/Calls → ตั้งเกณฑ์ 2,000 GB (≈ $50) และ 2,800 GB (≈ $90) ส่งเข้าอีเมล Kelvin (ชื่อเมนูอาจต่างเล็กน้อย — ยังไม่ได้ตรวจกับบัญชีจริง)
5. (แนะนำ) `CF_ANALYTICS_TOKEN` สิทธิ์ Account Analytics: Read + `CF_ACCOUNT_ID` → มิเตอร์ใช้ยอดเรียกเก็บจริงของ Cloudflare คู่กับยอดที่ client วัด (ใช้ค่ามากกว่า)

## เฟส 3 เกมยอดนิยม + หาทีม + กิลด์ Lumivara (#esport-p3)
| # | งาน | สถานะ | ที่อยู่ |
| --- | --- | --- | --- |
| 0 | มิเตอร์ GB ปลอมค่าไม่ได้: ไบต์ที่ client รายงาน ≤ บิตเรตรับสูงสุด × เวลาในสาย/ห้อง × จำนวนสตรีม (+25%) · มี `CF_ANALYTICS_TOKEN` → ตัดวิดีโอตามยอด Cloudflare (client = ตัวเตือน) | ✅ test | DO `addStats`, `meter.enforcementBytes` |
| 1 | `/games` อันดับต่อโซน: 60% กิจกรรมสมาชิก 7 วัน + 25% Twitch + 15% Steam · โซน > 5,000 คน สมาชิก 80% · น้ำหนักตั้งได้ `GAME_SCORE_WEIGHTS` | ✅ | `games/score.ts` (คำนวณตอนเปิดหน้า ไม่เขียน D1) |
| 2 | กำลังเล่น + เกมโปรด (`/settings`) · ผูกเซิร์ฟเวอร์กับเกม · นับข้อความ/คนเข้ากลุ่ม/LFG ต่อเกมต่อโซน (ข้อความรวบเขียนจาก DO ตอน alarm) | ✅ | `game_activity_daily` |
| 3 | Twitch Top Games + IGDB + Steam (ฟรี) → D1 · ไม่มี key = ข้อมูลสมาชิก + Steam ไม่ error | ✅ test (API จำลอง) | `games/ingest.ts` |
| 4 | cron รายชั่วโมงตัวเดิม · ภายนอกทั้งรอบ ≤ 40 (เกม ≤ 33) · **CPU ประมวลผลต่อรอบ ≈ 0.95 ms** (Node, `scripts/measure-cron-cpu.mjs`) | ✅ | `scheduled.ts` |
| 5 | `/g/<slug>`: กลุ่มยอดนิยมในโซน, หาทีม, กิจกรรม/ทัวร์นาเมนต์ (วันเวลาเท่านั้น), ปุ่ม "เข้ากลุ่มเกมนี้" | ✅ | |
| 6 | LFG: เกม/แรงก์/โซน/ภาษา/เวลา หมดอายุเอง (1–72 ชม.) · เข้าร่วม = DM ตาม canDm · รวมเป็นกลุ่ม DM · วัยรุ่นเห็นเฉพาะโพสต์ที่ DM ถึงได้ · โพสต์วัยรุ่นเห็นเฉพาะคนเซิร์ฟเวอร์เดียวกัน · รายงาน/บล็อก | ✅ test | `services/lfg.ts` |
| 7 | "เกมในเครือ AaiixZ" บน `/games` แยกจากอันดับ ติดป้าย · Lumivara เด่น · ลิงก์หน้าแรกเท่านั้น (ตัด path ทิ้ง) · ไม่มีลิงก์เติม Gold ทั้งวัยรุ่น/ผู้ใหญ่ | ✅ test | `affiliateHome` |
| 8 | แม่แบบ "กิลด์ Lumivara" (ประกาศเฉพาะแอดมิน/แชท/หาปาร์ตี้/ห้องเสียง) · ลิงก์ HMAC จากเกม `/link/lumivara` · สเปกฝั่งเกม `docs/lumivara-link.md` | ✅ test | `services/guild.ts` |

### รอ Kelvin (เฟส 3)
1. **Twitch developer app (ฟรี)**: https://dev.twitch.tv/console → Register Your Application (Name: AaiixZ Arena, OAuth Redirect URL: `https://localhost` — ไม่ได้ใช้ล็อกอิน, Category: Website Integration, Client Type: Confidential) → ได้ Client ID + New Secret
   → Worker → Settings → Variables and Secrets: `TWITCH_CLIENT_ID` + `TWITCH_CLIENT_SECRET` (Secret) — ใช้ทั้ง Twitch และ IGDB
2. **`LUMIVARA_LINK_SECRET`**: สุ่มยาว ≥ 32 ไบต์ ใส่เป็น Secret ใน Worker ของ Arena และในเซิร์ฟเวอร์เกม Lumivara (ค่าเดียวกัน)

## ชุดความปลอดภัยก่อนเบต้า — ประตู B (#esport-safety)
เช็กลิสต์เต็ม + สถานะ + รายการทนาย: **`docs/gate-b-checklist.md`**
- 0a `/games`: CPU คำนวณคะแนน ≈ 0.075 ms/คำขอ (1 โซน 300 เกม) + cache ผลต่อโซน 10 นาที (Cache API ไม่เขียน D1)
- 0b ลิงก์กิลด์: nonce ใช้ครั้งเดียว (payload v2) · สมาชิกที่ถูกแบนเข้าผ่านลิงก์ไม่ได้
- migration 0006 · test เพิ่ม 17 ข้อ (`test/safety.test.ts`) รวม 148
- **#esport-safety-fix (migration 0007, test รวม 152):** CSAM Tool เปิดแล้ว → ทางเลือก A (`MEDIA_CAPABILITY_URLS=1`) + `BETA_MODE=1` เป็นค่าเริ่มต้น production (`keep_vars: true` กัน deploy ทับตัวแปรใน dashboard) ·
  ข้อมูลจราจรตัด UA เหลือ user id/IP/source port (`TRAFFIC_PORT_HEADER` ถ้าตั้ง)/เวลา + append-only (trigger) · super admin จาก `SUPER_ADMIN_EMAILS` (อีเมลยืนยันแล้ว + audit) ·
  PDPA: `room_history` จำห้องที่ออก/ถูกเตะ/ถูกแบน/ออกกลุ่ม DM/ห้องถูกลบ (ก่อนลบห้องอ่านรายชื่อผู้เขียนจาก DO) → ดาวน์โหลด/ลบข้อความครบ · ไฟล์ดาวน์โหลดมีแต่ข้อความเรา + ชื่อห้อง/เวลา
  · หลัง deploy จริง: ตรวจ `/m/*` ได้ `cf-cache-status: HIT` และถูกสแกน ถ้าไม่ → ทางเลือก B (รอ Kelvin อนุมัติ R2)

## คู่มือในแอป (#esport-guide · Kelvin 1 ธ.ค. 2569 23:54)
- `/help` (ไม่ต้องล็อกอิน): สารบัญ + 11 หัวข้อ 21 ขั้น มีรูปทุกขั้น · ทางเข้า: ปุ่มบนสุดใน Settings · หน้าว่างแชท/เพื่อน · ลิงก์หน้า login
- โครง `src/guide/topics.ts` · ข้อความ `src/guide/text/<locale>.ts` (zh/ko/lo = MACHINE DRAFT) · รูป `public/guide/<locale>/<topic>-<n>.webp` (static ≤ 60KB/รูป ไม่นับขนาด Worker)
- UI เปลี่ยน → ถ่ายรูปใหม่: `scripts/guide-shots.mjs` (ข้อมูลสมมติใน DB แยก `--persist-to` · QR เบลอ · ลิงก์แทนด้วยตัวอย่าง · ไฮไลต์ปุ่มด้วยกรอบแดง) · test เช็กรูปครบทุกหัวข้อทุกภาษา

## กลุ่มสนทนา (#esport-group-chat · Kelvin ถาม 1 ธ.ค. 2569 23:49)
- ✎ หน้าแรก → `/new` (กลุ่มใหม่ · เพิ่มเพื่อน · รายชื่อเพื่อน) → `/new/group` ติ๊กเพื่อน 2–9 คน + ชื่อ → สร้าง → เข้าแชทกลุ่มทันที
- ⋯ ในแชทกลุ่ม (`GroupMenu.tsx`): สมาชิก (คนสร้างเอาออกได้ · รายงานรายคน) · เพิ่มเพื่อน (≤10) · เปลี่ยนชื่อ · ออกจากกลุ่ม
- กฎ (`services/dm.ts`): เพิ่มได้เฉพาะคนที่ DM ถึงได้ · กลุ่มที่มีผู้เยาว์ ทุกคู่ที่มีผู้เยาว์ต้อง DM ถึงกันได้ (`group_minor_protected`) · ≤10 (`group_full` + แนะนำสร้างเซิร์ฟเวอร์) · สร้างกลุ่ม/วัน 10 (บัญชีใหม่ 2) · เอาออก/ออก = บันทึก room_history
- สถานะ: PR จาก main (branch `claude/nifty-maxwell-qs9pwk-groups`) · รอ Kelvin merge

## ปุ่มติดตั้งแอป (#esport-install · Kelvin 1 ธ.ค. 2569 23:42)
- `src/components/Install.tsx` + `src/lib/install.ts`: เก็บ beforeinstallprompt ตั้งแต่โหลดหน้า (import ผ่าน RegisterSW) · แถบบน /home (ปิดได้ จำ 7 วันใน localStorage) · ไอคอน 📲 ใน header หลังล็อกอิน · แถวใน /settings (แสดงเสมอ)
- Android/Chrome/Edge/Samsung = prompt() · iPhone/iPad Safari = คำแนะนำ แชร์ → เพิ่มไปยังหน้าจอโฮม · LINE/Facebook/Messenger/IG/TikTok in-app = ให้เปิดใน Chrome/Safari + ปุ่มคัดลอกลิงก์ · ติดตั้งแล้ว (standalone/appinstalled) = ซ่อน · ไม่มีในหน้า login/onboarding
- ไอคอนแอป (#esport-icon): ต้นฉบับ `public/icons/arena-icon.svg` (พื้น #0e1016 เต็ม · เนื้อหาใน 69% กลาง = maskable ปลอดภัย) → `python3 scripts/make-icons.py` (Chromium ของ Playwright แปลง SVG + ตรวจวงปลอดภัยอัตโนมัติ) สร้าง icon-192/512/512-maskable, apple-touch-icon 180, icon-48, favicon-32, `public/favicon.ico` (16/32/48) · เปลี่ยนไอคอนแล้วถ่ายรูปคู่มือ install-1/2 ใหม่ด้วย `scripts/guide-shots.mjs`
- โลโก้ในแอป (#esport-logo · Kelvin อนุมัติ 2 ธ.ค. 00:31): `<Logo>` (`src/components/Logo.tsx`, ค่าใน `src/lib/logo.ts`) ใช้ `/icons/arena-icon.svg` alt "AaiixZ Arena" · อยู่ใน Header (/, /login, /onboarding, /help, consent, waitlist) + hero ของ / /login /onboarding /help + header แอป (/home และทุกแท็บเมนูหลัก, กดกลับ /home) + แถบ/แผ่น/แถวติดตั้งแอป · อีเมลล็อกอินเป็น HTML+text รูป `<origin>/icons/icon-192.png` (PNG เพราะอีเมลไม่แสดง SVG · ไม่มีรูปโดเมนอื่น) · test `test/logo.test.ts`
- **โลโก้ธงทัพโรมัน (#esport-logo-banner · Kelvin อนุมัติ 2 ธ.ค. 01:37 · แทนโลโก้ A+วงแหวน)**: วาดเวกเตอร์เอง `python3 scripts/make-logo.py` → `public/icons/arena-icon.svg` (ใหญ่ ธงกินกรอบ) · `arena-icon-maskable.svg` (ใหญ่ ในวงปลอดภัย 80%) · `arena-icon-md.svg` (ธง+คาน+A+พู่ ไม่มีพวงมาลัย/เสา) · `arena-icon-sm.svg` (ธงเต็มกรอบ+ขอบทอง+A) → `python3 scripts/make-icons.py` สร้าง PNG/favicon ครบชุด + `logo-email.png` · `<Logo>` เลือกระดับตามขนาด (`logoSrc`: ≥96 ใหญ่ · 24–95 กลาง · <24 เล็ก) · ภาพเทียบ `docs/review/logo-banner/`
- ไอคอน UI (#esport-ui-icons · Kelvin 2 ธ.ค. 00:36): ไอคอนเส้น Lucide v0.460.0 (ISC/MIT) ฝัง inline ใน `src/lib/icon-data.ts` (คัดเฉพาะที่ใช้ · ไม่มีโดเมนอื่น) · `<Icon>` / `<IconButton>` / `iconButtonProps` กลางที่ `src/components/Icon.tsx` (ไอคอน aria-hidden · ปุ่มบังคับ label = aria-label + title จาก i18n) · สไตล์ `.ibtn-glass/accent/danger/ok` กลม 44px glass ม่วง→ฟ้าอมม่วง glow ตอน hover/active · เมนูล่างแท็บที่เลือกมีเส้นเรืองแสง · ไม่มีแอนิเมชันวน · prefers-reduced-motion ปิด transition · คู่มือใช้ `{phone}` ในข้อความ → แสดงไอคอนจริง (`src/guide/icons.ts`) · ห้ามใช้อีโมจิเป็นไอคอนปุ่ม (test `test/ui-icons.test.ts`) · ภาพก่อน/หลัง `docs/review/ui-icons/`
- ไอคอนวิดีโอ/กล้อง (#esport-ui-icons-fix1 · Kelvin เลือก 2 ธ.ค. 01:55 "วิดีโอ ข + กล้อง ข"): ออกแบบเอง `video-call` (กล่องมนไม่เติม + คลื่น 2 เส้น) `camera-phone` (กล้องมือถือมน ไม่มีหัวนูน เลนส์ใหญ่ + จุดแฟลช) + `phone-d` `send-d` `sticker-d` เส้น 2px ปลายมนชุดเดียวกัน ใน `src/lib/icon-data.ts` · เปลี่ยนที่ `src/lib/icon-style.ts` · ภาพก่อน/หลัง `docs/review/ui-icons/video-camera-before-after.webp`
- ทุกอุปกรณ์ (#esport-responsive · Kelvin 2 ธ.ค. 00:57): `<MainNav>` ไฟล์เดียว = เมนูล่าง <1024 / แถบซ้าย ≥1024 (CSS ล้วน) · /home ≥768 = รายการ + แผงว่าง · ห้องแชท `room-shell`: ≥768 รายการแชทซ้าย (`ChatPane` โหลด /api/chats เฉพาะจอกว้าง มือถือไม่ยิงเพิ่ม) · ≥1024 + แถบเมนู · ≥1440 + แผงสมาชิก/รายละเอียด · ข้อความ/ช่องพิมพ์กว้างสุด 860px · ช่องพิมพ์ textarea (คอม Enter ส่ง Shift+Enter ขึ้นบรรทัด · จอสัมผัส Enter = ขึ้นบรรทัด · ไม่ส่งระหว่าง IME) · Esc ปิดเมนู (`useEscape`) · คลิกขวา/Enter ที่ข้อความเปิดเมนูข้อความ · `--vvh` จาก visualViewport + `interactive-widget=resizes-content` คีย์บอร์ดไม่บัง · safe-area ทุกด้าน · input ≥16px · ปุ่ม ← ใช้ history.back เมื่อมาจากหน้าในแอป (`BackLink` + `NavTracker`) · skeleton นิ่ง (`loading.tsx`) · **E2E ถาวร** `pnpm e2e` (`playwright.config.ts`, `e2e/`): 9 ขนาดจอ × 5 ภาษา × Chromium/WebKit/Firefox ใน CI job `e2e` (เครื่อง DEV รันได้แค่ Chromium) · ภาพก่อน/หลัง `docs/review/responsive/`
- KOOL ตอบเรื่องสายเข้าไม่ดังจากคู่มือทันที (#calls-instant · issue #253): เรื่องเดียวล้วน ๆ + รู้ยี่ห้อ = คู่มือของยี่ห้อนั้น · ไม่รู้ = ถามยี่ห้อ 1 ครั้งพร้อมปุ่ม · หลายเรื่อง/ทำแล้วยังไม่ดัง/iPhone = AI หรือแอดมินเดิม (`instantHelp` ใน `src/server/ai/call-help.ts`) · ไม่เรียก AI ไม่ใช้โควตา · นับที่ `ai_admin_usage_model_daily` แถว `call-guide:steps` / `call-guide:ask`
- สติกเกอร์เคลื่อนไหว (#esport-anim-stickers · Kelvin 2 ธ.ค. 00:37): แพ็กฟรี Arena Hype 12 + Vibes 12 ตัวละคร "Volt" ออกแบบเอง (ก้อนม่วง + เสาสายฟ้าเหลือง) · สร้างด้วย `python3 scripts/make-stickers.py` → `public/stickers/{hype,vibes}/<name>.svg` + `still/` · SVG+CSS เล่น 3 รอบ รอบละ 1–3 วิ แล้วหยุดเอง · reduced-motion = นิ่ง (ในไฟล์ + ฝั่ง client) · migration `0011_anim_stickers.sql` (คอลัมน์ `stickers.animated`) · `StickerImg` เริ่มเล่นเมื่ออยู่บนจอ (IntersectionObserver) แตะเล่นใหม่ (`?p=n`) · `StickerPicker` แท็บแพ็ก + ใช้ล่าสุด (localStorage) + ค้นหา 5 ภาษา (`src/stickers/keywords.ts`, zh/ko/lo machine draft) · ตัวอย่างเคลื่อนไหวตอน hover/กดค้าง · ข้อความเก็บแค่ sticker id · แพ็กพิเศษ Arena Plus = งาน premium · ภาพรวม `docs/review/stickers/all-24.webp`
- สติกเกอร์ 3D (#stickers-3d · issue #254 · Kelvin 31 ธ.ค. 19:45): 8 ชุด × 8 ตัว ฟรี อยู่ก่อน Starter/Hype/Vibes (`0060_stickers_3d.sql` · ชื่อ "Arena Hype" → "Hype" slug เดิม) · ข้อความเก็บแค่รหัส คำ/ภาพ/ชื่ออ่านออกเสียง/แจ้งเตือนตามภาษาผู้รับ (`src/stickers/three-d.ts`) · ไฟล์ SVG ประกอบตอน build ไม่เก็บใน git (`design/stickers-3d/README.md`) · เทศกาลขึ้นบนสุด 7 วันก่อน–1 วันหลัง เวลาไทย (`src/stickers/festivals.ts`) — **ต้องเติมวันลอยกระทงและบุญธาตุหลวง 2027 เมื่อมีประกาศทางการ** · ห้ามเพิ่มคำทำนองยืนยันการโอนเงิน · ชุดอิ๊กซี่ 12 ตัวอยู่บนสุด (#mascot-guide · issue #256 · `0061_stickers_guide.sql`)
- ตัวเลือกเกม (#esport-games-picker · Kelvin 2 ธ.ค. 01:36): `<GamePicker>` ชุดเดียว (`src/components/GamePicker.tsx`) ใช้ที่ กำลังเล่น/เกมโปรด (/settings) + ผูกเซิร์ฟเวอร์กับเกม · ข้อมูล `GET /api/games/picker?zone=` (`pickerCatalog`: เกมจริงทั้งหมด + 12 อันดับโซน · ไม่ส่งรูปปก) · กติกาเกมจริง `src/server/games/catalog-rules.ts` (`REAL_GAME_SQL` = มี IGDB id/เกมเริ่มต้น g-*/เกมในเครือ + denylist หมวด Twitch ที่ไม่ใช่เกม) ใช้ทั้งแคตตาล็อก/ค้นหา/อันดับ /games + cron ไม่เพิ่มหมวดที่ไม่ใช่เกม · migration `0012_games_picker.sql` (`games.aliases` ชื่อย่อ + Honkai: Star Rail, TFT) · ไอคอนเกม = ตัวอักษร+สีตามแนว (ไม่โหลดรูปโดเมนอื่น · ถ้าอยากได้ปกจริง: cache ปกผ่าน Worker ตัวเองตอน cron = นับคำขอ/พื้นที่ ต้องคุยก่อน)
- ตั้งค่าโปรไฟล์ (#esport-profile · Kelvin 2 ธ.ค. 01:36): /settings = รายการหัวข้อ (โปรไฟล์ · เกม · ความเป็นส่วนตัว · การแจ้งเตือน · ภาษา/โซน · บัญชี · ความปลอดภัย) → `/settings/[section]` (คอม ≥1024 แถบหัวข้อซ้าย) · `services/profile-settings.ts` + migration `0013_profile.sql` (bio/สถานะหมดอายุ/แบนเนอร์สำเร็จรูป/avatar_mode/username_changed_at/ค่าความเป็นส่วนตัว + ตาราง `avatars` (≤200KB ใน D1 · URL ลับ `/m/a/<token>` cache สาธารณะ = สแกน CSAM แบบรูปแนบ) + `game_handles`) · @username 1 ครั้ง/30 วัน · ชื่อแอบอ้างห้าม (`isReservedName`) · ข้อความโปรไฟล์ผ่านตัวกรองคำหยาบ+ลิงก์ดำ · ผู้เยาว์บังคับ "เฉพาะเพื่อน/เซิร์ฟเวอร์เดียวกัน" · ปิดแสดงออนไลน์ → Worker ส่ง `x-eh-hidden` ให้ DO ไม่ใส่ในรายชื่อออนไลน์ · รายงานผู้ใช้เก็บ snapshot โปรไฟล์ · PDPA export มีข้อมูลใหม่ครบ (รูปเป็น base64) · ลบบัญชี = CASCADE · การแจ้งเตือน = ที่วางของ push (PR-A) · แถวใหม่ใน docs/legal-review-pack.md
- **แจ้งเตือน push (#esport-discordlike PR-A)**: ทำเองด้วย WebCrypto `src/server/push/webpush.ts` (aes128gcm RFC 8291 + VAPID ES256 · ส่งได้เฉพาะ FCM/Mozilla/Apple/Windows) · `services/push.ts` (ลงทะเบียน ≤10 อุปกรณ์/คน · ซ่อนข้อความบนจอล็อก · ปิดเสียงต่อแชท · ผู้รับ: DM/กลุ่มทุกข้อความ · ห้องเซิร์ฟเวอร์เฉพาะ @username ที่เข้าห้องได้ · ตัดบล็อก/วัยรุ่นถูกคนแปลกหน้าแท็ก/คนที่เปิดห้องอยู่) · DO ChatRoom มี `push_outbox` + alarm 1.5 วิ ส่ง ≤40/รอบ (alarm เดียวรวมกับ flush 15 วิ) · สายเข้า = push urgent TTL 30 วิ · คำขอเพื่อน = ส่งตรง ≤5 · 404/410 ลบ subscription · migration `0014_push.sql` · หน้า /settings/notifications (ขอสิทธิ์หลังกดเท่านั้น · iPhone ต้องติดตั้งแอปก่อน) · ปุ่มกระดิ่งหัวแชท (DM จอแคบอยู่ในเมนู ⋯) · **คีย์: Kelvin สร้างเองในเครื่อง `npx web-push generate-vapid-keys` → ตั้ง `VAPID_PUBLIC_KEY` (var), `VAPID_SUBJECT` (var เช่น mailto:...), `VAPID_PRIVATE_KEY` (secret) ใน Worker · ไม่ตั้ง = ปิด push ไม่ error**
- **แปลภาษาในแชท (#esport-translate · Kelvin 2 ธ.ค. 11:03)**: ปุ่ม "แปล" ใต้ข้อความภาษาอื่น (ตรวจภาษาจากตัวอักษร `src/lib/translate-text.ts` ไม่เสียโควตา) + สวิตช์แปลอัตโนมัติต่อแชท (ค่าเริ่มต้นใน /settings/language · เก็บในเครื่อง) · ลำดับ: Translator API ในเบราว์เซอร์ (on-device · รอ ≤2 วิ) → Worker `POST /api/rooms/:room/translate` → DO `translateMessage` (ตรวจสิทธิ์อ่านห้อง · cache ตาราง `translations` ใน DO ต่อข้อความ+ภาษา · ซ่อน/แก้/ลบผู้เขียน = ลบคำแปล · ตัวกรองคำหยาบ/ลิงก์ดำกับคำแปล) → Workers AI `@cf/meta/m2m100-1.2b` (binding `AI` ใน wrangler.jsonc) · ไม่แปล @mention/ลิงก์/อีโมจิ/ชื่อเกม (ตัวยึด [[n]]) · โควตา: ฟรี 10,000 neurons/วัน ทั้งบัญชี · ≥80% หยุดอัตโนมัติ · 100% แจ้งสุภาพ · ≤500 ตัวอักษร · ≤200 ครั้ง/คน/วัน · มิเตอร์ใน /admin · migration `0015_translate.sql` (ตัวนับเท่านั้น) · **dev/E2E ใช้ `node scripts/wrangler-local.mjs` → wrangler.local.jsonc (ตัด ai binding) + `AI_MOCK=1`** เพราะ AI binding ใน dev ต้องต่อ remote+token
- **แนบไฟล์ทั่วไป (#esport-files · Kelvin 2 ธ.ค. 15:14)**: ปุ่มคลิปหนีบข้างกล้อง + ลากวางบนคอม · แถบ progress + ยกเลิก (XHR abort) · การ์ดไฟล์ (ไอคอนตามชนิด ชื่อ ขนาด วันหมดอายุ ปุ่มดาวน์โหลด · ไฟล์คนอื่นเตือนก่อนเปิด) · `POST /api/files?room=&name=` → ตรวจชนิดจาก magic bytes (`src/server/files/detect.ts`: pdf txt csv docx xlsx pptx mp3 m4a · zip อ่าน central directory · ห้ามมาโคร vbaProject/ไฟล์แฝง/exe ปลอม/html-svg ใน txt/zip ธรรมดา) → ชื่อผ่านตัวกรองคำหยาบ → เพดาน `FILE_MAX_MB`=5 (สูงสุด 25) · `FILE_DAILY_MB`=50/คน/วัน · อายุ `FILE_TTL_DAYS`=90 → เก็บใน DO ห้อง (ตาราง `files` + `file_chunks` ≤1 MB/chunk · ไม่ใช้ R2) · `GET /api/files/<key>` สมาชิกห้องเท่านั้น · attachment + nosniff + CSP sandbox + no-store · บัญชี <24 ชม. ส่งไม่ได้ (`new_account_files`) · ผู้เยาว์รับไฟล์เฉพาะเพื่อน/เซิร์ฟเวอร์เดียวกัน (การ์ดซ่อน + server 403) · เจ้าของปิดแนบไฟล์รายห้อง (`channels.allow_files` ใน Moderation) · ซ่อนข้อความ/ลบผู้เขียน/หมดอายุ (alarm เดิม) = ลบเนื้อไฟล์ คงชื่อ/ขนาดไว้กับข้อความ (คิวรีวิว) · ส่งออกข้อมูลมีรายการไฟล์+ลิงก์ · มาตรวัดพื้นที่รวมใน /admin เทียบ 5 GB ฟรี (`file_storage` ประมาณการ) · migration `0016_files.sql` (เพิ่มคอลัมน์/ตาราง ไม่แก้ข้อมูล) · **ไม่มีสแกนไวรัสฟรีบน Workers** · รายงานไฟล์ = รายงานข้อความ (ปุ่มเดิม)
- **สายถึงคนที่ไม่ได้เปิดแอป + ออนไลน์ตรงจริง (#esport-call-offline · Kelvin 2 ธ.ค. 17:01)**: สาเหตุ "They don't have the app open" = DO ห้อง DM ส่งสายได้เฉพาะ socket ที่เปิดห้องนั้นอยู่ (คู่สายอยู่หน้าอื่น/ปิดแอป = `peer_offline` ทันที) + socket ของแอปที่พักหลัง (TCP ยังไม่ขาด) ยังนับออนไลน์ · แก้: (1) ไม่ตัดทันที — สายเรียก ≤30 วิ (server ตัด 45 วิ) · push สายเข้าส่งทันที (ไม่รอรวบ 1.5 วิ) ถ้ามีอุปกรณ์ · ฝั่งโทรเห็น "ยังไม่ได้เปิดแอป — ส่งแจ้งเตือนแล้ว/ยังไม่เปิดแจ้งเตือน" · DO เขียน `call_invites` ให้หน้าอื่นในแอปเด้งแถบ "X กำลังโทรหาคุณ" (`GET /api/calls/incoming` ทุก 15 วิ เฉพาะตอนจอเปิด + เครื่องที่ยังไม่เปิดแจ้งเตือน) · เปิดห้อง = DO ส่งหน้ารับสายทันที · ไม่รับ/วาง/ปฏิเสธ = การ์ดในแชท (`messages.call` ใน DO) + ปุ่มโทรกลับ (2) heartbeat ping 25 วิ (DO ตอบอัตโนมัติ `setWebSocketAutoResponse` ไม่ปลุก DO) · socket เงียบ > 75 วิ = ไม่นับออนไลน์/ไม่ส่งสายไป · แอปซ่อน > 60 วิ = ปิด socket · กลับมา/online/pageshow = ต่อใหม่ทันที (3) หัวแชท DM 1:1 = "ออนไลน์" / "เห็นล่าสุด …" (Intl ตามภาษา · `profiles.last_seen_at` อัปเดตตอนเปิดแชท ≤1 ครั้ง/5 นาที · ปิดแสดงออนไลน์ = ไม่แสดง) · กลุ่ม/ห้องนับออนไลน์ไม่รวมตัวเอง · migration `0017_call_ring.sql` (เพิ่มคอลัมน์/ตาราง) · กฎผู้เยาว์/บล็อก/relay เดิม (ตรวจตอน invite+accept)

## เพดานสมัครต่อ IP + Waitlist (#esport-signup-cap · 1 ธ.ค. 2569)
- **ถอดเพดานสมัครต่อ IP แล้ว** (#remove-signup-cap Kelvin 23:54 10 ธ.ค. 2569 · CGNAT มือถือลาว) — `SIGNUP_PER_IP_DAY` ไม่ใช้แล้ว · ไม่มีการกั้น
- ยังเก็บ sha256(IP) + เวลา ใน `signup_ips` (migration 0010) เป็นสถิติดูอย่างเดียว ไม่ผูกบัญชี · cron ลบเกิน 2 วัน · ข้อความ `signup_ip_limit` คงไว้ (ลิงก์เก่า)
- BETA_MODE=0: ซ่อนลิงก์ Waitlist (หน้าแรก/login) · /waitlist = 404 · POST /api/waitlist = waitlist_closed

## เพื่อน + แชทแบบ WhatsApp (#esport-friends · Kelvin 1 ธ.ค. 2569)
- หน้าแรก /home = รายการแชท (DM + กลุ่ม DM + ห้องแรกของทุกเซิร์ฟเวอร์ + ห้องที่ปัก 📌) เรียงข้อความล่าสุด · ค้นหา · ปุ่มลอยแชทใหม่ · ว่าง = ปุ่มเพิ่มเพื่อน · รีเฟรชทุก 20 วิ
  - ข้อความล่าสุด/เวลา = `channels|dm_threads.last_preview/last_author` (DO เขียนพร้อม last_message_at หน่วงรวบ 15 วิ · ลบข้อความ/ลบบัญชี = ล้างตัวอย่าง)
- เมนูล่าง: แชท · เพื่อน · เซิร์ฟเวอร์ (/servers + Discover) · เกม · ตั้งค่า (+ ลิงก์แอดมิน) · /dm → /home
- เพื่อน (`services/friends.ts`, migration 0009): ค้น @username · ลิงก์ส่วนตัว `/f/<token>` + QR (qrcode-generator ในเครื่อง · สแกนด้วย BarcodeDetector หรือแอปกล้อง) · คำขอ ส่ง/รับ/ปฏิเสธ/ยกเลิก · รับแล้วเปิดแชททันที · เพื่อน = DM + โทรได้ (canDm)
- ผู้เยาว์: ไม่ปรากฏในการค้น · คู่ที่มีผู้เยาว์ = เฉพาะลิงก์/QR ของอีกฝ่าย หรือเซิร์ฟเวอร์เดียวกัน · รอยินยอม = เพิ่มไม่ได้ · relay ตามเดิม
- กันสแปม: 20/วัน (ใหม่ 5) · ถูกปฏิเสธส่งซ้ำได้หลัง 30 วัน · /settings ใครส่งคำขอได้ (ทุกคน/เซิร์ฟเวอร์เดียวกัน/ไม่มีใคร) · บล็อก = เลิกเพื่อน + ยกเลิกคำขอ
- แชท: bubble ซ้าย/ขวา · เวลา + ✓ ส่งแล้ว / ✓✓ อ่านแล้ว (DM 1:1 · broadcast `read`) · เมนู ⋯ ดูโปรไฟล์/เลิกเพื่อน/บล็อก/รายงาน
- **จออยู่ข้อความล่าสุด (#chat-bottom-stick · issue #218)**: `src/lib/chat-stick.ts` ดูทิศที่เลื่อน ไม่ใช่ระยะห่างอย่างเดียว · รูปขยายก่อน event scroll มาถึง = ยังตามต่อ · ผู้ใช้เลื่อนขึ้นแม้ 48px = ไม่ดึงลง · เลื่อนกลับใกล้ท้าย < 80px = ตามต่อ · จะเลื่อนลงล่างจากโค้ดให้เรียก `toEnd()`

## 5 ภาษา (#esport-i18n · Kelvin 1 ธ.ค. 2569)
- locale: th · en · zh-Hans · ko · lo — ไฟล์ละภาษา `src/i18n/locales/*.ts` (t + u) · โหลดด้วย dynamic import เฉพาะภาษาที่ใช้ (`src/i18n/load.ts`) · Worker gzip ~1.16 MiB
- เลือกภาษา: ตัวเลือกใน header ทุกหน้า (รวม login/onboarding) + /settings → cookie `lang` + `profiles.locale` (migration 0008) · ล็อกอินอุปกรณ์ใหม่ได้ภาษาเดิม · ครั้งแรก: Accept-Language → โซน (onboarding)
- ฟอนต์ระบบ + fallback Noto Sans Lao/SC/KR (ไม่โหลดภายนอก) · ไทย/ลาว line-height 1.7 · manifest PWA ตามภาษา (`/manifest.webmanifest` route)
- คำหยาบ zh/ko/lo (ตรงส่วนของข้อความ) · กฎหมาย/ยินยอม = th/en เท่านั้น ภาษาอื่นแสดงอังกฤษ + แจ้ง
- ตรวจคำแปล: `docs/i18n-review.md` · E2E 384px 5 ภาษา (login → onboarding → home → เซิร์ฟเวอร์ → แชท → settings → สลับภาษา → privacy) ไม่ล้น

## Production arena.aaiixz.com (#esport-prod · Kelvin อนุมัติ 1 ธ.ค. 2569 21:04)
- Worker `aaiixz-arena` + D1 `aaiixz-arena` (สร้างเองตอน deploy ครั้งแรก) · custom domain arena.aaiixz.com (Cloudflare สร้าง record เฉพาะ arena) · Workers Free
- deploy: Actions → **Deploy production (arena.aaiixz.com)** → Branch = main → confirm = `arena.aaiixz.com` → cron = on (off ถ้า deploy ล้มเพราะ cron ครบ 5 ตัว) · รันจาก branch อื่นจะถูกข้าม
- ค่าใน wrangler.jsonc: SITE_URL, BETA_MODE=0 (#esport-open Kelvin 1 ธ.ค. 22:20: ทุกคนสมัครได้ทุกโซน · ตัวแปรที่อยู่ใน wrangler.jsonc ถูก deploy ทับค่าใน dashboard เสมอ → เปลี่ยนต้องแก้ที่ไฟล์), MEDIA_CAPABILITY_URLS=1, keep_vars (ตัวแปรใน dashboard ไม่ถูก deploy ทับ) · preview-login ปิดเสมอ (SITE_URL aaiixz.com)
- Worker secrets/vars ที่ Kelvin ใส่เอง (Worker aaiixz-arena → Settings → Variables and Secrets):
  - จำเป็น: `SUPER_ADMIN_EMAILS` (อีเมล Google ของ Kelvin) · `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` (redirect `https://arena.aaiixz.com/api/auth/callback/google`)
  - ตามต้องการ: `RESEND_API_KEY` (ล็อกอินอีเมล/อีเมลผู้ปกครอง — ต้องยืนยันโดเมนที่ Resend = เพิ่ม DNS record → Kelvin ตัดสิน) · `TURN_KEY_ID` + `TURN_KEY_API_TOKEN` (โทร 1:1 ผู้เยาว์ต้องมี) · `REALTIME_APP_ID/SECRET` (ห้องเสียงกลุ่ม) · `CF_ANALYTICS_TOKEN` + `CF_ACCOUNT_ID` · `TWITCH_CLIENT_ID/SECRET` · `LUMIVARA_LINK_SECRET`
  - ห้ามตั้ง: `PREVIEW_LOGIN_SECRET`, `DEV_*`
- โค้ดเชิญชุดแรก: ล็อกอินด้วยอีเมลใน SUPER_ADMIN_EMAILS (super admin ข้ามโค้ดเบต้าได้) → onboarding โซนไทย → /admin → "โค้ดเชิญเบต้า" ใส่จำนวนครั้ง/วันหมดอายุ → สร้าง → ส่งโค้ดให้ผู้ทดสอบ

## สายที่มีผู้เยาว์ผ่าน relay (#esport-teen-relay · Kelvin เลือก ค 1 ธ.ค. 2569)
- ผู้เยาว์ = อายุ < 18 ทุกโซน + โซนไทย < 20 (ไม่รู้วันเกิด = ผู้เยาว์) · สาย 1:1 ที่มีผู้เยาว์ฝั่งใดฝั่งหนึ่ง → `/api/calls/ice` คืน TURN อย่างเดียว + forceRelay ทั้งสองฝั่ง
- DO บังคับเอง: ทิ้ง candidate host/srflx/prflx · SDP ตัด a=candidate ที่ไม่ใช่ relay + c=/a=rtcp เป็น 0.0.0.0 · ไม่มี TURN = invite/ICE ถูกปฏิเสธ `relay_unavailable`
- ถึงเพดานข้อมูลวัน: สายผู้เยาว์เหลือเสียง (invite video=false + m=video port 0) ไม่ตกกลับ P2P · relay นับเข้ามิเตอร์ turn เดิม
- E2E coturn: วัยรุ่น↔ผู้ใหญ่ = relay/relay ทั้งคู่ (remote candidate มีแต่ relay) · ผู้ใหญ่↔ผู้ใหญ่ = host ตรง · ไม่มี TURN = ข้อความแจ้ง โทรไม่ได้
- ร่าง /privacy `draft-2026-12-01-r2` (หัวข้อการโทร + ตัด UA)

## Preview (#esport-preview · 1 ธ.ค. 2569)
- URL: https://esport-hub-preview.wanchalerml7.workers.dev (Worker `esport-hub-preview`, D1 `esport-hub`, cron `17 * * * *` ลงได้ ไม่เกินโควตา cron) · R2 ปิด (รูปเก็บใน DO)
- deploy: push branch `claude/**` (ที่แก้โค้ด) หรือ Actions → Deploy preview → Run workflow · ผล smoke test อยู่ในสรุป workflow (sandbox ของ DEV เข้า workers.dev ไม่ได้)
- บัญชีทดสอบ: `/preview-login` (อีเมลอะไรก็ได้ + `PREVIEW_LOGIN_SECRET`) — เปิดเมื่อตั้ง Worker secret บน **esport-hub-preview เท่านั้น** (≥ 24 ตัว) · host aaiixz.com / SITE_URL aaiixz.com = ปิดเสมอ · บันทึก admin_audit
- preview ไม่ได้ตั้ง BETA_MODE (สมัครไม่ต้องใช้โค้ด) · แอดมิน = ตั้ง `SUPER_ADMIN_EMAILS` บน preview เป็นอีเมลทดสอบ แล้วเข้า /preview-login ด้วยอีเมลนั้น

## ขีดจำกัด Free ที่ต้องระวัง
- Workers: 100k คำขอ/วัน **ต่อบัญชี** (รวม Worker ทุกตัวและ Pages Functions ของ rrevx ถ้าอยู่บัญชีเดียวกัน) · **CPU 10 ms/คำขอ** — หน้า SSR ของ Next อาจเกินบางครั้ง (ยังไม่ได้วัดบน Workers จริง) ถ้าเกินบ่อยจะเห็น error 1102
- D1: อ่าน 5M แถว/วัน เขียน 100k แถว/วัน 5 GB · DO: 100k คำขอ/วัน เฉพาะแบบ SQLite · R2: 10 GB · GitHub Actions (private): 2,000 นาที/เดือน

## ส่งต่อข้อความ + แชร์คอนแทค (issue #206 · 28 ธ.ค. 2569)
แชท Chat DEV v2 ทำ PR A/B จบที่นี่ · #207 #208 #209 ย้ายไป Chat DEV v3 (#chat-dev-split · แผน v56)

| PR | งาน | สถานะ |
| --- | --- | --- |
| #210 `claude/msg-forward` (base main) | กดค้าง → แผ่นล่าง → ส่งต่อ ≤ 5 ห้อง (รูป/เสียง/ไฟล์คัดลอกฝั่ง server · nonce · 18+ · ป้าย "ส่งต่อ" ไม่มีชื่อคนเดิม) + fix1 (ไฟล์หมดอายุ · แตะแรกไม่ถูกกลืน · คำตอบ RPC หายไม่ undo · ไอคอนรายงาน) | ✅ CI เขียว · รอ GO · ห้าม push เพิ่ม |
| #211 `claude/contact-card` (base #210) | แชร์คอนแทค = การ์ดโปรไฟล์ AaiixZ + แก้หัวห้อง "เห็นล่าสุด" hydration (#418) | draft · รอแผนยืนยัน 2 ข้อด้านล่าง |

- **ที่เก็บ**: DO `messages.contact` (user id) · `content` = ข้อความสำรอง "👤 คอนแทค" ตามภาษาผู้ส่ง (หน้าเก่า/รายการแชท/push) · การ์ดดึงสดด้วย ห้อง + id ข้อความ (`GET /api/rooms/:room/messages/:id/contact`) → ไล่ดูโปรไฟล์ด้วย user id มั่วไม่ได้
- **กติกาจุดเดียว** `CONTACT_POLICY` (`src/server/services/contacts.ts`): ตัวเองแชร์ได้เสมอ · คนอื่นต้องเป็นเพื่อนเจ้าของการ์ด · ใส่วันเกิดแล้ว < 18 = คนอื่นแชร์/ส่งต่อไม่ได้ · ไม่มีวันเกิด = แชร์ได้ (ข้อยกเว้นเฉพาะคอนแทค · Kelvin ac5 28 ธ.ค.) · ปิดได้ที่ ตั้งค่า › ความเป็นส่วนตัว (`profiles.contact_share` · migration 0056) · ส่งต่อ = ตรวจซ้ำในนามผู้ส่งต่อ · เพิ่มเพื่อนจากการ์ด = `sendFriendRequest` เดิมทุกกติกา
- การ์ดเก่าหลังเจ้าของใส่วันเกิด < 18 / ปิดตั้งค่า / บล็อก / ถูกระงับ = "ไม่พบผู้ใช้นี้" (ไม่บอกเหตุผล) · ไม่มีวันเกิด/อายุ/อีเมลในคำตอบ
- **รอแผน/Kelvin**: (1) ต้องเป็นเพื่อนก่อนแชร์/ส่งต่อ (`requireFriendship`) ยืนยันหรือผ่อนให้คนในห้องกลุ่ม · (2) ประโยคนโยบายส่งต่อ + คอนแทค (ร่าง th/en อยู่ใน PR #211) — ยังไม่แก้ไฟล์กฎหมาย
- test: `test/forward.test.ts` 11 · `test/contact-card.test.ts` 8 · e2e `msg-forward` 3 · `contact-card` 3 (มีข้อนาฬิกาเครื่องเร็ว 10 นาที กัน #418)

## ตอบกลับ + อีโมจิ (issue #207 PR 1 · Chat DEV v3 · 28 ธ.ค. 2569)
สาขา `claude/msg-reply-react` ซ้อนบน #211 · ไม่มี migration D1 (ตารางอยู่ใน DO `ChatRoom`: `reactions`, `react_push`)
- **ตัวอย่างต้นฉบับ** สร้างฝั่ง server จากต้นฉบับจริงทุกครั้ง (`replyPreview` ใน `src/lib/reply-preview.ts`) ไม่เก็บสำเนา → แก้/ลบ/ลบบัญชี = ตัวอย่างเปลี่ยนทันที (event `reply_src`) · แตะ = `history` + `to` (≤ 200/รอบ ≤ 10 รอบ)
- **อีโมจิ** 1 คน 1 ตัว · ส่งข้อความในห้องไม่ได้ = กดไม่ได้ (เอาของตัวเองออกได้เสมอ) · คนที่บล็อกกันไม่เห็นของกัน (`blockedMap`) · การ์ดสายกดไม่ได้ · ไม่ขยับรายการแชท/ยังไม่อ่าน/เลขบนไอคอน
- **push** เฉพาะเจ้าของข้อความ: รวม 5 วิ เว้น 60 วิต่อข้อความ · ไม่ส่งเมื่อปิดเสียง/เปิดห้องอยู่/บล็อก · ผู้เยาว์ในห้องเซิร์ฟเวอร์ = เฉพาะจากเพื่อน (`reactionNotifiers`)
- PDPA: ส่งออก `reactions` + `reply_to` · ลบบัญชี = ลบอีโมจิ
- รูป/ไฟล์แบบตอบกลับแล้วอัปโหลดล้มหรือยกเลิก = แถบตอบกลับเดิมกลับมา (`holdReply`) · เริ่มตอบข้อความอื่นระหว่างรอ = ไม่ทับ
- test: `test/reply-react.test.ts` · `test/call-push.test.ts` (#msg-react) · e2e `msg-reply-react`

## ค้นหาในห้อง (#chat-search · issue #207 PR 2 · Chat DEV v3 · 28 ธ.ค. 2569)
สาขา `claude/chat-search` ซ้อนบน `claude/msg-reply-react` · ไม่มี migration
- `POST /api/rooms/:room/search {q, before}` → `ChatRoom.search` (ใน DO ของห้องเดียว · ตรวจสิทธิ์ทุกครั้ง) · คำค้นไม่อยู่ใน URL/log/D1 · ไม่เจอข้อความที่ลบ การ์ดสาย คอนแทค · ค้นชื่อไฟล์ด้วย (ผู้เยาว์ไม่เห็นชื่อไฟล์จากคนแปลกหน้า = กติกาดาวน์โหลด)
- ค้นแบบ "มีข้อความนี้อยู่ข้างใน" ด้วย `instr` (ไม่ใช่ LIKE → `%` `_` เป็นตัวอักษรธรรมดา) · กติกาคำค้น/ไฮไลต์ `src/lib/chat-search.ts` · ขั้นต่ำ 2 ตัวอักษร
- **โควตา**: DO ฟรีอ่านได้ 5 ล้านแถว/วันทั้งระบบ → สแกนครั้งละ ≤ 10,000 ข้อความ (ที่เหลือกด "ค้นข้อความเก่ากว่านี้") · ≤ 30 ครั้ง/นาที/คน · ≤ 500,000 แถว/วัน/ห้อง
- **เพดานรวม (#chat-search-cap)** `src/realtime/search-quota.ts`: รวมทั้งระบบ ≤ 1,500,000 แถว/วัน (UTC) · ต่อคนรวมทุกห้อง ≤ 200,000 · นับที่ DO กลางตัวเดียว (UserHub ชื่อ `quota:search`) → จองก่อนสแกน คืนส่วนที่ไม่ใช้ · ไม่ใช้ D1 (จอง+คืน = เขียน 2 ครั้งต่อการค้น) · ไม่เพิ่มคลาส DO (migration ของ DO ทำให้ rollback ย้อนข้ามไม่ได้) · เก็บแค่ วัน/คน/จำนวนแถว ลบเองเมื่อข้ามวัน · ถามโควตาไม่ได้ = งดค้น 503 (แชทปกติ)
- ไปที่ข้อความไกล = ws `window {around|after}` เปิดเฉพาะช่วงรอบข้อความ (ข้อความใหม่ไม่ต่อท้าย · ปุ่มโหลดถัดไป/ไปล่าสุด) — แตะตัวอย่างตอบกลับใช้ทางเดียวกัน แทนการโหลดย้อน ≤ 10 รอบเดิม
- หัวห้องเซิร์ฟเวอร์ < 420px: ติดตาม + ค้นหา ย้ายไปเมนู ⋯
- test: `test/chat-search.test.ts` (มีห้อง 50,000 ข้อความ) · e2e `chat-search`

## ส่งหลายรูป (#photo-multi · issue #207 PR 3 · Chat DEV v3 · 28 ธ.ค. 2569)
สาขา `claude/photo-multi` ซ้อนบน `claude/chat-search` · ไม่มี migration D1 (ตาราง `uploads` อยู่ใน DO `ChatRoom`)
- เลือก/ถ่าย/วาง/ลากวาง ≤ 10 รูป → `PhotoSheet.tsx` (เอาออก · เรียง · คำบรรยาย) → อัปโหลดทีละ 2 → ข้อความเดียวผ่าน `POST /api/rooms/:room/messages` (nonce กันซ้ำ) · รูปเดียวก็ผ่านหน้านี้
- ล้มบางรูป = ยังไม่ส่ง ลองใหม่เฉพาะรูปนั้น · ในฟอง = `PhotoGrid` ≤ 4 ช่อง + "+N" (แตะ = กางครบในฟอง · เมื่อ #196 เข้า ปัดดูต่อกันได้)
- **EXIF/พิกัด** ตัดที่ server ทุกการอัปโหลด (`src/lib/strip-image.ts` JPEG/PNG/WebP/GIF) + ในเครื่องก่อนส่ง + ตอนส่งต่อรูปเก่า · อ่านโครงสร้างรูปไม่ได้ = 415
- **ไฟล์กำพร้า**: อัปโหลดแล้วไม่ส่ง → `POST /api/upload/discard` ทันที · ปิดหน้าไปเลย = alarm ของ DO ลบใน 24 ชม. · ลบบัญชีคืนตัวนับ `file_storage` ด้วย (เดิมไม่คืน)
- test: `test/photo-multi.test.ts` · e2e `photo-multi` · เทสต์รูปเดิม 5 ไฟล์เพิ่มการกดส่งในหน้าดูก่อนส่ง

## #room-media (issue #208 PR 2 · 28 ธ.ค. 2569)
- เมนูห้อง (⋯ · ห้องเซิร์ฟเวอร์จอกว้าง = ปุ่มบนหัว) → "รูป ไฟล์ ลิงก์" 3 แท็บ แยกเดือน หน้าละ 30 ข้อความ · แตะ = ไปที่ข้อความ · `RoomMedia.tsx`
- `GET /api/rooms/:room/shared?kind=photo|file|link&before=<seq>` → `services/room-media.ts` → `ChatRoom.mediaList` (ตรวจสิทธิ์ห้องทุกครั้ง · 60 ครั้ง/นาที/คน · อ่านจากข้อความปัจจุบัน ไม่มีสำเนา → ลบ/แก้ = ตรงกันเอง)
- ดัชนีเฉพาะส่วน `messages_media_<kind>` สร้างเมื่อห้องนั้นเปิดหน้ารวมครั้งแรก · `MEDIA_WHERE` ต้องตรงกับดัชนีทุกตัวอักษร · แก้เงื่อนไข = ต้องเปลี่ยนชื่อดัชนี
- ผู้เยาว์/ไม่รู้อายุ + คนแปลกหน้า: ลิงก์และชื่อไฟล์ไม่ออกจาก server · รูปเบลอ · กติกากลาง `services/viewer-rules.ts` (หน้าดาวใช้ตัวเดียวกัน)

## ปักหมุดในห้อง + ติดดาว (#msg-pin-star · issue #208 PR 1 · Chat DEV v3 · 28 ธ.ค. 2569)
สาขา `claude/msg-pin-star` ซ้อนบน #217 + #219 · ไม่มี migration D1 (ตาราง `pins` ใน DO `ChatRoom` · `stars` ใน DO `UserHub` ของเจ้าของ)
- **หมุด** (ทุกคนเห็น) ≤ 3/ห้อง ครบแล้วบอก ไม่เด้งตัวเก่า · สิทธิ์ `RoomAccess.canPin`: 1:1 ทั้งคู่ (บล็อกกัน = ไม่ได้) · กลุ่ม = ผู้สร้าง (จนกว่า PR 4 แอดมินกลุ่ม — ผู้สร้างออกแล้ว = ยังไม่มีใครปักได้) · ห้องเซิร์ฟเวอร์ = ผู้ดูแล · ws `pin` → `pins` · ไม่เก็บว่าใครปัก · การ์ดสายปักไม่ได้
- **ดาว** (เห็นคนเดียว) `PUT /api/rooms/:room/messages/:id/star` · หน้า `/starred` (ปุ่มดาวบนหน้าแชท) หน้าละ 20 · ≤ 1,000/คน · เก็บแค่ห้อง + id + เวลา เนื้อหาดึงสดหลังตรวจสิทธิ์ห้อง (`readableRooms`) → ออกจากห้อง/ลบ/ห้องกลายเป็น 18+ = หาย และลบดาวทิ้ง · ห้องล่มชั่วคราว = บอก ไม่ลบดาว
- ผู้เยาว์: ลิงก์/รูป/ชื่อไฟล์จากคนแปลกหน้าซ่อนเหมือนในห้อง (ชื่อไฟล์ไม่ออกจาก server)
- PDPA: ส่งออก `starred_messages` · ลบบัญชี = ลบดาว + หมุดของข้อความที่หายไป
- พ่วง 🟡 จาก #217: ตรวจ `uploads.gone` ซ้ำก่อน INSERT · หน้าดูก่อนส่งไม่รับรูปเพิ่มระหว่างกำลังส่ง
- test: `test/pin-star.test.ts` · e2e `msg-pin-star`

## ตัดสินใจแทน (ให้ Kelvin ตรวจย้อนหลัง)
- branch `claude/nifty-maxwell-qs9pwk-cf` + PR ซ้อนบน PR #1 (base = branch ของ PR #1)
- API ทั้งหมดอยู่ใน Worker (`src/server/router.ts`) ไม่ใช่ Next route — test ได้ตรงบน workerd · หน้าเว็บ SSR เรียก services ผ่าน `pageCtx()`
- state ของ OAuth/PKCE เก็บใน D1 (ไม่ต้องมี secret ลงชื่อ cookie) · session token เก็บแค่ SHA-256
- ผูกบัญชีด้วยอีเมลเฉพาะที่ provider ยืนยันแล้ว · ลิงก์อีเมลใช้ได้ 15 นาที ครั้งเดียว · ขอได้ ≤ 5 ครั้ง/ชม./อีเมล
- DM 1:1 ที่มีอยู่แล้ว สมาชิกเปิดได้เสมอ (ถ้าบล็อกกัน อ่านได้แต่ส่งไม่ได้)
- ผู้ปกครองกด "ไม่ยินยอม" → ลบบัญชีทันที (ไม่รอครบ 14 วัน)
- ส่งข้อความ ≤ 15 ข้อความ/10 วินาที/คน · รูป ≤ 5 MB (jpg/png/webp/gif) · รูปแนบเปิดได้เฉพาะสมาชิกห้อง
- โค้ด Supabase/Netlify ลบออกจาก branch นี้ (PR #1 ยังอยู่) · โปรเจกต์ Netlify ไม่ได้แตะ

## รอ Kelvin
0. (ไม่บังคับ) ตัวนับคำขอทั้งบัญชี: สร้าง token สิทธิ์ **Account Analytics: Read** → ใส่เป็น Worker secret `CF_ANALYTICS_TOKEN` + var `CF_ACCOUNT_ID` (ไม่ใส่ = เห็นเฉพาะยอดของ Arena เอง)
1. **GitHub secrets** (repo esport-hub → Settings → Secrets and variables → Actions): `CLOUDFLARE_API_TOKEN` (สิทธิ์: Workers Scripts Edit, D1 Edit, Workers R2 Storage Edit, Account Settings Read) · `CLOUDFLARE_ACCOUNT_ID`
2. **R2 (เงิน)**: เปิด R2 ใน dashboard อาจต้องผูกวิธีชำระเงินแม้ใช้ฟรี → Kelvin ตัดสิน · ถ้าเปิด สร้าง bucket `esport-hub-media` แล้ว CI ผูกให้เอง
3. **OAuth**: หลังได้ URL preview → Google redirect URI = `<URL>/api/auth/callback/google` · ใส่ secret ใน Worker: `GOOGLE_CLIENT_ID/SECRET`
4. **อีเมล**: สมัคร Resend ฟรี + ยืนยันโดเมน → secret `RESEND_API_KEY` + แก้ `EMAIL_FROM`
5. ทนายตรวจข้อความยินยอมร่าง (th/en) ก่อนเปิดเบต้า
6. ตั้ง default branch ของ repo เป็น `main` (เครื่อง DEV ตั้งไม่ได้)

## ขั้นต่อไป
- เฟส 1 ครบตามตารางด้านบน · รอกล่องเฟส 2
- เพิ่ม app_admins คนแรก (`wrangler d1 execute esport-hub --remote --command "INSERT INTO app_admins ..."`)
- **ความเร็ว (#esport-speed · Kelvin 2 ธ.ค. 20:56 "กดหน่วงทุกหน้า")**: สาเหตุหลัก = D1 production (`aaiixz-arena`) สร้างจาก GitHub runner ในสหรัฐฯ ไม่ระบุ location → primary อยู่อเมริกา · หน้าหนึ่งถาม D1 7–20 ครั้ง (DM 20) จาก colo ใกล้ผู้ใช้ไทย/ลาว = ข้ามมหาสมุทรทุกครั้ง + link ปิด prefetch แตะแล้วไม่มีอะไรขึ้นจนกว่า SSR เสร็จ · แก้: Smart Placement (`placement.mode=smart` ฟรี) · Server-Timing ทุกคำขอ (`src/server/timing.ts`: total/d1 ครั้ง+ms/cold) · อ่าน D1 ซ้ำในคำขอเดียว = ใช้ผลเดิม (ล้างเมื่อเขียน · ไม่ข้ามคำขอ/ผู้ใช้) · หน้าห้องยิง query พร้อมกัน · 5 แท็บหลัก prefetch โครงหน้า (`TabLink` + `loading.tsx` ทุกแท็บ + จุดกำลังโหลด `useLinkStatus`) · ห้องเสียง lazy load · วัด: `e2e/perf.e2e.ts` (local) + `.github/workflows/perf-probe.yml` (production/preview จริง) · ทางเลือกถัดไป (Kelvin เลือก): เปิด D1 read replication (ฟรี · ต้องแก้โค้ดใช้ Sessions API) หรือย้าย D1 ไป APAC (สร้างใหม่ + ย้ายข้อมูล)
- **ผู้ช่วย AI เก่งขึ้น (#kool-smarter · Kelvin 10 ธ.ค. 22:02 จากภาพจอ "Bà bà đi" / "ภาษาท้าย")**: `src/server/ai/brain.ts` prompt ใหม่ = ความรู้รอบด้าน ตอบยาวได้ ≤ ~8 ประโยคเมื่อเป็นคำถามความรู้ · small talk อบอุ่นไม่บรรยายว่าเป็น AI · เดาคำที่ถอดเสียง/พิมพ์ผิด · ไทยใช้ ผม/ครับ ตลอด · ไม่รู้/ไม่มั่นใจ = ค้นเว็บ (ไม่ใช่แค่ข่าว/อากาศ) ≤ 2 ครั้ง/คำถาม ไม่เกินโควตาที่เหลือ (`searchLeft`) · `MAX_OUTPUT_TOKENS` 700 · effort medium · เพดานเดิมไม่เปลี่ยน ($30 รวม · ค้น $10 · 5 ครั้ง/คน/วัน) · คุยเสียง: ส่ง `lang` ของแอป → `@cf/openai/whisper-large-v3-turbo` + `language` + vad (ล้ม = ตกไป whisper เดิม) · นับโควตา 47 neurons/นาที · ⚠️ ยังไม่ได้ทดสอบ turbo กับ Workers AI จริง (dev ใช้ AI_MOCK)

## #party-post โพสต์ชวนเข้าตี้ (issue #226 · Kelvin ac5 29 ธ.ค. 2569) — ปิดแล้วโดย #chat-simple
- ใช้สวิตช์ `TIMELINE_ENABLED` เดียวกับไทม์ไลน์ (สถานะและวิธีปิด: #timeline-open) · `migrations/0058_post_parties.sql` เพิ่มอย่างเดียว 1 ตาราง
- คนในตี้ = สมาชิกกลุ่มแชทจริง (`dm_members`) ที่เดียว ไม่มีตารางรายชื่อ · รหัสกลุ่มจองไว้ตอนโพสต์ (`thread_id`) กลุ่มเกิดเมื่อคนแรกเข้า → ไม่มีกลุ่มซ้ำ
- เข้าร่วม = `joinParty()` ใน `services/party.ts`: `visiblePosts()` แล้วเขียนใน batch เดียวด้วยเงื่อนไข `JOINABLE` (ที่นั่ง · ปิดรับ · หมดเวลา · บล็อก · ผู้เยาว์/ไม่รู้อายุต้องเป็นเพื่อนกับทุกคน) · ห้ามแยกการตรวจออกมาทำใน JS (กดพร้อมกันจะหลุด)
- บล็อก/กติกาผู้เยาว์ = ตอบ `party_unavailable` เหมือนกัน ห้ามแยกเหตุผล
- `meet` (ไปด้วยกัน) = ผู้ใหญ่ที่ยืนยันอายุแล้วเท่านั้น: โพสต์ (`age_required`/`party_adults_only`) · เห็น (`visiblePosts`) · เพิ่มผ่านเมนูกลุ่ม (`assertMeetAdults` ใน dm.ts)
- ออก/ถูกเอาออกจากกลุ่ม = กดเข้าจากการ์ดซ้ำไม่ได้ (`room_history`) เพื่อนเพิ่มกลับได้ · คนชวนออก = ปิดรับ · หมดเวลา 24 ชม. หลังเวลาเริ่ม คิดตอนอ่าน

## #timeline-open เปิดโพสต์ข้อความ + ชวนเข้าตี้ (issue #239 · Kelvin เลือกทาง ก 29 ธ.ค. 2569 21:13)
- `TIMELINE_ENABLED="1"` ทั้ง preview และ production · e2e ใช้ค่าจริงจาก `wrangler.jsonc` ไม่มี `--var`
- **ปิดฉุกเฉิน**: แก้ `TIMELINE_ENABLED` ของ production (บล็อก `env.production.vars`) เป็น `"0"` → PR → merge = deploy 1 รอบ · ปิดแล้วทางเข้า 2 จุดหาย หน้าและ API ตอบ 404 · **โพสต์เดิมไม่หาย** (อยู่ใน D1) เปิดกลับ = เห็นเหมือนเดิม · ระหว่างปิด: โพสต์ที่ลบไว้ยังถูกลบจริงตาม cron · แอดมินยังซ่อนโพสต์จากคิวรีวิวได้ · กลุ่มแชทของตี้ที่เกิดแล้วใช้ต่อได้ · ผู้ใช้ลบโพสต์เองไม่ได้จนกว่าจะเปิดกลับ (ลบบัญชี = โพสต์หาย) · ปิดแล้วเทสต์ "สวิตช์ใน wrangler" และ e2e ของไทม์ไลน์จะแดง ให้แก้ค่าที่คาดใน PR เดียวกัน (deploy production รันแค่ `pnpm test`)
- (เปลี่ยนแล้วโดย #chat-simple: ทางเข้า = ปุ่มในเมนูหลัก) ทางเข้า (`TimelineEntry`): การ์ดบนสุดของหน้าเพื่อน + แถบเตี้ยในรายการแชท (≤ 60px · ปักหมุดครบ 5 ยังอยู่ในจอ 360×800 · ซ่อนตอนค้นหา)
- นโยบายความเป็นส่วนตัว r9 เพิ่มข้อ "ไทม์ไลน์" 1 ข้อ ตรงตัวอักษรตามใบสั่ง (เทสต์ล็อกไว้) · ทนายยังไม่ตรวจ

## #timeline T1 โพสต์ข้อความ (issue #213 · Kelvin 28 ธ.ค. 2569 แบบ ก "เพื่อนเท่านั้นที่เห็น")
- **สวิตช์**: `TIMELINE_ENABLED` ใน `wrangler.jsonc` 2 ที่ (preview และ production) · ไม่ใช่ "1" = 404 ทุกทาง ไม่มีลิงก์
- `migrations/0057_posts.sql`: `posts` + `post_people` · 0056 = #211 → **ต้องเข้า main หลัง #211**
- ใครเห็น = `visiblePosts()`/`canSeePost()` ใน `authz.ts` ที่เดียว ตรวจสดทุกครั้ง (เพื่อนตอนนี้ + ไม่บล็อก + ผู้เขียนใช้งานได้ + กลุ่มผู้ชม) · T2/T3 (คอมเมนต์ รูป) ต้องเรียกตัวนี้ ห้ามเขียนกติกาซ้ำ
- คนอื่นไม่ได้รับค่า `audience` (ป้าย "เพื่อนเห็น" เหมือนกันหมด) เพื่อไม่ให้รู้ว่ามีการซ่อนจากบางคน
- ฟีดค้นทีละช่วง 2 → 9 → 30 วัน พอครบ 20 โพสต์ก็หยุด · แถว D1 ต่อการเปิด (วัดด้วย `rows_read` ใน `test/posts.test.ts`): เพื่อน 20 คน ≈ 420 · 200 คน ≈ 760 · 500 คน ≈ 1,580 · 200 คนที่ไม่มีใครโพสต์ ≈ 1,210
- ลบ = หายทันที แถวจริงลบด้วย cron ครบ 7 วัน · รายงาน = รายงานผู้ใช้ + สำเนา `snapshot.post` · แอดมินซ่อนจากคิวรีวิวได้ · 20 โพสต์/วัน (นับที่ลบแล้ว)

## ปัดดูรูปในห้อง (#photo-swipe · issue #192 PR C · Kelvin ขอซ้ำ 29 ธ.ค. 2569)
- หน้าดูรูป: ปัดซ้าย/ขวา · ปุ่ม/ลูกศร = รูปก่อน/ถัดไปของห้องตามเวลา · รูปขยับตามนิ้ว ปลายแถว = เด้งกลับ (`PhotoViewer` + `useZoomPan`)
- รายการรูปสร้างใน `ChatRoomClient` (`gallery`) จากข้อความที่โหลดแล้วเท่านั้น key = `ข้อความ:ไฟล์` · ไม่รวม ลบแล้ว/คนที่บล็อก/ยังเบลอสำหรับผู้เยาว์ · ข้อความที่กำลังดูถูกลบ = ไปรูปข้างเคียง
- แก้พ่วง: `useEscape` ผูก listener ครั้งเดียว (เดิมกด Esc แล้วแผ่นไม่ปิดเป็นบางครั้ง) · แผ่นหมุดไม่เด้งเองเมื่อมีคนปักใหม่

## #kool-fix-calls ขั้น 1 (issue #250)
- KOOL ตอบ "สายเข้าไม่ดัง / ตั้งแบตตรงไหน" จาก `src/server/ai/call-help.ts` + `call-help/*.json` (สำเนาตรงจาก arena-superapp · อัปเดตด้วย `node scripts/sync-call-help.mjs <โฟลเดอร์ arena-superapp>` ห้ามแก้มือ)
- ใส่ใน prompt เฉพาะคำถามที่เกี่ยว + เฉพาะยี่ห้อที่ผู้ใช้พิมพ์บอกในแชท · ไม่รู้ยี่ห้อ = ถามกลับ · ทำแล้ว 1 รอบยังไม่ดัง = ส่งแอดมิน (ไม่เรียก AI)
- **ขั้น 2 (อ่านเครื่องของผู้ใช้เอง + ปุ่ม) ยังไม่เริ่ม รอ Kelvin เลือก** · eval = `eval/calls.ts` (`EVAL_SET=calls`)
