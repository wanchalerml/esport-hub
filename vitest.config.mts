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
          bindings: { TEST_MIGRATIONS: migrations, DEV_EMAIL_ECHO: "1", AI_MOCK: "1", MIN_AGE: "13", PARENTAL_CONSENT_TH_UNDER20: "1", PREVIEW_LOGIN_SECRET: "test-preview-secret-0123456789abcdef", SSO_SHARED_KEY: "t2:dGVzdC1zc28ta2V5LW5ldy0wMTIzNDU2Nzg5YWJjZGVm,t1:dGVzdC1zc28ta2V5LW9sZC0wMTIzNDU2Nzg5YWJjZGVm" },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"] },
  };
});
