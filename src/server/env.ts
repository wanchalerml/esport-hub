import type { ChatRoom } from "@/realtime/chat-room";
import type { UserHub } from "@/realtime/user-hub";

/** Bindings + vars ของ Worker (ดู wrangler.jsonc) */
export interface Env {
  /** dev: พิมพ์ SQL ทุกคำขอ (วัดความเร็ว) */
  PERF_SQL?: string;
  /** "1" = โหมดอ่านอย่างเดียวช่วงย้าย D1 (ตั้ง/ลบโดย workflow Move D1 to APAC เท่านั้น) */
  D1_READONLY?: string;
  /** dev/E2E: SFU ปลอม (ใช้ได้เฉพาะเมื่อ DEV_EMAIL_ECHO=1) */
  SFU_MOCK?: string;
  DB: D1Database;
  CHAT_ROOM: DurableObjectNamespace<ChatRoom>;
  /** WebSocket ต่อผู้ใช้ (#esport-realtime) */
  USER_HUB: DurableObjectNamespace<UserHub>;
  /** R2 (ไม่บังคับ: ถ้ายังไม่เปิด R2 ฟีเจอร์รูป/สติกเกอร์จะปิด) */
  MEDIA?: R2Bucket;
  /** #91-r2: R2 private เฉพาะรูปแจ้งปัญหา (aaiixz-arena-reports / aaiixz-arena-reports-preview) · ไม่มี = เก็บใน D1 ≤ 50 MB */
  REPORTS?: R2Bucket;
  /** #arena-voice-r2 / #stt-correct: R2 private สำหรับไฟล์เสียงที่ผู้ใช้ยินยอมให้เก็บ (bucket aaiixz-arena-voice · ไม่มี = ไม่เก็บ) */
  VOICE_REC?: R2Bucket;
  /** #stt-correct: "1" = เก็บคู่ เสียง+คำถอด+คำแก้ ของผู้ที่ยินยอม · ปิด (ไม่ตั้ง) บน prod จน Kelvin อนุมัติข้อความยินยอม */
  STT_PAIRS_ENABLED?: string;
  /** เพดานรวมไฟล์เสียงของคู่คำ GB (ค่าเริ่ม 1 · สูงสุด 2) */
  STT_PAIRS_MAX_GB?: string;
  /** #lao-record-verify: สัดส่วนคู่จากหน้าอัดที่สุ่มให้แอดมินตรวจ (ค่าเริ่ม 0.1) */
  STT_LAB_SPOT_RATE?: string;
  ASSETS?: Fetcher;
  // vars
  SITE_URL?: string;
  /** #chat-domain (issue 283): ที่อยู่เว็บอื่นของแชทตัวเดียวกัน (https origin คั่นด้วย comma · production = https://chat.aaiixz.com) · ใช้คู่กับ SITE_URL เท่านั้น */
  WEB_ORIGINS?: string;
  /** #chat-domain: ลายนิ้วมือ SHA-256 ของแอป Android (ค่าสาธารณะ · ชุดเดียวกับ app.aaiixz.com/.well-known/assetlinks.json) · ไม่ตั้ง = 404 */
  ANDROID_CERT_SHA256?: string;
  /** #timeline (issue #213): "1" = เปิดไทม์ไลน์เพื่อน · ค่าเริ่ม/production = ปิดจน Kelvin สั่งเปิด (รอประโยคนโยบาย) */
  TIMELINE_ENABLED?: string;
  MIN_AGE?: string;
  PARENTAL_CONSENT_TH_UNDER20?: string;
  EMAIL_FROM?: string;
  /** "1" = คืนลิงก์อีเมลใน response (ใช้ local/test เท่านั้น ห้ามเปิดบน preview/production) */
  DEV_EMAIL_ECHO?: string;
  // secrets (wrangler secret put / dashboard เท่านั้น)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** ล็อกอินเดียวผ่าน shell (#arena-sso-routes · docs/sso-contract.md): secret ค่าเดียวกับ shell (≥ 32 ไบต์ ใช้ไบต์ UTF-8 ทั้งก้อน) · ไม่ตั้ง = /api/auth/sso/* ตอบ 404 */
  SSO_SHARED_KEY?: string;
  /** key ก่อนหน้า/ถัดไปช่วงหมุน (secret · ไม่บังคับ) */
  SSO_SHARED_KEY_PREV?: string;
  /** origin ของ shell ที่ start ส่งไป (var · https เท่านั้น · ค่าเริ่ม https://app.aaiixz.com) */
  SHELL_ORIGIN?: string;
  /** #invite-to-superapp: โดเมนของลิงก์/QR เพิ่มเพื่อน (https origin · production = https://app.aaiixz.com) · ไม่ตั้ง = SITE_URL/โฮสต์เดิม · ตั้งแล้วลิงก์เก่าโดเมนอื่น → 302 มาที่นี่ */
  FRIEND_LINK_ORIGIN?: string;
  /** iss ที่ยอมรับ คั่นด้วย comma (var · ไม่ตั้ง = SHELL_ORIGIN) · ใส่ origin preview เฉพาะเมื่อตั้งใจ */
  SHELL_ORIGINS?: string;
  /** #arena-nav-chat: ไฟล์แถบล่าง shell (https) ระหว่างรอของจริง เช่น nav.js จาก preview ของ shell · ไม่ตั้ง = SHELL_ORIGIN/_shell/nav.js */
  SHELL_NAV_URL?: string;
  /** "0" = ปิด /api/* ที่ราก (ใช้ใน E2E จับ URL ที่ลืมใส่ /chat) · ค่าเริ่ม = เปิด (OAuth callback/ภายนอกเดิม) */
  ROOT_API?: string;
  RESEND_API_KEY?: string;
  /** ตัวนับคำขอทั้งบัญชี (ไม่บังคับ): token สิทธิ์ Account Analytics Read + account id */
  CF_ANALYTICS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  // ───── โทร (#esport-p2) ─────
  /** Cloudflare Realtime SFU: app id (var) + app secret (secret) */
  REALTIME_APP_ID?: string;
  /** Web Push (#esport-discordlike PR-A): VAPID_PUBLIC_KEY = var (base64url 65 ไบต์) · VAPID_PRIVATE_KEY = secret (base64url d) · VAPID_SUBJECT = mailto:... · ไม่ตั้ง = ปิด push */
  /** #stt-room-accuracy: "1" = ใส่ชื่อคนในห้อง+คำของแอปช่วยถอด / เกลาคำถอด · ไม่ตั้ง = ปิด (เปิดเมื่อผลวัดดีขึ้นจริงเท่านั้น) */
  STT_ROOM_HINTS?: string;
  STT_REFINE?: string;
  /** #chat-translate-better: ตัวแปลหลัก (m2m100 | sealion | gemma4 | glm47) · ไม่ตั้ง = DEFAULT_ENGINE ใน translate/core.ts */
  TRANSLATE_ENGINE?: string;
  /** Workers AI (#esport-translate) — binding "AI" ใน wrangler.jsonc · แพ็กเกจฟรี 10,000 neurons/วัน · AI_MOCK=1 = ตัวจำลอง (E2E) */
  AI?: Ai;
  /** แนบไฟล์ (#esport-files): ขนาดสูงสุด MB/ไฟล์ (ค่าเริ่ม 5 · เพดาน 25) · MB/คน/วัน (50) · อายุไฟล์ วัน (90) */
  FILE_MAX_MB?: string;
  FILE_DAILY_MB?: string;
  FILE_TTL_DAYS?: string;
  /** เพดานพื้นที่ไฟล์รวม (GB · ค่าเริ่ม 4 · สูงสุด 4.5 ใต้ 5 GB ฟรีของ DO) */
  FILE_STORAGE_CAP_GB?: string;
  AI_MOCK?: string;
  /** แอดมิน AI (#esport-ai-admin): สวิตช์ "1" = เปิด (ต้องมี ANTHROPIC_API_KEY = Worker secret ที่ Kelvin วางเอง) · เพดาน USD/เดือน (ตัดที่ 90%) · คำถาม/คน/วัน · เก็บบทสนทนากี่วัน */
  AI_ADMIN_ENABLED?: string;
  ANTHROPIC_API_KEY?: string;
  /** #kool-voice-short E: โมเดลเฉพาะโหมดเสียง (ค่าเริ่ม claude-haiku-5-5 · ตั้ง claude-sonnet-5-5 ได้) · แชทตัวอักษรใช้ Haiku เสมอ */
  VOICE_BRAIN_MODEL?: string;
  /** เพดานค่าใช้จ่ายของโมเดลโหมดเสียงที่ไม่ใช่ Haiku ต่อวัน USD (ค่าเริ่ม 1 · เกิน = ตกกลับ Haiku + บันทึก) */
  VOICE_BRAIN_DAILY_USD?: string;
  AI_ADMIN_MONTHLY_USD?: string;
  AI_ADMIN_USER_DAILY?: string;
  AI_ADMIN_RETENTION_DAYS?: string;
  /** ค้นออนไลน์ของแอดมิน AI (#esport-ai-general): "1" = เปิด · เพดานย่อย USD/เดือน (ค่าเริ่ม 10 · อยู่ใน $30 รวม) · ครั้ง/คน/วัน (5) */
  AI_SEARCH_ENABLED?: string;
  AI_SEARCH_MONTHLY_USD?: string;
  AI_SEARCH_USER_DAILY?: string;
  /** #esport-ai-media: ต่อคน/วัน รูป 10 · PDF 3 · ไฟล์ข้อความ 10 · ภาพกล้อง 30 · วิดีโอคอลกับผู้ช่วย 20 นาที */
  AI_IMAGES_USER_DAILY?: string;
  AI_PDFS_USER_DAILY?: string;
  AI_TEXTS_USER_DAILY?: string;
  AI_FRAMES_USER_DAILY?: string;
  AI_CALL_MINUTES_DAILY?: string;
  /** "0" = ส่งรูปให้ Anthropic แบบ base64 แทน URL ของโซน (ค่าเริ่ม: ใช้ URL เมื่อ MEDIA_CAPABILITY_URLS=1 + SITE_URL) */
  AI_MEDIA_URL_SOURCE?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** #arena-call-push เฟส 2: origin อื่นที่สมัคร push แล้วส่งมาผูกได้ (คั่นด้วย ,) เช่น https://app.aaiixz.com · ไม่ตั้ง = arena เท่านั้น */
  PUSH_EXTRA_ORIGINS?: string;
  REALTIME_APP_SECRET?: string;
  /** Cloudflare Realtime TURN: key id + API token ของ key (secret) */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  /** เพดานข้อมูลขาออกต่อวัน (GB) ค่าเริ่มต้น 100 · "1" = เปิดวิดีโอพรีเมียม (ปิดไว้ ยังไม่ขาย) */
  MEDIA_DAILY_CAP_GB?: string;
  PREMIUM_VIDEO_ENABLED?: string;
  /** #call-record: "1" = เปิดปุ่มบันทึกเสียงสาย 1:1 · ปิดไว้จนข้อความนโยบายได้รับอนุมัติ */
  CALL_RECORD_ENABLED?: string;
  /** #live-location: "1" = เปิดแชร์ตำแหน่งสด · ปิดไว้จนข้อความนโยบายได้รับอนุมัติ */
  LIVE_LOCATION_ENABLED?: string;
  /** #chat-video-p2p: "1" = เปิดส่งวิดีโอจากเครื่องถึงเครื่องใน DM 1:1 (ผู้ใหญ่ทั้งคู่) · ค่าเริ่มต้นปิด */
  CHAT_VIDEO_ENABLED?: string;
  /** ทดสอบ TURN ในเครื่อง (coturn) เท่านั้น */
  DEV_TURN_URL?: string;
  DEV_TURN_USER?: string;
  DEV_TURN_PASS?: string;
  DEV_TURN_FORCE_RELAY?: string;
  // ───── เกม (#esport-p3) ─────
  /** Twitch developer app (ฟรี): ใช้ทั้ง Twitch Top Games และ IGDB */
  TWITCH_CLIENT_ID?: string;
  TWITCH_CLIENT_SECRET?: string;
  /** น้ำหนักคะแนนเกม (JSON) ดู src/server/games/score.ts */
  GAME_SCORE_WEIGHTS?: string;
  /** ลิงก์ "คุยกับกิลด์บน Arena" จากเกม Lumivara (HMAC-SHA256) */
  LUMIVARA_LINK_SECRET?: string;
  // ───── ความปลอดภัย (#esport-safety) ─────
  /** เก็บข้อมูลจราจรกี่วัน (ขั้นต่ำ 90) */
  TRAFFIC_RETENTION_DAYS?: string;
  /** "1" = เบต้าปิด: สมัครต้องมีโค้ดเชิญเบต้า + เฉพาะโซนไทย */
  BETA_MODE?: string;
  /** อีเมล super admin คั่นด้วย , (ล็อกอินอีเมลนี้ = super admin อัตโนมัติ) */
  SUPER_ADMIN_EMAILS?: string;
  /** #error-alert: token GitHub (fine-grained · repo นี้ · Issues: read/write เท่านั้น) = Worker secret ที่ Kelvin วางเอง · ไม่มี = แจ้งแค่ web push แอดมิน */
  GITHUB_ALERT_TOKEN?: string;
  /** #error-alert: repo ที่เปิด issue (ค่าเริ่มต้น wanchalerml/esport-hub) */
  GITHUB_ALERT_REPO?: string;
  /** #error-alert-chat-push: Bearer key ของ POST /api/push/alert (Worker secret · ≥ 32 ตัว · ไม่ตั้ง = ปิด) */
  ALERT_PUSH_KEY?: string;
  /** #call-push-fcm: JSON ของ service account Firebase (ทั้งก้อน · Worker secret ที่ Kelvin ใส่เอง) → ส่ง FCM HTTP v1 ให้แอป Android · ไม่ตั้ง = ข้าม FCM (web push เหมือนเดิม) */
  FCM_SERVICE_ACCOUNT?: string;
  /** #report-auto-close: Bearer key ของ POST /api/internal/reports/deployed (Worker secret + GitHub secret ชื่อเดียวกัน · ≥ 32 ตัว · ไม่ตั้ง = ปิด) */
  REPORT_DEPLOY_KEY?: string;
  /** #admin-user-list-plus ②: แจ้งแอดมินเมื่อ IP เดียวสมัครเกินกี่บัญชี/ชม. (ค่าเริ่มต้น 20 · แจ้งอย่างเดียว) */
  SIGNUP_ALERT_PER_HOUR?: string;
  /** ล็อกอินทดสอบเฉพาะ preview (workers.dev) — Worker secret · production ปิดเสมอ */
  PREVIEW_LOGIN_SECRET?: string;
  /** #reviewer-login: "off" = สวิตช์ฉุกเฉินปิดล็อกอินผู้ตรวจ (Worker var) · ปกติเปิด/ปิดที่ /admin/reviewer (มีรหัส = เปิด) */
  REVIEWER_LOGIN?: string;
  /** #reviewer-contract-v2: "on" = หลังล็อกอินผู้ตรวจ ออก code v1r ให้ shell สร้างเซสชัน shell (เปิดหลัง arena-superapp ทำ /_shell/sso/reviewer แล้ว · ไม่ตั้ง = แชทอย่างเดียว) */
  REVIEWER_SHELL_SSO?: string;
  /** #reviewer-login: ทับอีเมลผู้ตรวจตายตัว (คั่นด้วย comma · Worker var) · ไม่ตั้ง = play-review@ / play-review-2@aaiixz.com */
  REVIEWER_EMAILS?: string;
  /** "production" = ปิดของทดสอบทั้งหมด (preview-login) แม้ใส่ secret ผิดที่ · ตั้งใน wrangler env.production */
  ARENA_ENV?: string;
  /** ชื่อ header ที่ Transform Rule ใส่ source port ของผู้ใช้ (ไม่ตั้ง = ไม่เก็บ port) */
  TRAFFIC_PORT_HEADER?: string;
  /** "1" = รูปแนบใช้ URL สุ่มที่ cache ได้ (ให้ CSAM Scanning Tool สแกน) — ดู docs/gate-b-checklist.md */
  MEDIA_CAPABILITY_URLS?: string;
}
