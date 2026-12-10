/** #chat-composer-plus: ปุ่มใช้บ่อยต่อบัญชี · แชร์ตำแหน่งครั้งเดียว (พิกัด 5 ตำแหน่ง · ลบ = ซ่อน) · tile แผนที่ผ่านเรา · สิทธิ์ geolocation */
import { env, SELF } from "cloudflare:test";
import { BASE_HEADERS } from "../src/server/security";
import { beforeAll, describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { quickActions, recordComposerUse } from "../src/server/services/composer";
import { fetchTile, tilePath } from "../src/server/services/map-tiles";
import * as S from "../src/server/services/servers";
import { cleanLocation } from "../src/realtime/chat-room";
import type { Message } from "../src/realtime/protocol";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });
async function auth(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": "application/json" };
}

describe("ปุ่มใช้บ่อย (ต่อบัญชี)", () => {
  it("ยังไม่มีข้อมูล = กล้อง + สติกเกอร์ · ใช้บ่อยขึ้นมาก่อน · ไม่ครบ 2 เติมค่าเริ่มต้น · แยกต่อบัญชี", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    expect(await quickActions(ctxOf(a))).toEqual(["camera", "sticker"]);
    await recordComposerUse(ctxOf(a), "location");
    expect(await quickActions(ctxOf(a))).toEqual(["location", "camera"]);
    for (let i = 0; i < 3; i++) await recordComposerUse(ctxOf(a), "file");
    await recordComposerUse(ctxOf(a), "location");
    expect(await quickActions(ctxOf(a))).toEqual(["file", "location"]);
    expect(await quickActions(ctxOf(b))).toEqual(["camera", "sticker"]);
    await expect(recordComposerUse(ctxOf(a), "premium")).rejects.toEqual(code("invalid_action"));
  });

  it("POST /api/composer/usage ต้องล็อกอิน + CSRF", async () => {
    const a = await mkUser();
    const h = await auth(a);
    expect((await SELF.fetch(`${ORIGIN}/api/composer/usage`, { method: "POST", headers: h, body: JSON.stringify({ action: "sticker" }) })).status).toBe(200);
    const noCsrf: Record<string, string> = { ...h };
    delete noCsrf["x-csrf-token"];
    expect((await SELF.fetch(`${ORIGIN}/api/composer/usage`, { method: "POST", headers: noCsrf, body: JSON.stringify({ action: "sticker" }) })).status).toBe(403);
    expect(await quickActions(ctxOf(a))).toEqual(["sticker", "camera"]);
  });
});

describe("แชร์ตำแหน่ง", () => {
  let owner: string, member: string, room: string;
  beforeAll(async () => {
    owner = await mkUser();
    member = await mkUser();
    const srv = await S.createServer(ctxOf(owner), { name: "Loc Srv", country_zone: "la", is_discoverable: true });
    await S.joinDiscoverableServer(ctxOf(member), srv);
    room = `channel:${(await S.listChannels(ctxOf(owner), srv))[0].id}`;
  });
  const post = async (uid: string, b: unknown) =>
    SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", headers: await auth(uid), body: JSON.stringify(b) });

  it("cleanLocation: ปัด 5 ตำแหน่ง · ความแม่นเป็นจำนวนเต็ม 1–100 กม. · ค่าผิด = invalid_location", () => {
    expect(cleanLocation({ lat: 17.9757123456, lng: 102.6331987654, acc: 12.6 })).toEqual({ lat: 17.97571, lng: 102.6332, acc: 13 });
    expect(cleanLocation({ lat: 0, lng: 0, acc: 9e9 }).acc).toBe(100_000);
    for (const bad of [{ lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: "1", lng: 2 }, { lat: NaN, lng: 1 }, null])
      expect(() => cleanLocation(bad)).toThrow("invalid_location");
  });

  it("ส่งผ่าน API → ข้อความมี location (5 ตำแหน่ง) · ประวัติเห็น · ลบ = ซ่อนพิกัด", async () => {
    const r = await post(member, { nonce: crypto.randomUUID(), location: { lat: 17.9757123456, lng: 102.6331987654, acc: 8.2 } });
    expect(r.status).toBe(201);
    const m = (await r.json()) as Message;
    expect(m.location).toEqual({ lat: 17.97571, lng: 102.6332, acc: 8 });
    expect(m.content).toBeNull();
    const hist = (await (await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, { headers: await auth(owner) })).json()) as { messages: Message[] } | Message[];
    const list = Array.isArray(hist) ? hist : hist.messages;
    expect(list.find((x) => x.id === m.id)?.location).toEqual({ lat: 17.97571, lng: 102.6332, acc: 8 });
    await env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)).hideMessage(m.id, member, false); // ลบของตัวเอง (เส้นเดียวกับ ws "delete")
    const hist2 = (await (await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, { headers: await auth(owner) })).json()) as { messages: Message[] } | Message[];
    const gone = (Array.isArray(hist2) ? hist2 : hist2.messages).find((x) => x.id === m.id);
    expect(gone?.location ?? null).toBeNull();
  });

  it("พิกัดผิด / ปนกับสติกเกอร์หรือไฟล์ = ไม่ส่ง", async () => {
    expect((await post(member, { location: { lat: 200, lng: 1, acc: 5 } })).status).toBeGreaterThanOrEqual(400);
    expect((await post(member, { location: { lat: 1, lng: 1, acc: 5 }, sticker_id: "x" })).status).toBeGreaterThanOrEqual(400);
  });
});

describe("แผนที่เล็ก: tile OSM ผ่านเรา", () => {
  it("tilePath ตรวจ z/x/y (z 3–18 · x,y < 2^z)", () => {
    expect(tilePath("16", "52428", "30000.png")).toEqual({ z: 16, x: 52428, y: 30000 });
    for (const [z, x, y] of [["2", "0", "0"], ["19", "0", "0"], ["3", "8", "0"], ["3", "-1", "0"], ["3", "1e2", "0"], ["16", "../x", "1"]])
      expect(() => tilePath(z, x, y)).toThrow();
  });

  it("fetchTile ส่ง User-Agent ของแอป · ตอบ image/png + cache ยาว · ต้นทางพัง = 502", async () => {
    let ua = "";
    const ok = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      ua = new Headers(init?.headers).get("User-Agent") ?? "";
      return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "Content-Type": "image/png" } });
    }) as typeof fetch;
    const r = await fetchTile({ z: 15, x: 25000 + Math.floor(Math.random() * 1000), y: 15000 }, ok);
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("image/png");
    expect(r.headers.get("Cache-Control")).toContain("max-age=2592000");
    expect(ua).toContain("AaiixZArena");
    const bad = (async () => new Response("<html>", { headers: { "Content-Type": "text/html" } })) as typeof fetch;
    expect((await fetchTile({ z: 15, x: 26500 + Math.floor(Math.random() * 1000), y: 15001 }, bad)).status).toBe(502);
  });

  it("GET /api/map/tile ต้องล็อกอิน (ไม่เป็น proxy เปิด) · z ผิด = 422", async () => {
    expect((await SELF.fetch(`${ORIGIN}/api/map/tile/16/1/1.png`)).status).toBe(401);
    const a = await mkUser();
    const h = await auth(a);
    expect((await SELF.fetch(`${ORIGIN}/api/map/tile/25/1/1.png`, { headers: h })).status).toBe(422);
  });
});

describe("สิทธิ์ตำแหน่ง", () => {
  it("Permissions-Policy: geolocation=(self) (ขอสิทธิ์ตอนกดในเว็บเราเท่านั้น)", async () => {
    expect(BASE_HEADERS["Permissions-Policy"]).toContain("geolocation=(self)");
    expect(BASE_HEADERS["Permissions-Policy"]).not.toContain("geolocation=()");
  });
});
