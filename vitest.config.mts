import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(__dirname, "migrations"));
  return {
    resolve: { alias: { "@": path.join(__dirname, "src") } },
    plugins: [
      cloudflareTest({
        main: "./src/realtime/api-entry.ts",
        wrangler: { configPath: "./test/wrangler.test.jsonc" },
        miniflare: {
          bindings: { TEST_MIGRATIONS: migrations, DEV_EMAIL_ECHO: "1", AI_MOCK: "1", STT_PAIRS_ENABLED: "1", MIN_AGE: "13", PARENTAL_CONSENT_TH_UNDER20: "1", PREVIEW_LOGIN_SECRET: "test-preview-secret-0123456789abcdef", SSO_SHARED_KEY: "test-vector-key-not-a-secret-0123456789abcdef", SSO_SHARED_KEY_PREV: "test-old-key-not-a-secret-0123456789abcdef" },
        },
      }),
    ],
    // css.include: ให้ ?raw ของ globals.css ได้ข้อความจริง (ค่าเริ่มต้นของ vitest = สตริงว่าง) — test/text-size, test/logo
    test: { setupFiles: ["./test/apply-migrations.ts"], css: { include: [/globals\.css/] } },
  };
});
