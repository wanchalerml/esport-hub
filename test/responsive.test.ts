/** #esport-responsive: กติกาโครงหน้าที่ตรวจได้จากซอร์ส (ส่วนหน้าจอจริงอยู่ใน e2e/responsive.e2e.ts) */
import { describe, expect, it } from "vitest";
import { popDepth, trackPath } from "../src/lib/nav-depth";

const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx", "../src/app/layout.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("responsive", () => {
  it("ปุ่ม ← ย้อนประวัติจริงเมื่อมาจากหน้าในแอป · เปิดลิงก์ตรง = ไปหน้าแม่", () => {
    trackPath("/home");
    expect(popDepth()).toBe(false);
    trackPath("/c/dm:1");
    expect(popDepth()).toBe(true);
    expect(popDepth()).toBe(false);
  });

  it("ช่องพิมพ์: textarea + Enter ส่งเฉพาะ pointer:fine · ไม่ส่งระหว่าง IME", () => {
    // #ai-composer-same: ช่องพิมพ์ชุดเดียว (ComposerBar) ใช้ทั้งแชทปกติและห้องผู้ช่วย AI
    const chat = src["../src/app/c/[room]/ChatRoomClient.tsx"];
    const bar = src["../src/components/ComposerBar.tsx"];
    expect(bar).toContain("<textarea");
    expect(bar).toContain('matchMedia("(pointer: fine)")');
    expect(bar).toContain("isComposing");
    expect(chat).toContain("<ComposerBar");
    expect(src["../src/app/support/SupportChat.tsx"]).toContain("<ComposerBar");
    expect(chat).toContain("visualViewport");
  });

  it("viewport: viewport-fit=cover + interactive-widget · เมนูหลักไฟล์เดียว · รายการแชทข้างห้องโหลดเฉพาะจอสองช่อง (TWO_PANE)", () => {
    const layout = src["../src/app/layout.tsx"];
    expect(layout).toContain('viewportFit: "cover"');
    expect(layout).toContain('interactiveWidget: "resizes-content"');
    expect(src["../src/components/AppShell.tsx"]).toContain("<MainNav");
    expect(src["../src/app/c/[room]/page.tsx"]).toContain("<MainNav");
    expect(src["../src/app/c/[room]/ChatPane.tsx"]).toContain('TWO_PANE as WIDE } from "@/lib/layout"');
  });
});

