import type { ChatRoom } from "@/realtime/chat-room";

/** Bindings + vars ของ Worker (ดู wrangler.jsonc) */
export interface Env {
  DB: D1Database;
  CHAT_ROOM: DurableObjectNamespace<ChatRoom>;
  /** R2 (ไม่บังคับ: ถ้ายังไม่เปิด R2 ฟีเจอร์รูป/สติกเกอร์จะปิด) */
  MEDIA?: R2Bucket;
  ASSETS?: Fetcher;
  // vars
  SITE_URL?: string;
  MIN_AGE?: string;
  PARENTAL_CONSENT_TH_UNDER20?: string;
  EMAIL_FROM?: string;
  /** "1" = คืนลิงก์อีเมลใน response (ใช้ local/test เท่านั้น ห้ามเปิดบน preview/production) */
  DEV_EMAIL_ECHO?: string;
  // secrets (wrangler secret put / dashboard เท่านั้น)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  /** ตัวนับคำขอทั้งบัญชี (ไม่บังคับ): token สิทธิ์ Account Analytics Read + account id */
  CF_ANALYTICS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
}
