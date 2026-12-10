/**
 * #kool-stop-answer: กด "หยุดตอบ" → ตัดสตรีม AI ทันที · คิดค่า token ที่ใช้ไปแล้ว · ไม่บันทึกเป็นคำตอบเต็ม (ไม่อ่านต่อ/ไม่จำ)
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { streamBrain } from "../src/server/ai/brain";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as S from "../src/server/services/support";
import { mkUser } from "./helpers";

const mockEnv = () => ({ ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1", AI_ADMIN_MONTHLY_USD: "30" }) as Env;
const ev = (o: unknown) => `event: x\ndata: ${JSON.stringify(o)}\n\n`;

describe("streamBrain + AbortSignal", () => {
  it("หยุดกลางสตรีม → คืนส่วนที่ได้ stop=aborted · ยกเลิกการอ่าน (ไม่รอจนจบ) · usage ขาเข้าจาก message_start", async () => {
    const enc = new TextEncoder();
    let cancelled = false;
    let pull = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        pull++;
        if (pull === 1) c.enqueue(enc.encode(ev({ type: "message_start", message: { usage: { input_tokens: 500, output_tokens: 1 } } })));
        else if (pull < 4) c.enqueue(enc.encode(ev({ type: "content_block_delta", delta: { type: "text_delta", text: "ส่วนหนึ่ง " } })));
        else return new Promise(() => {}); // ค้างแบบโมเดลกำลังคิด → ต้องถูกยกเลิก ไม่ใช่รอ
      },
      cancel() {
        cancelled = true;
      },
    });
    const ac = new AbortController();
    let got = "";
    let seenSignal: AbortSignal | undefined;
    const f = (async (_u: string, init: RequestInit) => ((seenSignal = init.signal ?? undefined), new Response(body, { status: 200 }))) as unknown as typeof fetch;
    const p = streamBrain("k", {}, (t) => {
      got += t;
      if (got.length > 15) setTimeout(() => ac.abort(), 0);
    }, f, undefined, ac.signal);
    const r = await p;
    expect(seenSignal).toBe(ac.signal); // ส่งต่อให้ fetch → ปิดการเชื่อมต่อกับ Anthropic
    expect(r.stop).toBe("aborted");
    expect(r.text).toBe("ส่วนหนึ่ง ส่วนหนึ่ง ");
    expect(r.usage.input_tokens).toBe(500);
    expect(r.usage.output_tokens).toBeGreaterThan(1);
    expect(cancelled).toBe(true);
  });
  it("หยุดก่อนได้ response → ไม่ throw · stop=aborted", async () => {
    const ac = new AbortController();
    const f = ((_u: string, init: RequestInit) =>
      new Promise((_r, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))))) as unknown as typeof fetch;
    const p = streamBrain("k", {}, () => {}, f, undefined, ac.signal);
    ac.abort();
    expect((await p).stop).toBe("aborted");
  });
  it("ไม่หยุด = เหมือนเดิม (end_turn)", async () => {
    const sse = ev({ type: "content_block_delta", delta: { type: "text_delta", text: "<happy>ครบ" } }) + ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } });
    const r = await streamBrain("k", {}, () => {}, (async () => new Response(sse)) as unknown as typeof fetch, undefined, new AbortController().signal);
    expect(r).toMatchObject({ text: "<happy>ครบ", stop: "end_turn" });
  });
});

describe("askSupport: หยุดตอบ", () => {
  it("หยุดกลางคำตอบ → event stopped · ไม่มี done · ไม่บันทึกคำตอบ AI · นับค่าใช้จ่ายที่ใช้ไปแล้ว", async () => {
    const uid = await mkUser();
    const ctx = makeCtx(mockEnv(), uid);
    await S.ackNotice(ctx);
    const before = await S.monthSpend(env.DB, Date.now());
    const ac = new AbortController();
    const evs: S.AskEvent[] = [];
    await S.askSupport(ctx, { text: "เล่ายาว ๆ หน่อย", lang: "th" }, (e) => {
      evs.push(e);
      if (evs.filter((x) => x.t === "delta").length === 3) ac.abort();
    }, ac.signal);
    expect(evs.at(-1)).toEqual({ t: "stopped" });
    expect(evs.some((x) => x.t === "done")).toBe(false);
    expect(evs.filter((x) => x.t === "delta").length).toBeLessThan(6); // หยุดจริง ไม่อ่านต่อจนจบ (~70 ชิ้น)
    const msgs = await env.DB.prepare("SELECT m.role FROM support_messages m JOIN support_threads t ON t.id = m.thread_id WHERE t.user_id = ? ORDER BY m.created_at").bind(uid).all<{ role: string }>();
    expect(msgs.results.map((m) => m.role)).toEqual(["user"]); // คำถามอยู่ · คำตอบครึ่งเดียวไม่นับ
    const after = await S.monthSpend(env.DB, Date.now());
    expect(after.requests).toBe(before.requests + 1);
    expect(after.cost_micro).toBeGreaterThan(before.cost_micro);
  });
  it("ไม่หยุด → คำตอบยาวครบ + บันทึก", async () => {
    const uid = await mkUser();
    const ctx = makeCtx(mockEnv(), uid);
    await S.ackNotice(ctx);
    const evs: S.AskEvent[] = [];
    await S.askSupport(ctx, { text: "เล่ายาว ๆ หน่อย", lang: "th" }, (e) => evs.push(e), new AbortController().signal);
    const done = evs.find((x) => x.t === "done") as Extract<S.AskEvent, { t: "done" }>;
    expect(done.message?.role).toBe("ai");
    expect(done.message?.content.length).toBeGreaterThan(200);
  });
});
