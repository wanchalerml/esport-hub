/**
 * เลือกเสียงออกของสาย (#esport-call-speaker) — ลำโพง / ลำโพงหู / หูฟังบลูทูธ-สาย
 *
 * เว็บสลับเสียงออกได้เท่าที่เบราว์เซอร์ยอม (บอกตามจริง ไม่แกล้งทำว่าสลับได้):
 * - `HTMLMediaElement.setSinkId` (Chrome/Edge คอม · Chrome Android ใหม่ ๆ · Firefox 116+) = ส่งเสียงไปอุปกรณ์ที่เลือก
 *   สลับ "ลำโพง ↔ ลำโพงหู" ได้จริงเฉพาะเครื่องที่แจ้งอุปกรณ์ทั้งสองตัวใน enumerateDevices
 * - `navigator.mediaDevices.selectAudioOutput` (Firefox) = เบราว์เซอร์เปิดตัวเลือกอุปกรณ์ให้เอง
 * - ไม่มีทั้งสองอย่าง (iPhone/iPad Safari, เบราว์เซอร์ในแอป) = ปุ่มไม่หาย แต่เปิดคำแนะนำ (ศูนย์ควบคุม/AirPlay/เสียบหูฟัง)
 *
 * ทุก <audio>/<video> ที่เล่นเสียงสายต้องผ่าน attachOutput() เพื่อให้ตามอุปกรณ์ที่เลือก
 */

export type OutKind = "speaker" | "earpiece" | "bluetooth" | "wired" | "default" | "other";
export interface OutDevice {
  id: string;
  label: string;
  kind: OutKind;
}
/** sink = setSinkId ได้ · pick = เบราว์เซอร์มีตัวเลือกให้ (selectAudioOutput) · none = สลับจากเว็บไม่ได้ */
export type OutSupport = "sink" | "pick" | "none";

interface State {
  /** true = ลำโพง · false = ลำโพงหู/หูฟัง */
  speaker: boolean;
  /** อุปกรณ์ที่เลือก ("" = ค่าเริ่มต้นของเครื่อง) */
  deviceId: string;
}

type SinkEl = HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
type PickDevices = MediaDevices & { selectAudioOutput?: (o?: { deviceId?: string }) => Promise<MediaDeviceInfo> };

const NEXT_KEY = "arena:audio-next";
const els = new Set<SinkEl>();
const subs = new Set<() => void>();
let state: State = { speaker: false, deviceId: "" };

export function outputSupport(): OutSupport {
  if (typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype) return "sink";
  if (typeof navigator !== "undefined" && typeof (navigator.mediaDevices as PickDevices | undefined)?.selectAudioOutput === "function") return "pick";
  return "none";
}
export const isIos = () =>
  typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

/** จัดประเภทจากชื่ออุปกรณ์ (ชื่อจริงอ่านได้หลังอนุญาตไมค์แล้วเท่านั้น) */
export function classify(d: { deviceId: string; label: string }): OutKind {
  const l = d.label.toLowerCase();
  if (d.deviceId === "default" || d.deviceId === "") return "default";
  if (/bluetooth|airpods|buds|hands-?free|\bbt\b|a2dp|hfp/.test(l)) return "bluetooth";
  if (/earpiece|receiver|handset|หูโทรศัพท์|ลำโพงหู/.test(l)) return "earpiece";
  if (/headphone|headset|earphone|wired|usb|หูฟัง/.test(l)) return "wired";
  if (/speaker|ลำโพง/.test(l)) return "speaker";
  return "other";
}

export async function listOutputs(): Promise<OutDevice[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
  return all.filter((d) => d.kind === "audiooutput").map((d) => ({ id: d.deviceId, label: d.label, kind: classify(d) }));
}

/** อุปกรณ์ลำโพง/ลำโพงหูของเครื่อง — มีครบทั้งคู่ = สลับด้วยปุ่มเดียวได้จริง */
export function speakerPair(devs: OutDevice[]): { speaker: string; earpiece: string } | null {
  const sp = devs.find((d) => d.kind === "speaker");
  const ep = devs.find((d) => d.kind === "earpiece");
  return sp && ep ? { speaker: sp.id, earpiece: ep.id } : null;
}

function apply(el: SinkEl) {
  if (typeof el.setSinkId !== "function") return;
  if ((el as { sinkId?: string }).sinkId === state.deviceId) return;
  void el.setSinkId(state.deviceId).catch(() => {});
}
function emit() {
  for (const el of els) apply(el);
  for (const f of subs) f();
}

/** ผูก <audio>/<video> ของสายให้ตามอุปกรณ์ที่เลือก · คืนฟังก์ชันถอด */
export function attachOutput(el: HTMLMediaElement | null | undefined): () => void {
  if (!el) return () => {};
  els.add(el as SinkEl);
  apply(el as SinkEl);
  return () => els.delete(el as SinkEl);
}

export const outputState = () => state;
export function subscribeOutput(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}
export function setOutput(next: Partial<State>) {
  state = { ...state, ...next };
  emit();
}

/** หน้าจอสายเข้า (ก่อนเปิดห้อง) จำค่าที่ผู้ใช้เลือกไว้ให้สายที่กำลังจะรับ (อายุ 2 นาที) */
export function rememberNext(speaker: boolean) {
  try {
    sessionStorage.setItem(NEXT_KEY, JSON.stringify({ speaker, at: Date.now() }));
  } catch {
    // โหมดส่วนตัว
  }
}
function takeNext(): boolean | null {
  try {
    const raw = sessionStorage.getItem(NEXT_KEY);
    sessionStorage.removeItem(NEXT_KEY);
    const v = raw ? (JSON.parse(raw) as { speaker: boolean; at: number }) : null;
    return v && Date.now() - v.at < 120_000 ? v.speaker : null;
  } catch {
    return null;
  }
}

/**
 * เริ่มสายใหม่: ค่าเริ่มต้น โทรเสียง = ลำโพงหู · วิดีโอ = ลำโพง (หรือค่าที่เลือกไว้ตอนสายเข้า)
 * สลับได้จริงเฉพาะเครื่องที่มีคู่ลำโพง/ลำโพงหู — เครื่องอื่นปล่อยให้เครื่องเลือกเอง
 */
export async function startOutput(video: boolean): Promise<void> {
  const speaker = takeNext() ?? video;
  const pair = outputSupport() === "sink" ? speakerPair(await listOutputs()) : null;
  setOutput({ speaker, deviceId: pair ? (speaker ? pair.speaker : pair.earpiece) : "" });
}

/** Firefox: ให้เบราว์เซอร์เปิดตัวเลือกอุปกรณ์ (ต้องมาจากการแตะของผู้ใช้) */
export async function pickOutput(): Promise<OutDevice | null> {
  const md = navigator.mediaDevices as PickDevices;
  if (typeof md.selectAudioOutput !== "function") return null;
  try {
    const d = await md.selectAudioOutput();
    const out = { id: d.deviceId, label: d.label, kind: classify(d) };
    setOutput({ deviceId: out.id, speaker: out.kind === "speaker" });
    return out;
  } catch {
    return null;
  }
}
