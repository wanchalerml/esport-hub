// #photo-viewer ข้อ 2: window.__arenaBack ที่แอป Android เรียกตอนกดปุ่มย้อนกลับ
import { beforeEach, describe, expect, it } from "vitest";
import { arenaBack, markInCall, pushLayer, resetBackLayers } from "../src/lib/back-layers";

describe("__arenaBack", () => {
  beforeEach(() => resetBackLayers());

  it("ไม่มีอะไรเปิด ไม่อยู่ในสาย = \"\" (แอปทำตามปกติ)", () => {
    expect(arenaBack()).toBe("");
  });

  it("มีรูป/แผ่นเปิด = ปิดตัวบนสุดก่อน แล้วคืน handled · ตัวล่างยังอยู่", () => {
    const closed: string[] = [];
    let sheetOpen = true;
    pushLayer(() => (sheetOpen ? (closed.push("sheet"), (sheetOpen = false), true) : false));
    const offPhoto = pushLayer(() => (closed.push("photo"), offPhoto(), true));
    expect(arenaBack()).toBe("handled");
    expect(closed).toEqual(["photo"]);
    expect(arenaBack()).toBe("handled");
    expect(closed).toEqual(["photo", "sheet"]);
    expect(arenaBack()).toBe("");
  });

  it("อยู่ในสาย = background (ห้ามวางสาย) · แต่ถ้ามีรูปเปิดอยู่ ปิดรูปก่อน", () => {
    const leave = markInCall();
    const off = pushLayer(() => (off(), true));
    expect(arenaBack()).toBe("handled");
    expect(arenaBack()).toBe("background");
    leave();
    leave(); // เรียกซ้ำไม่ทำให้นับติดลบ
    expect(arenaBack()).toBe("");
  });

  it("ตัวที่ไม่ได้ปิดอะไร (คืน false) ถูกข้าม", () => {
    pushLayer(() => false);
    expect(arenaBack()).toBe("");
  });
});
