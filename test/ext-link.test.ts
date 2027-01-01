import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extLink, openInApp } from "@/lib/ext-link";
import { roomInfo } from "@/server/services/directory";
import { ctxOf, mkUser } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("#links-tap-outside ลิงก์ในข้อความ", () => {
  it("รับเฉพาะ http/https · ปลายทางตรงตัว ไม่ผ่าน /out", () => {
    expect(extLink("https://example.com/a?b=1#c")).toEqual({ href: "https://example.com/a?b=1#c", host: "example.com", label: "https://example.com/a?b=1#c", tricky: false });
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "intent://x#Intent;end", "file:///etc/passwd", "https://", "x"]) expect(extLink(bad), bad).toBeNull();
  });
  it("ตัวอักษรหลอกตา = punycode ทั้งโดเมนและข้อความ · พาธภาษาไทยคงเดิม", () => {
    const l = extLink("https://аpple.com/ไทย")!; // а = ซีริลลิก
    expect(l.host).toBe("xn--pple-43d.com");
    expect(l.label).toBe("https://xn--pple-43d.com/ไทย");
    expect(extLink("https://example.com/ไทย")!.label).toBe("https://example.com/ไทย");
  });
  it("user:pass@ หน้าโดเมน = ถามก่อนเสมอ และบอกโดเมนจริง", () => {
    expect(extLink("https://bank.com@evil.example/x")).toMatchObject({ host: "evil.example", tricky: true });
  });
  it("แอป Android มี openLink = เรียกตัวนั้น · ไม่มี/พัง/ตอบ false = เบราว์เซอร์เปิดเอง", () => {
    expect(openInApp("https://a.co/")).toBe(false);
    const openLink = vi.fn();
    vi.stubGlobal("ArenaAndroid", { openLink });
    expect(openInApp("https://a.co/")).toBe(true);
    expect(openLink).toHaveBeenCalledWith("https://a.co/");
    vi.stubGlobal("ArenaAndroid", { openLink: () => false });
    expect(openInApp("https://a.co/")).toBe(false);
    vi.stubGlobal("ArenaAndroid", { openLink: () => { throw new Error("x"); } });
    expect(openInApp("https://a.co/")).toBe(false);
  });
});

it("ข้อมูลห้อง DM: friends = เพื่อนของผู้ดูที่อยู่ในห้องเท่านั้น", async () => {
  const [me, pal, other, out] = [await mkUser(), await mkUser(), await mkUser(), await mkUser()];
  for (const f of [pal, out]) {
    const [x, y] = me < f ? [me, f] : [f, me];
    await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
  }
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO dm_threads (id, is_group, created_by, created_at) VALUES (?, 1, ?, 0)").bind(id, me).run();
  for (const u of [me, pal, other]) await env.DB.prepare("INSERT INTO dm_members (thread_id, user_id, joined_at) VALUES (?, ?, 0)").bind(id, u).run();
  expect((await roomInfo(ctxOf(me), `dm:${id}`)).friends).toEqual([pal]);
  expect((await roomInfo(ctxOf(other), `dm:${id}`)).friends).toEqual([]);
});
