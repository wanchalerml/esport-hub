/** #esport-p1: สติกเกอร์ฟรี static, รูปแนบสำรองไม่ใช้ R2, ลิงก์เชิญ, รายชื่อ DM, ข้อมูลห้อง, ตัวนับคำขอ */
import { stripBase } from "@/lib/base-path";
import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { handleApi } from "../src/server/router";
import { blockUser } from "../src/server/services/blocks";
import { invitePreview, listContacts, roomInfo, usageReport } from "../src/server/services/directory";
import { startDm } from "../src/server/services/dm";
import { updateMyProfile } from "../src/server/services/profiles";
import { listStickerPacks } from "../src/server/services/stickers";
import * as S from "../src/server/services/servers";
import { _resetUsageState, countRequest, flushUsage, utcDay } from "../src/server/usage";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });
const noR2: Env = { ...env, MEDIA: undefined };

async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}

async function serverWith(...extra: string[]) {
  const owner = await mkUser();
  const server = await S.createServer(ctxOf(owner), { name: "P1 test", country_zone: "th", is_discoverable: true });
  for (const u of extra) await S.joinDiscoverableServer(ctxOf(u), server);
  const channel = (await S.listChannels(ctxOf(owner), server))[0].id;
  return { owner, server, channel, room: `channel:${channel}` };
}

afterEach(() => vi.restoreAllMocks());

describe("สติกเกอร์ฟรีชุดแรก (static ไม่ใช้ R2)", () => {
  it("แพ็ก starter เผยแพร่แล้ว 12 ชิ้น · URL เป็นไฟล์ static /stickers/...", async () => {
    const starter = (await listStickerPacks(ctxOf(null))).find((p) => p.slug === "starter")!;
    expect(starter.stickers.length).toBe(12);
    expect(starter.stickers[0].url).toBe("/chat/stickers/starter/gg.svg");
  });
  it("ส่งสติกเกอร์ starter ได้โดยไม่มี R2", async () => {
    const m = await mkUser();
    const { room } = await serverWith(m);
    const res = await handleApi(
      new Request(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", headers: await headers(m), body: JSON.stringify({ sticker_id: "stk-starter-gg" }) }),
      noR2,
    );
    expect(res!.status).toBe(201);
  });
});

describe("รูปแนบสำรอง (ไม่มี R2 → เก็บใน Durable Object)", () => {
  it("อัปโหลด ≤ 1 MB → แนบได้ · สมาชิกเปิดได้ · คนนอกไม่ได้ · > 1 MB → 413", async () => {
    const m = await mkUser();
    const outsider = await mkUser();
    const { owner, room } = await serverWith(m);
    const bytes = new Uint8Array([137, 80, 78, 71, 9, 9, 9]);
    const up = await handleApi(
      new Request(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, { method: "POST", headers: { ...(await headers(m)), "Content-Type": "image/png" }, body: bytes }),
      noR2,
    );
    expect(up!.status).toBe(201);
    const { key, url, storage } = (await up!.json()) as { key: string; url: string; storage: string };
    expect(storage).toBe("fallback");
    const send = await handleApi(
      new Request(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", headers: await headers(m), body: JSON.stringify({ attachments: [key] }) }),
      noR2,
    );
    expect(send!.status).toBe(201);
    const got = await handleApi(new Request(`${ORIGIN}${stripBase(url)}`, { headers: await headers(owner) }), noR2);
    expect(got!.status).toBe(200);
    expect(got!.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await got!.arrayBuffer())).toEqual(bytes);
    expect((await handleApi(new Request(`${ORIGIN}${stripBase(url)}`, { headers: await headers(outsider) }), noR2))!.status).toBe(404);
    const big = await handleApi(
      new Request(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, {
        method: "POST",
        headers: { ...(await headers(m)), "Content-Type": "image/jpeg" },
        body: new Uint8Array(1024 * 1024 + 1),
      }),
      noR2,
    );
    expect(big!.status).toBe(413);
  });
});

describe("ลิงก์เชิญ / รายชื่อ DM / ข้อมูลห้อง", () => {
  it("ตัวอย่างลิงก์เชิญ: ใช้ได้ = ชื่อเซิร์ฟเวอร์ · ยกเลิกแล้ว = not found", async () => {
    const { owner, server } = await serverWith();
    const c = await S.createInvite(ctxOf(owner), server);
    const viewer = await mkUser();
    expect((await invitePreview(ctxOf(viewer), c)).name).toBe("P1 test");
    expect((await SELF.fetch(`${ORIGIN}/api/invites/${c}`, { headers: await headers(viewer) })).status).toBe(200);
    await S.revokeInvite(ctxOf(owner), c);
    await expect(invitePreview(ctxOf(viewer), c)).rejects.toEqual(code("invite_invalid"));
  });

  it("รายชื่อ DM = คนเซิร์ฟเวอร์เดียวกัน · ไม่รวมคนที่บล็อก/บัญชีรอผู้ปกครอง", async () => {
    const a = await mkUser();
    const b = await mkUser();
    const blocked = await mkUser();
    const { owner, server } = await serverWith(a, b, blocked);
    const pending = await mkUser({ birth: birthForAge(15), zone: "vn" });
    await S.joinDiscoverableServer(ctxOf(pending), server);
    await updateMyProfile(ctxOf(pending), { country_zone: "th" }); // ย้ายเข้าไทย → รอผู้ปกครอง
    await blockUser(ctxOf(a), blocked);
    const ids = (await listContacts(ctxOf(a))).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([owner, b]));
    expect(ids).not.toContain(blocked);
    expect(ids).not.toContain(pending);
    expect(ids).not.toContain(a);
  });

  it("ข้อมูลห้อง: ชื่อห้อง/เซิร์ฟเวอร์/คนในห้อง · DM ชื่อเป็นอีกฝ่าย · คนนอกไม่ได้", async () => {
    const m = await mkUser({ name: "Mint" });
    const { owner, room } = await serverWith(m);
    const info = await roomInfo(ctxOf(owner), room);
    expect(info).toMatchObject({ kind: "channel", title: "#general", serverName: "P1 test", canModerate: true });
    expect(info.people.map((p) => p.id)).toEqual(expect.arrayContaining([owner, m]));
    expect((await roomInfo(ctxOf(m), room)).canModerate).toBe(false);
    const dm = await startDm(ctxOf(owner), m);
    expect((await roomInfo(ctxOf(owner), `dm:${dm}`)).title).toBe("Mint");
    await expect(roomInfo(ctxOf(await mkUser()), room)).rejects.toEqual(code("room_forbidden"));
  });
});

describe("ตัวนับคำขอรายวัน", () => {
  it("นับใน memory แล้วรวบเขียน D1 · หน้าแอดมินเห็น · คนทั่วไปไม่เห็น", async () => {
    _resetUsageState();
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) };
    const now = Date.now();
    for (let i = 0; i < 3; i++) countRequest(env, ctx, now);
    await Promise.all(waits);
    await flushUsage(env, "arena", now);
    const row = await env.DB.prepare("SELECT requests FROM usage_daily WHERE day = ? AND worker = 'arena'").bind(utcDay(now)).first<{ requests: number }>();
    expect(row!.requests).toBeGreaterThanOrEqual(3);
    const admin = await mkUser({ admin: true });
    const rep = await usageReport(ctxOf(admin));
    expect(rep.limit).toBe(100_000);
    expect(rep.selfToday).toBeGreaterThanOrEqual(3);
    expect(rep.account).toBeNull();
    await expect(usageReport(ctxOf(await mkUser()))).rejects.toEqual(code("forbidden"));
  });

  it("มี token analytics → รวมคำขอทั้งบัญชี (Worker ทุกตัว + Pages Functions ของ rrevx)", async () => {
    _resetUsageState();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        data: {
          viewer: {
            accounts: [
              {
                workersInvocationsAdaptive: [
                  { sum: { requests: 1200 }, dimensions: { scriptName: "aaiixz-arena" } },
                  { sum: { requests: 300 }, dimensions: { scriptName: "other" } },
                ],
                pagesFunctionsInvocationsAdaptiveGroups: [{ sum: { requests: 4500 } }],
              },
            ],
          },
        },
      }),
    );
    const admin = await mkUser({ admin: true });
    const rep = await usageReport(makeCtx({ ...env, CF_ANALYTICS_TOKEN: "t", CF_ACCOUNT_ID: "acc" }, admin));
    expect(rep.account).toMatchObject({ total: 6000, pagesFunctions: 4500 });
  });
});
