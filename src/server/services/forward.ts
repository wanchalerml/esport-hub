/**
 * ส่งต่อข้อความ (#msg-forward · issue #206 PR A)
 * - อ่านต้นทางจาก Durable Object เอง ไม่เชื่อเนื้อหา/key จาก client · ผู้ส่งต่อต้องอ่านห้องต้นทางได้ตอนนี้
 * - คัดลอกเนื้อไฟล์เป็น key ใหม่ของผู้ส่งต่อในห้องปลายทาง → ต้นฉบับถูกลบ/หมดอายุไม่กระทบ · เปิดข้ามห้องด้วย key เดิมไม่ได้
 * - นับพื้นที่/เพดานต่อวันเหมือนอัปโหลดเอง · ล้มกลางทาง = ลบสำเนา + คืนตัวนับ · nonce เดิม = ไม่ส่งซ้ำ
 * - ไม่มีข้อมูลว่าใครส่งเดิม/มาจากห้องไหนในข้อความปลายทาง (มีแค่ป้าย forwarded)
 */
import { stripImage } from "@/lib/strip-image";
import { requireActive, requireRoom } from "../authz";
import type { Ctx } from "../ctx";
import { run } from "../db";
import { AppError, forbidden, invalid } from "../errors";
import { utcDay } from "../usage";
import type { ForwardSource } from "@/realtime/chat-room";
import { MAX_FALLBACK_BYTES, type Message } from "@/realtime/protocol";
import * as Files from "./files";
import { assertForwardContact } from "./contacts";
import { registerMediaToken } from "./media";

/** ส่งต่อได้สูงสุดกี่ห้องต่อครั้ง */
export const FORWARD_MAX_ROOMS = 5;

export interface ForwardTarget {
  room: string;
  nonce: string;
}
export type ForwardResult = { room: string; ok: true; id: string } | { room: string; ok: false; error: string };

const stubOf = (ctx: Ctx, room: string) => ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(room));
const NONCE_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** error จาก DO (Error ธรรมดาข้าม RPC) / AppError → รหัสสั้นให้ client แปลเป็นข้อความ */
function codeOf(e: unknown): string {
  if (e instanceof AppError) return e.code;
  const m = e instanceof Error ? e.message : "";
  return /^[a-z_]{3,40}$/.test(m) ? m : "forward_failed";
}

export async function forwardMessage(ctx: Ctx, input: { from: string; id: string; to: ForwardTarget[] }): Promise<{ results: ForwardResult[] }> {
  const uid = await requireActive(ctx);
  if (typeof input?.id !== "string" || !Array.isArray(input.to)) throw invalid("invalid_forward");
  const targets = input.to.filter((t, i, a) => t && typeof t.room === "string" && a.findIndex((x) => x?.room === t.room) === i);
  if (targets.length === 0 || targets.length > FORWARD_MAX_ROOMS) throw invalid("forward_rooms");
  if (targets.some((t) => typeof t.nonce !== "string" || !NONCE_RE.test(t.nonce))) throw invalid("invalid_nonce");

  const from = await requireRoom(ctx, String(input.from ?? ""));
  let src: ForwardSource;
  try {
    src = await stubOf(ctx, from.room).forwardSource(from.room, uid, input.id);
  } catch (e) {
    const c = codeOf(e);
    if (c === "file_expired") throw new AppError(c, 410);
    if (c === "room_forbidden") throw forbidden(c);
    throw new AppError(c === "message_deleted" || c === "not_forwardable" ? c : "forward_failed", 422);
  }
  // ไฟล์/รูปที่ผู้ส่งต่อเองยังเปิดไม่ได้ (ผู้เยาว์ + ผู้ส่งเป็นคนแปลกหน้า) = ส่งต่อไม่ได้
  if (src.items.length && !(await Files.mayReceiveFile(ctx, uid, src.author))) throw forbidden("file_hidden");
  // ตำแหน่ง = ส่งต่อได้เฉพาะของตัวเอง
  if (src.location && src.author !== uid) throw forbidden("location_not_yours");

  const results: ForwardResult[] = [];
  for (const t of targets) {
    try {
      results.push({ room: t.room, ok: true, id: (await forwardOne(ctx, uid, src, t)).id });
    } catch (e) {
      results.push({ room: t.room, ok: false, error: codeOf(e) });
    }
  }
  return { results };
}

async function forwardOne(ctx: Ctx, uid: string, src: ForwardSource, t: ForwardTarget): Promise<Message> {
  const a = await requireRoom(ctx, t.room);
  if (!a.canPost) throw forbidden(a.timeoutUntil ? "timed_out" : a.kind === "channel" ? "announcements_only" : "blocked");
  const dest = stubOf(ctx, a.room);
  const dup = await dest.messageByNonce(uid, t.nonce);
  if (dup) return dup;
  // #contact-card: ตรวจกติกาคอนแทคซ้ำในนามผู้ส่งต่อทุกครั้ง
  if (src.contact) await assertForwardContact(ctx, uid, src.contact);
  // รูป/ไฟล์จากห้อง 18+ ห้ามออกไปห้องที่ไม่ใช่ 18+
  if (src.nsfw && src.items.length && !a.nsfw) throw forbidden("nsfw_media");
  // ไฟล์ทั่วไป (ไม่ใช่เสียง) ตามสวิตช์แนบไฟล์ของห้อง · เสียงส่งได้ทุกห้องที่พิมพ์ได้ (เหมือน /api/files)
  if (src.items.some((i) => i.kind === "file" && !i.voice) && !(await Files.filesAllowedIn(ctx.db, a.kind, a.id))) throw forbidden("files_disabled");

  const keys: string[] = [];
  let blobBytes = 0; // รูปใน DO (นับพื้นที่รวม)
  let daily = 0; // ไฟล์ (นับพื้นที่รวม + เพดานต่อวัน)
  let dailyFiles = 0;
  try {
    const lim = Files.fileLimits(ctx.env);
    for (const it of src.items) {
      // #photo-multi: รูปเก่าที่ส่งก่อนมีตัวตัด EXIF → ตัดตอนคัดลอก
      if (it.kind === "att") it.data = stripImage(new Uint8Array(it.data))?.data.slice().buffer ?? it.data;
      const size = it.data.byteLength;
      if (!(await Files.storageHasRoom(ctx, size))) throw new AppError("storage_full", 507);
      const uuid = crypto.randomUUID();
      if (it.kind === "att") {
        const key = `att/${a.kind}/${a.id}/${uid}/${uuid}.${it.ext}`;
        if (ctx.env.MEDIA) await ctx.env.MEDIA.put(key, it.data, { httpMetadata: { contentType: it.type } });
        else {
          if (size > MAX_FALLBACK_BYTES) throw new AppError("file_too_large", 413);
          await dest.putBlob(a.room, key, it.type, it.data);
          keys.push(key);
          await Files.countStorage(ctx, size);
          blobBytes += size;
        }
        if (ctx.env.MEDIA) keys.push(key);
        await registerMediaToken(ctx, uuid, key, a.room, uid);
      } else {
        if (size > lim.maxBytes) throw new AppError("file_too_large", 413);
        if (!(await Files.reserveDaily(ctx, uid, size))) throw new AppError("file_daily_limit", 429);
        daily += size;
        dailyFiles++;
        const key = `file/${a.kind}/${a.id}/${uid}/${uuid}.${it.ext}`;
        keys.push(key);
        // เสียง: เก็บ dur/wave เดิม · ไม่คัดลอกผลถอดความ · ไม่นับ STT
        await dest.putFile(a.room, key, { author: uid, name: it.name, ext: it.ext, ttlMs: lim.ttlMs, voice: it.voice }, it.data);
      }
    }
    return await dest.sendMessage(
      a.room,
      uid,
      { nonce: t.nonce, content: src.content, attachments: keys, sticker_id: src.sticker_id, location: src.location },
      { forwarded: true, ...(src.contact ? { contact: src.contact } : {}) },
    );
  } catch (e) {
    // #msg-forward-fix1: DO อาจบันทึกแล้วแต่คำตอบ RPC หาย → มีข้อความ nonce นี้แล้ว = สำเร็จ ห้าม undo
    // (undo จะลบ media_tokens/คืนตัวนับ ทั้งที่ข้อความอ้างไฟล์อยู่ = รูปเปิดไม่ได้)
    const sent = await dest.messageByNonce(uid, t.nonce).catch(() => null);
    if (sent) return sent;
    await undo(ctx, uid, a.room, keys, { blobBytes, daily, dailyFiles }).catch(() => {});
    throw e;
  }
}

/** ล้มกลางทาง: ลบสำเนา (DO/R2) + คืนตัวนับพื้นที่รวมและเพดานต่อวัน → ไม่มีไฟล์กำพร้า ไม่นับพื้นที่ค้าง */
async function undo(ctx: Ctx, uid: string, room: string, keys: string[], counted: { blobBytes: number; daily: number; dailyFiles: number }) {
  if (!keys.length && !counted.daily) return;
  await stubOf(ctx, room).discardCopies(room, uid, keys);
  if (ctx.env.MEDIA) await Promise.all(keys.filter((k) => k.startsWith("att/")).map((k) => ctx.env.MEDIA!.delete(k)));
  await run(ctx.db, "DELETE FROM media_tokens WHERE r2_key IN (SELECT value FROM json_each(?))", JSON.stringify(keys.filter((k) => k.startsWith("att/"))));
  // putFile ยังไม่เสร็จแต่จองเพดานไว้แล้ว → คืนตามที่จองจริง (ไม่ใช่ตามที่ DO ลบได้)
  const storage = counted.blobBytes + counted.daily;
  if (storage) await run(ctx.db, "UPDATE file_storage SET bytes = max(0, bytes - ?), files = max(0, files - ?) WHERE id = 1", storage, counted.dailyFiles);
  if (counted.daily)
    await run(
      ctx.db,
      "UPDATE file_usage_daily SET bytes = max(0, bytes - ?), files = max(0, files - ?) WHERE day = ? AND user_id = ?",
      counted.daily,
      counted.dailyFiles,
      utcDay(ctx.now()),
      uid,
    );
}
