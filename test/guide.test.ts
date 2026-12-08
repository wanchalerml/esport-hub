/** #esport-guide: คู่มือมีข้อความครบทุกหัวข้อ/ขั้น และรูปครบทุกภาษา */
import { describe, expect, it } from "vitest";
import { locales } from "../src/i18n/dict";
import { loadGuide } from "../src/guide/text";
import { GUIDE_TOPICS, guideImage } from "../src/guide/topics";

describe("คู่มือในแอป", () => {
  it("ทุกภาษามีข้อความครบทุกหัวข้อ จำนวนขั้นตรงกับรูป", async () => {
    for (const l of locales) {
      const g = await loadGuide(l);
      expect(g.title.length, l).toBeGreaterThan(1);
      for (const t of GUIDE_TOPICS) {
        expect(g.topics[t.id].title.length, `${l} ${t.id}`).toBeGreaterThan(1);
        expect(g.topics[t.id].steps.length, `${l} ${t.id}`).toBe(t.steps);
      }
    }
  });

  it("มีรูป webp ครบทุกหัวข้อ ทุกขั้น ทุกภาษา (scripts/guide-shots.mjs)", () => {
    const files = new Set(Object.keys(import.meta.glob("../public/guide/**/*.webp", { query: "?url", import: "default", eager: false })).map((k) => k.replace("../public", "/chat")));
    const missing: string[] = [];
    for (const l of locales) for (const t of GUIDE_TOPICS) for (let n = 1; n <= t.steps; n++) if (!files.has(guideImage(l, t.id, n))) missing.push(guideImage(l, t.id, n));
    expect(missing).toEqual([]);
  });

  it("ภาษาที่ DEV แปลติดป้าย MACHINE DRAFT · ไม่มีข้อความกฎหมายในคู่มือ (ใช้ลิงก์ /privacy /terms /guidelines)", () => {
    const raw = import.meta.glob("../src/guide/text/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    for (const l of ["zh-Hans", "ko", "lo"]) expect(raw[`../src/guide/text/${l}.ts`]).toContain("MACHINE DRAFT");
    for (const [f, src] of Object.entries(raw)) expect(/พ\.ร\.บ|PDPA|มาตรา|section \d/i.test(src), f).toBe(false);
  });
});
