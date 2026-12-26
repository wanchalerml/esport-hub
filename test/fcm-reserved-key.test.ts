/** #call-fcm-reserved-key (Kelvin 26 ธ.ค. · ปิดแอปแล้วสายไม่ดัง): key สงวนของ FCM ใน data → 400 INVALID_ARGUMENT · กันก่อนส่ง + log เฉพาะชื่อ field/key */
import { describe, expect, it, vi } from "vitest";
import { fcmReservedKeys, safeFcmDetail, sendFcmDetailed, type ServiceAccount } from "../src/server/push/fcm";

const SA: ServiceAccount = { project_id: "arena-test", client_email: "x@arena-test.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----", token_uri: "" };
const TOKEN = `dev:APA91b${"y".repeat(140)}`;

describe("#call-fcm-reserved-key", () => {
  it("fcmReservedKeys: from · message_type · ขึ้นต้น google/gcm = สงวน · key ที่เราใช้ = ไม่สงวน", () => {
    expect(fcmReservedKeys({ from: "x", message_type: "x", "google.c.a": "x", "gcm.notification.title": "x", gcmFoo: "x", t: "call" })).toEqual(["from", "message_type", "google.c.a", "gcm.notification.title", "gcmFoo"]);
    const ours = ["t", "title", "body", "url", "tag", "hidden", "callId", "room", "caller", "kind", "exp", "answer", "decline", "reason", "ended", "mid", "badge", "test"];
    expect(fcmReservedKeys(Object.fromEntries(ours.map((k) => [k, "1"])))).toEqual([]);
  });

  it("sendFcmDetailed: data มี key สงวน = ไม่ยิง Google · code RESERVED_KEY + ชื่อ key", async () => {
    const f = vi.fn<typeof fetch>();
    const out = await sendFcmDetailed(f, SA, "ya29.x", TOKEN, { data: { t: "call", from: "{}" }, ttl: 45 });
    expect(f).not.toHaveBeenCalled();
    expect(out).toEqual({ result: "error", code: "RESERVED_KEY", detail: "key=from" });
  });

  it("INVALID_ARGUMENT ที่ไม่ใช่ token: บอกชื่อ field/key ที่ Google ชี้ · ไม่ลบ token · ไม่มี token/ข้อความเต็มใน detail", async () => {
    const reply = (error: object) => vi.fn<typeof fetch>(async () => Response.json({ error }, { status: 400 }));
    const a = await sendFcmDetailed(
      reply({ status: "INVALID_ARGUMENT", message: `Invalid value at 'message.data[0].value' token ${TOKEN} secret text`, details: [{ "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations: [{ field: "message.data[0].value", description: `bad ${TOKEN}` }] }] }),
      SA, "ya29.x", TOKEN, { data: { t: "message" }, ttl: 60 },
    );
    expect(a).toEqual({ result: "error", http: 400, code: "INVALID_ARGUMENT", detail: "message.data[0].value" });
    const b = await sendFcmDetailed(reply({ status: "INVALID_ARGUMENT", message: "Invalid data payload key: from" }), SA, "ya29.x", TOKEN, { data: { t: "message" }, ttl: 60 });
    expect(b).toEqual({ result: "error", http: 400, code: "INVALID_ARGUMENT", detail: "key=from" });
    // ข้อความที่ไม่มีชื่อ field = ไม่มี detail (ไม่ส่งข้อความดิบ)
    const c = await sendFcmDetailed(reply({ status: "INVALID_ARGUMENT", message: `something ${TOKEN}` }), SA, "ya29.x", TOKEN, { data: { t: "message" }, ttl: 60 });
    expect(c).toEqual({ result: "error", http: 400, code: "INVALID_ARGUMENT" });
    for (const o of [a, b, c]) expect(JSON.stringify(o)).not.toContain("APA91b");
    // token ผิด = gone เหมือนเดิม
    const d = await sendFcmDetailed(reply({ status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" }), SA, "ya29.x", TOKEN, { data: { t: "message" }, ttl: 60 });
    expect(d.result).toBe("gone");
  });

  it("safeFcmDetail: ชื่อ field แปลก/ยาว (อาจมีข้อมูล) = ทิ้ง · ไม่เกิน 3 ชื่อ", () => {
    expect(safeFcmDetail({ details: [{ fieldViolations: [{ field: "message.data" }, { field: "bad field with spaces" }, { field: "x".repeat(200) }] }] })).toBe("message.data");
    expect(safeFcmDetail({ details: [{ fieldViolations: ["a", "b", "c", "d"].map((field) => ({ field })) }] })).toBe("a,b,c");
    expect(safeFcmDetail(undefined)).toBeUndefined();
  });
});
