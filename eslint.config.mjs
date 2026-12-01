import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: [".next/**", ".open-next/**", ".wrangler/**", "node_modules/**", "public/sw.js", "next-env.d.ts", "cloudflare-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  // next/image บน Workers = ต้องใช้ Cloudflare Images (เสียเงิน) หรือคำขอ Worker เพิ่ม → ใช้ <img> ตรง
  { rules: { "@next/next/no-img-element": "off" } },
  {
    // แทน RLS: หน้าเว็บ/route ห้าม query D1 ตรง — ต้องผ่าน services/* หรือ authz เท่านั้น
    files: ["src/app/**", "src/components/**", "src/lib/**", "src/server/router.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["@/server/db", "**/server/db"], message: "ห้าม query D1 ตรง — เรียก services/* แทน" }] }],
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.property.name=/^(prepare|batch|exec)$/]", message: "ห้าม query D1 ตรง — เรียก services/* แทน" },
      ],
    },
  },
];

export default config;
