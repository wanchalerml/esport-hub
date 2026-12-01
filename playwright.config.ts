import { defineConfig, devices } from "@playwright/test";

/**
 * #esport-responsive: ทดสอบทุกหน้าหลัก × ทุกขนาดจอ × 5 ภาษา × Chromium/WebKit/Firefox (ถาวรใน CI)
 * รัน: pnpm build:cf && pnpm e2e   (เปิด wrangler dev พอร์ต 8790 + D1 ว่างใน .e2e/ ให้เอง)
 */
const PORT = 8790;
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  workers: process.env.CI ? 4 : 2,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: {
    command: `rm -rf .e2e && mkdir -p .e2e && npx wrangler d1 migrations apply esport-hub --local --persist-to .e2e/d1 && npx wrangler dev --port ${PORT} --persist-to .e2e/d1 --var DEV_EMAIL_ECHO:1`,
    url: `http://localhost:${PORT}/`,
    timeout: 180_000,
    reuseExistingServer: false,
    stdout: "ignore",
  },
});
