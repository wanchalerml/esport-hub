/**
 * #call-record (issue #280): บันทึกเสียงสาย 1:1 ไว้ในเครื่องคนอัดเท่านั้น
 * - รวมไมค์ + เสียงอีกฝั่งด้วย WebAudio → MediaRecorder · ไม่แตะ sender/receiver และไม่ต่อออกลำโพง (เสียงของสายเหมือนเดิม)
 * - ไม่มีคำขอเครือข่ายในไฟล์นี้ · ผลลัพธ์อยู่ในหน่วยความจำของหน้า จนผู้ใช้กดบันทึกหรือลบ
 */
import { isArenaApp } from "./arena-app";
import { pickMime } from "./rec-mime";

export const REC_MAX_MS = 60 * 60_000;
export const REC_WARN_MS = 60_000;
/** เก็บเป็นช่วงสั้น ๆ: เบราว์เซอร์ย้ายก้อนที่จบแล้วออกจากหน่วยความจำได้ และหน้าค้างกลางทาง = ก้อนก่อนหน้ายังครบ */
const SLICE_MS = 5000;
const BPS = 32_000;

/** เครื่องนี้อัดและบันทึกไฟล์ได้จริง · แอป Android ยังบันทึกไฟล์ blob ไม่ได้ (ต้องมีสะพานในแอป) = ซ่อนปุ่ม */
export function canRecordCall(): boolean {
  if (typeof window === "undefined" || isArenaApp(navigator.userAgent)) return false;
  return typeof AudioContext !== "undefined" && "createMediaStreamDestination" in AudioContext.prototype && !!pickMime();
}

export interface Recording {
  id: string;
  blob: Blob;
  url: string;
  ms: number;
  file: string;
  peer: string;
  saved: boolean;
}

/** ไฟล์ที่อัดได้ต่อเนื่องแม้ไมค์ถูกสลับกลางสาย · ใช้ครั้งเดียวต่อไฟล์ */
export class CallRecorder {
  private dest: MediaStreamAudioDestinationNode;
  private nodes = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private ms = 0;
  private since = 0;
  /** ctx สร้างในจังหวะแตะปุ่ม (Safari ต้องการ) */
  constructor(private ctx: AudioContext) {
    this.dest = ctx.createMediaStreamDestination();
  }
  /** เสียงที่ต้องอยู่ในไฟล์ตอนนี้ (ไมค์เรา + เสียงอีกฝั่ง) — เรียกซ้ำได้ ต่อเฉพาะที่เปลี่ยน · ปิดไมค์ = track เงียบเอง */
  sync(tracks: (MediaStreamTrack | undefined | null)[]) {
    const want = new Set(tracks.filter((t): t is MediaStreamTrack => !!t && t.readyState === "live"));
    for (const [t, n] of this.nodes)
      if (!want.has(t)) {
        n.disconnect();
        this.nodes.delete(t);
      }
    for (const t of want)
      if (!this.nodes.has(t)) {
        const n = this.ctx.createMediaStreamSource(new MediaStream([t]));
        n.connect(this.dest);
        this.nodes.set(t, n);
      }
    if (this.ctx.state !== "running") void this.ctx.resume().catch(() => {});
  }
  start(onError: () => void) {
    const mimeType = pickMime();
    const r = new MediaRecorder(this.dest.stream, { mimeType, audioBitsPerSecond: BPS });
    r.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    r.onerror = onError;
    r.start(SLICE_MS);
    this.rec = r;
    this.since = Date.now();
  }
  get elapsed(): number {
    return this.ms + (this.since ? Date.now() - this.since : 0);
  }
  /** หยุดชั่วคราว (สัญญาณของฝั่งใดฝั่งหนึ่งหลุด = สั่งหยุดไม่ถึงกัน จึงไม่อัด) */
  pause(on: boolean) {
    const r = this.rec;
    if (!r || (on ? r.state !== "recording" : r.state !== "paused")) return;
    if (on) r.pause();
    else r.resume();
    this.ms = this.elapsed;
    this.since = on ? 0 : Date.now();
  }
  async stop(): Promise<{ blob: Blob; ms: number } | null> {
    const r = this.rec;
    const ms = this.elapsed;
    this.since = 0;
    this.ms = ms;
    this.rec = null;
    // ตัดเสียงเข้าทันที ก่อนรอไฟล์ปิด
    for (const n of this.nodes.values()) n.disconnect();
    this.nodes.clear();
    if (r && r.state !== "inactive")
      await new Promise<void>((ok) => {
        const t = setTimeout(ok, 3000);
        r.onstop = () => (clearTimeout(t), ok());
        r.stop();
      });
    void this.ctx.close().catch(() => {});
    const blob = new Blob(this.chunks, { type: (r?.mimeType || "audio/webm").split(";")[0] });
    this.chunks = [];
    return blob.size ? { blob, ms } : null;
  }
}

const EXT: Record<string, string> = { "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg" };
const two = (n: number) => String(n).padStart(2, "0");
/** ชื่อไฟล์ = วันเวลา (ไม่ใส่ชื่ออีกฝั่ง) */
export function recFile(type: string, at: Date): string {
  return `AaiixZ-call-${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.${EXT[type] ?? "webm"}`;
}

// ───── ไฟล์ที่รอให้ผู้ใช้เลือก (อยู่ข้ามหน้าในแชท · CallHost วาดถาด) ─────
let list: Recording[] = [];
let recording = false;
const subs = new Set<() => void>();
const warn = (e: BeforeUnloadEvent) => e.preventDefault();
function emit(next: Recording[]) {
  list = next;
  guard();
  for (const f of [...subs]) f();
}
/** กำลังอัดหรือมีไฟล์ที่ยังไม่บันทึก = เตือนก่อนปิดหน้า */
function guard() {
  window.removeEventListener("beforeunload", warn);
  if (recording || list.some((r) => !r.saved)) window.addEventListener("beforeunload", warn);
}
export function setRecording(on: boolean) {
  recording = on;
  guard();
}
export const subscribeRecs = (fn: () => void) => (subs.add(fn), () => void subs.delete(fn));
export const getRecs = (): Recording[] => list;
export function addRec(r: { blob: Blob; ms: number }, peer: string) {
  emit([...list, { id: crypto.randomUUID(), ...r, url: URL.createObjectURL(r.blob), file: recFile(r.blob.type, new Date()), peer, saved: false }]);
}
export function markSaved(id: string) {
  emit(list.map((r) => (r.id === id ? { ...r, saved: true } : r)));
}
export function dropRec(id: string) {
  const r = list.find((x) => x.id === id);
  if (r) URL.revokeObjectURL(r.url);
  emit(list.filter((x) => x.id !== id));
}
