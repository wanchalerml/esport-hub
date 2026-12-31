/** #stickers-3d (issue #254): 8 ชุด × 8 ตัว + อิ๊กซี่ 12 ตัว (#mascot-guide · issue #256) · คำตามภาษาผู้รับ (#sticker-auto-lang) · เทศกาล (#sticker-festival · เวลาจำลอง) · คำค้น 6 ภาษา */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import labels from "../design/stickers-3d/labels.json";
// @ts-expect-error สคริปต์ build เป็น .mjs ไม่มี type
import { compose, VERSION as BUILD_VERSION } from "../scripts/stickers-3d.mjs";
import buildSrc from "../scripts/stickers-3d.mjs?raw";
import { isPublishedSticker, listStickerPacks } from "../src/server/services/stickers";
import { festivalStickers } from "../src/stickers/festivals";
import { matchSticker, stickerKeywords } from "../src/stickers/keywords";
import data from "../src/stickers/stickers-3d.json";
import { stickerWord, VERSION } from "../src/stickers/three-d";
import { ctxOf } from "./helpers";

const LOCALES = ["th", "lo", "en", "zh-Hans", "ko", "vi"];
const bkk = (s: string) => Date.parse(`${s}+07:00`);
const F = (n: string) => `stk-3d-festival-${n}`;

describe("ข้อมูลชุด 3D", () => {
  it("อิ๊กซี่ 12 ตัวอยู่บนสุด · อีก 8 ชุด ชุดละ 8 · อยู่ก่อนชุดเดิม · ฟรีและเผยแพร่ · คำและเส้นครบ 6 ภาษา", async () => {
    const packs = await listStickerPacks(ctxOf(null), "th");
    expect(packs.map((p) => p.slug)).toEqual([...["guide", "everyday", "xang", "bloom", "work", "ai", "space", "money", "festival"].map((s) => `3d-${s}`), "starter", "arena-hype", "vibes"]);
    expect(packs.slice(0, 9).map((p) => p.stickers.length)).toEqual([12, 8, 8, 8, 8, 8, 8, 8, 8]);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM sticker_packs WHERE is_free = 0").first<{ n: number }>())!.n).toBe(0);
    for (const p of data)
      for (const s of p.stickers) {
        const id = `stk-3d-${p.slug}-${s.name}`;
        expect(await isPublishedSticker(env.DB, id), id).toBe(true);
        for (const l of LOCALES) expect(stickerWord(id, l), `${id} ${l}`).toBeTruthy();
        const meta = (labels as unknown as Record<string, { box: Record<string, number[]>; label: Record<string, unknown[]> }>)[`${p.slug}-${s.name}`];
        expect(Object.keys(meta.label).sort()).toEqual(["en", "ko", "lo", "th", "vi", "zh"]);
        expect(meta.box.A).toHaveLength(4);
      }
  });

  it("#sticker-auto-lang: รหัสเดียวกัน คนไทยเห็นไทย คนลาวเห็นลาว · เปลี่ยนภาษาแล้วคำและไฟล์เปลี่ยน · ไม่รู้จัก = อังกฤษ", async () => {
    const see = async (l: string | null) => (await listStickerPacks(ctxOf(null), l)).flatMap((p) => p.stickers).find((s) => s.id === "stk-3d-everyday-hello")!;
    expect(await see("th")).toMatchObject({ name: "หวัดดี", url: `/chat/stickers/3d-${VERSION}/th/everyday/hello.svg`, still: `/chat/stickers/3d-${VERSION}/th/everyday/still/hello.svg` });
    expect(await see("lo")).toMatchObject({ name: "ສະບາຍດີ", url: `/chat/stickers/3d-${VERSION}/lo/everyday/hello.svg` });
    expect(await see("zh-Hans")).toMatchObject({ name: "你好", url: `/chat/stickers/3d-${VERSION}/zh/everyday/hello.svg` });
    for (const l of [null, "fr", "constructor"]) expect((await see(l)).name).toBe("Hello");
  });

  it("ไม่มีคำทำนองยืนยันการโอนเงิน (คำบนตัว + คำค้น)", () => {
    const bad = /โอนแล้ว|เงินเข้า|จ่ายแล้ว|โอนเงิน|ໂອນ|ຈ່າຍແລ້ວ|ເງິນເຂົ້າ|\bpaid\b|transfer|payment sent|已付|已转|转账|到账|입금|송금|결제 완료|chuyển khoản|đã chuyển|đã thanh toán/i;
    for (const p of data) for (const s of p.stickers) expect(stickerKeywords(`stk-3d-${p.slug}-${s.name}`)).not.toMatch(bad);
  });

  it("คำค้น: คำบนตัวทั้ง 6 ภาษาและคำอื่นที่ความหมายเดียวกันหาเจอ", async () => {
    const all = (await listStickerPacks(ctxOf(null), "ko")).flatMap((p) => p.stickers);
    const find = (q: string) => all.filter((s) => matchSticker(s, q)).map((s) => s.id);
    for (const p of data) for (const s of p.stickers) for (const w of Object.values(s.words)) expect(find(w), w).toContain(`stk-3d-${p.slug}-${s.name}`);
    for (const [q, id] of [["จรวด", "space-launch"], ["แท็กซี่", "guide-ride"], ["qr", "guide-addfriend"], ["ขออภัย", "everyday-sorry"], ["salary", "money-payday"], ["红包", "festival-lunar"], ["화이팅", "xang-susu"], ["ສາດນ້ຳ", "festival-pimailao"], ["giáng sinh", "festival-xmas"], ["tree christmas", "festival-xmas"]])
      expect(find(q), q).toContain(`stk-3d-${id}`);
  });
});

describe("#sticker-festival (เวลาไทย)", () => {
  it("7 วันก่อน ถึง 1 วันหลัง · ขอบเวลาเที่ยงคืนกรุงเทพฯ", () => {
    expect(festivalStickers(bkk("2027-02-06T23:59:59"))).not.toContain(F("love"));
    expect(festivalStickers(bkk("2027-02-07T00:00:00"))).toContain(F("love"));
    expect(festivalStickers(bkk("2027-02-14T12:00:00"))).toContain(F("love"));
    expect(festivalStickers(bkk("2027-02-15T23:59:59"))).toContain(F("love"));
    expect(festivalStickers(bkk("2027-02-16T00:00:00"))).not.toContain(F("love"));
  });
  it("ปีใหม่ข้ามปี · คริสต์มาส · สงกรานต์และปีใหม่ลาวซ้อนกัน", () => {
    expect(festivalStickers(bkk("2027-12-24T00:00:00"))).toEqual([F("xmas")]);
    expect(festivalStickers(bkk("2027-12-25T00:00:00"))).toEqual([F("xmas"), F("newyear")]);
    expect(festivalStickers(bkk("2027-12-31T12:00:00"))).toEqual([F("newyear")]);
    expect(festivalStickers(bkk("2028-01-02T12:00:00"))).toEqual([F("newyear")]);
    expect(festivalStickers(bkk("2028-01-03T00:00:00"))).toEqual([]);
    expect(festivalStickers(bkk("2027-04-14T12:00:00"))).toEqual([F("songkran"), F("pimailao")]);
    expect(festivalStickers(bkk("2027-04-17T12:00:00"))).toEqual([F("pimailao")]);
  });
  it("ตรุษจีนตามตารางทางการ · ปีที่ยังไม่มีประกาศ = ไม่เลื่อนขึ้น", () => {
    for (const d of ["2027-01-30", "2027-02-09", "2028-01-19", "2029-02-13", "2030-02-03"]) expect(festivalStickers(bkk(`${d}T12:00:00`)), d).toContain(F("lunar"));
    for (const d of ["2027-01-29", "2027-02-10", "2028-02-06"]) expect(festivalStickers(bkk(`${d}T12:00:00`)), d).not.toContain(F("lunar"));
    expect(festivalStickers(bkk("2027-11-13T12:00:00"))).toEqual([]);
  });
  it("รหัสที่คืนมีจริงทุกตัว", () => {
    for (let d = 0; d < 366; d++) for (const id of festivalStickers(bkk("2027-01-01T12:00:00") + d * 86_400_000)) expect(stickerWord(id, "th"), id).toBeTruthy();
  });
});

describe("ประกอบไฟล์ (scripts/stickers-3d.mjs)", () => {
  it("#mascot-guide: ภาพ 0.82 (ชุดเดิม 0.86) ไม่ให้คำบังของที่ถือ", () => {
    const g = data.find((p) => p.slug === "guide")!;
    expect(g).toMatchObject({ scale: 0.82, font: 20 });
    const x = (scale?: number) => compose({ key: "guide-chat", anim: "bob", word: "x", col: "#000", meta: (labels as unknown as Record<string, never>)["guide-chat"], lang: "th", art: { A: "A", B: "B" }, still: true, scale });
    expect(x(0.82)).toContain('width="105"');
    expect(x()).toContain('width="110.1"');
  });
  const meta = (labels as unknown as Record<string, never>)["bloom-happy"];
  const make = (still: boolean, word = "มีความสุขนะ") => compose({ key: "bloom-happy", anim: "sway", word, col: "#C2185B", meta, lang: "th", art: { A: "AAAA", B: "BBBB" }, still });
  it("VERSION ตรงกันสองที่ · เพดานขนาดอยู่ในตัว build", () => {
    expect(BUILD_VERSION).toBe(VERSION);
    expect(buildSrc).toMatch(/r\.max > 40 \* 1024 \|\| r\.packMax > 250 \* 1024/);
  });
  it("เล่น 3 รอบแล้วหยุด · ลดการเคลื่อนไหว = นิ่ง · ภาพนิ่งไม่มี CSS · ไม่มีลิงก์ภายนอก · สายรุ้งอยู่หลังดอกไม้", () => {
    const s = make(false);
    expect(s).toMatch(/animation:a 1\.6s ease-in-out 3 both/);
    expect(s).not.toContain("infinite");
    expect(s).toContain("@media (prefers-reduced-motion:reduce){*{animation:none!important}}");
    expect(make(true)).not.toMatch(/<style|animation/);
    expect(s.replace('xmlns="http://www.w3.org/2000/svg"', "")).not.toMatch(/https?:|<script|@import/);
    expect(s.indexOf("BBBB")).toBeLessThan(s.indexOf("AAAA"));
    expect(make(true, 'a"<b&')).toContain('aria-label="a&quot;&lt;b&amp;"');
  });
});
