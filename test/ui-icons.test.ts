/** #esport-ui-icons: ไอคอนเส้น SVG ชุดเดียวทั้งแอป แทนอีโมจิบนปุ่ม · ป้าย 5 ภาษา · ไม่มีแอนิเมชันวน */
import { describe, expect, it } from "vitest";
import { ICONS } from "../src/lib/icon-data";
import { ATTACH_ICON, PHONE_ICON, SEND_ICON, STICKER_ICON, VIDEO_ICON } from "../src/lib/icon-style";
import { GUIDE_ICON_LABEL, GUIDE_TOKEN, guidePlain, splitGuide } from "../src/guide/icons";
import { loadGuide } from "../src/guide/text";
import { locales as LOCALES } from "../src/i18n/dict";
import { loadLocale as loadDict } from "../src/i18n/load";

const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
// อีโมจิที่เคยใช้เป็นไอคอนปุ่ม/เมนู (สติกเกอร์/อีโมจิในข้อความผู้ใช้ไม่อยู่ในไฟล์ UI เหล่านี้)
const BUTTON_EMOJI = /[📞📹🎥📷😀😜⋯←💬👥🏠🎮⚙🧭🔊📌➕✎📲📖🛡🕒🔞✕]/u;

describe("ไอคอน UI", () => {
  it("ไม่มีอีโมจิเป็นไอคอนปุ่มใน src/app, src/components", () => {
    const hits = Object.entries(src).filter(([, s]) => BUTTON_EMOJI.test(strip(s))).map(([f]) => f);
    expect(hits).toEqual([]);
  });

  it("ข้อมูลไอคอน inline ล้วน ไม่มี URL/โดเมนอื่น · มีชุดที่ใช้ในปุ่มหลัก", () => {
    expect(JSON.stringify(ICONS)).not.toMatch(/https?:|url\(|href/);
    for (const n of ["phone", "video", "camera", "smile", "ellipsis", "arrow-left", "message-circle", "users", "house", "gamepad-2", "settings", "send"]) {
      expect(ICONS).toHaveProperty(n);
    }
  });

  it("ปุ่มไอคอนผ่าน <Icon>/<IconButton> กลาง · IconButton บังคับ label (aria-label + title)", () => {
    const icon = src["../src/components/Icon.tsx"];
    expect(icon).toContain('"aria-label": label, title: label');
    expect(icon).toContain('aria-hidden="true"');
    expect(src["../src/components/MainNav.tsx"]).toContain("<Icon name={x.icon}");
    const chat = src["../src/app/c/[room]/ChatRoomClient.tsx"];
    for (const n of ["PHONE_ICON", "VIDEO_ICON"]) expect(chat).toContain(`name={${n}}`);
    expect(src["../src/components/ComposerBar.tsx"]).toContain("name={SEND_ICON}"); // #ai-composer-same: ปุ่มส่งอยู่ในช่องพิมพ์กลาง
    // #84-plus-menu: กล้อง/สติกเกอร์อยู่ในตารางปุ่ม (icon: X_ICON) แล้ววาดผ่าน <Icon name={...}>
    for (const n of ["ATTACH_ICON", "STICKER_ICON"]) expect(chat).toMatch(new RegExp(`name=\\{${n}\\}|icon: ${n}\\b`));
    expect(chat).toContain('name="ellipsis"');
    // ไม่มี aria-label ภาษาอังกฤษ hardcode
    for (const [f, s] of Object.entries(src)) expect(s, f).not.toMatch(/aria-label="back"/);
  });

  it("วิดีโอคอล/กล้อง แบบ ข ที่ Kelvin เลือก + โทร/ส่ง/สติกเกอร์ชุดเดียวกัน (เส้นล้วน ไม่เติม · กล้องไม่มีหัวนูน)", () => {
    expect([VIDEO_ICON, ATTACH_ICON, PHONE_ICON, SEND_ICON, STICKER_ICON]).toEqual(["video-call", "camera-phone", "phone-d", "send-d", "sticker-d"]);
    for (const n of [VIDEO_ICON, ATTACH_ICON, PHONE_ICON, SEND_ICON, STICKER_ICON]) expect(JSON.stringify(ICONS[n])).not.toContain("fillOpacity");
    expect(ICONS["camera-phone"].map(([t]) => t as string)).not.toContain("path"); // ไม่มีหัวกล้องนูน
  });

  it("ป้ายปุ่มไอคอนมีครบ 5 ภาษา", async () => {
    for (const l of LOCALES) {
      const { u } = await loadDict(l);
      for (const k of ["back", "callAudio", "callVideo", "attach", "stickers", "moreActions", "voiceRoom", "newChat", "installApp", "close", "navChats"] as const) {
        expect(u[k], `${l}.${k}`).toBeTruthy();
      }
    }
  });

  it("คู่มือ: {ไอคอน} ในข้อความรู้จักทั้งหมด · alt แทนด้วยชื่อปุ่มในภาษานั้น", async () => {
    for (const l of LOCALES) {
      const g = await loadGuide(l);
      const { u } = await loadDict(l);
      for (const t of Object.values(g.topics))
        for (const s of t.steps) {
          for (const m of s.matchAll(GUIDE_TOKEN)) expect(Object.keys(GUIDE_ICON_LABEL), `${l}: ${m[0]}`).toContain(m[1]);
          expect(BUTTON_EMOJI.test(s.replace(/✓/g, "")), `${l}: ${s}`).toBe(false);
          expect(guidePlain(s, u)).not.toMatch(GUIDE_TOKEN);
        }
    }
    expect(splitGuide("a {phone} b")).toEqual(["a ", { token: "phone", icon: "phone-d" }, " b"]);
  });
});
