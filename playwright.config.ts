import { defineConfig, devices } from "@playwright/test";

/**
 * #esport-responsive: ทดสอบทุกหน้าหลัก × ทุกขนาดจอ × 5 ภาษา × Chromium/WebKit/Firefox (ถาวรใน CI)
 * รัน: pnpm build:cf && pnpm e2e   (เปิด wrangler dev HTTPS พอร์ต 8790 + D1 ว่างใน .e2e/ ให้เอง)
 * HTTPS (ใบรับรองชั่วคราวของ wrangler): cookie `__Host-`/Secure ใช้ได้ทุกเบราว์เซอร์ (WebKit ไม่ยอม Secure บน http://localhost)
 */
const PORT = 8790;
/**
 * #e2e-flaky-fix + #e2e-account-cleanup: เพดานสมัครต่อ IP ของเซิร์ฟเวอร์ e2e (ทุกบัญชีมาจาก 127.0.0.1)
 * global-setup ล้างตัวนับหลังสร้างบัญชีตั้งต้น → เทสต์เริ่มจาก 0 · ใช้จริงในเทสต์ ≈ 8 (invite 3 + no-age 3 + preview 2) × retry 1 = 16
 * จึงคงเพดานเท่าของจริงฝั่งผ่อนปรน (30) ได้ · global-teardown ลบบัญชีทดสอบ + ตัวนับทุกรอบ
 */
const SIGNUP_BUDGET = 30;
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts", // #e2e-account-cleanup: ลบบัญชีทดสอบ + ล้างตัวนับสมัคร (D1 ของ e2e เท่านั้น)
  fullyParallel: true,
  workers: process.env.CI ? 4 : 2,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `https://localhost:${PORT}`, ignoreHTTPSErrors: true, serviceWorkers: "block", trace: "off" },
  // @budget = เทสต์ที่ดันยอดใช้ AI ทั้งเดือนจนชนเพดาน (ตัวนับรวมทั้งระบบ) → รันหลังทุกเบราว์เซอร์เสร็จ ไม่ให้เทสต์ AI อื่นที่รันขนานชนเพดานไปด้วย
  projects: [
    { name: "chromium", grepInvert: /@budget/, use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", grepInvert: /@budget/, use: { ...devices["Desktop Safari"] } },
    { name: "firefox", grepInvert: /@budget/, use: { ...devices["Desktop Firefox"] } },
    { name: "budget", grep: /@budget/, dependencies: ["chromium", "webkit", "firefox"], use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `rm -rf .e2e && mkdir -p .e2e && node scripts/wrangler-local.mjs && npx wrangler d1 migrations apply esport-hub --local --config wrangler.local.jsonc --persist-to .e2e/d1 && npx wrangler dev --config wrangler.local.jsonc --port ${PORT} --persist-to .e2e/d1 --local-protocol https --var DEV_EMAIL_ECHO:1 --var AI_MOCK:1 --var SFU_MOCK:1 --var AI_ADMIN_ENABLED:1 --var AI_SEARCH_ENABLED:1 --var SIGNUP_PER_IP_DAY:${SIGNUP_BUDGET} --var SSO_SHARED_KEY:e2e-dummy-key-not-a-secret-0123456789abcdef --var PREVIEW_LOGIN_SECRET:e2e-preview-login-dummy-not-a-secret --var ROOT_API:0`,
    url: `https://localhost:${PORT}/chat/login`,
    ignoreHTTPSErrors: true,
    timeout: 180_000,
    reuseExistingServer: false,
    stdout: "ignore",
  },
});
