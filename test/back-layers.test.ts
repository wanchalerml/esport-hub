// #photo-viewer ข้อ 2: window.__arenaBack ที่แอป Android เรียกตอนกดปุ่มย้อนกลับ
import { beforeEach, describe, expect, it } from "vitest";
import { announceIncomingCall, arenaBack, backSettled, markInCall, onIncomingCall, pushLayer, resetBackLayers, setCallAway, trackBack } from "../src/lib/back-layers";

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

  it("#call-stay: อยู่ในสายแต่เปิดหน้าอื่น = ย้อนหน้าได้ · กลับห้องของสาย = background", () => {
    const leave = markInCall();
    let away = true;
    setCallAway(() => away);
    expect(arenaBack()).toBe("");
    away = false;
    expect(arenaBack()).toBe("background");
    setCallAway(null);
    leave();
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

  it("#photo-viewer-fix1: สายเข้า = แจ้งตัวดูทุกตัวให้ปิด · ถอนแล้วไม่โดนเรียก", () => {
    let n = 0;
    const off = onIncomingCall(() => n++);
    announceIncomingCall();
    expect(n).toBe(1);
    off();
    announceIncomingCall();
    expect(n).toBe(1);
  });

  it("#photo-viewer-fix1: backSettled รอขั้น history ที่กำลังถอยให้จบก่อน (กดรับสายแล้วไม่โดน back ดึงกลับ)", async () => {
    await backSettled(); // ไม่มีอะไรค้าง = จบทันที
    let done!: () => void;
    trackBack(new Promise<void>((r) => (done = r)));
    let settled = false;
    const wait = backSettled().then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    done();
    await wait;
    expect(settled).toBe(true);
  });
});
