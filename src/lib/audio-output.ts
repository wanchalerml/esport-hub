/**
 * เลือกเสียงออกของสาย (#esport-call-speaker · #call-audio-output) — ลำโพง / หูฟังโทรศัพท์ / บลูทูธ / หูฟังมีสาย
 *
 * เว็บสลับเสียงออกได้เท่าที่เบราว์เซอร์ยอม — 4 ทาง (ตรวจจากซอร์ส/ข้อมูลเบราว์เซอร์ ไม่เดา · ดู docs/call-audio-output.md):
 * - "sink"    `HTMLMediaElement.setSinkId` (Chrome/Edge คอม 49+ · Firefox 116+ · Safari 18.4+) + รายการ audiooutput ≥2
 *             → ส่งเสียงทุก <audio>/<video> ของสายไปอุปกรณ์ที่เลือก
 * - "route"   Chrome/Samsung Internet บน Android: ไม่มี setSinkId (BCD chrome_android = false) และรายการ audiooutput มีแค่ "default"
 *             แต่ Chromium แจ้งไมค์แบบ "อุปกรณ์สื่อสาร" (Speakerphone / Headset earpiece / Wired headset / Bluetooth headset / USB audio)
 *             และการเปิดไมค์ตัวไหน = สลับเสียงเข้า+ออกของสายไปทางนั้น (media/audio/android/audio_manager_android.cc:
 *             "this selection switches the device used for all input and output streams with communication usage set")
 *             → เปลี่ยนไมค์ของสาย (replaceTrack) = สลับลำโพง ↔ หูฟังโทรศัพท์ ↔ บลูทูธ
 * - iPhone/iPad: เปิดไมค์อยู่ = Safari ใช้ PlayAndRecord + DefaultToSpeaker → ออกลำโพงเอง หรือหูฟังที่ต่ออยู่ (WebKit AudioSessionIOS.mm)
 *             ห้ามตั้ง audioSession.type = "playback" ระหว่างสาย: เป็นหมวดที่ไม่มีไมค์ = ไมค์ดับ (#call-out-default)
 *             สลับเองได้เฉพาะรุ่นที่มี setSinkId + แจ้งหลายอุปกรณ์ และต้องมาจากการแตะ → ตอนเริ่มสายไม่สั่ง แค่บอกทางที่ระบบใช้
 * - "pick"    Firefox selectAudioOutput: เบราว์เซอร์เปิดตัวเลือกอุปกรณ์เอง
 * ทำไม่ได้ทุกทาง = ซ่อนปุ่ม (ไม่มีแผ่นทางตัน)
 *
 * ทุก <audio>/<video> ที่เล่นเสียงสายต้องผ่าน attachOutput() · ไมค์ของสายต้องผ่าน registerMic() (ทาง route)
 */
import { audioConstraints } from "./call-quality";
import { classify, extOf, pickStart, privateOf, routeKind, speakerPair, type OutDevice, type OutKind } from "./audio-choice";

export { classify, pickStart, privateOf, routeKind, speakerPair };
export type { OutDevice, OutKind };

export type OutSupport = "sink" | "route" | "pick" | "none";

interface State {
  /** true = ลำโพง · false = หูฟังโทรศัพท์/หูฟัง */
  speaker: boolean;
  /** อุปกรณ์ที่เลือก ("" = ค่าเริ่มต้นของเครื่อง) — sink: id เสียงออก · route: id ไมค์สื่อสาร */
  deviceId: string;
  /** ทางที่ใช้อยู่ */
  via: OutSupport;
  /** ชนิดเสียงออกที่รู้แน่ (null = ไม่รู้ เช่น ค่าเริ่มของเครื่อง) — #call-native-state ส่ง earpiece ให้แอป */
  kind?: OutKind | null;
}
export interface Mic {
  track: () => MediaStreamTrack | undefined;
  swap: (t: MediaStreamTrack) => Promise<void>;
}

type SinkEl = HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
type PickDevices = MediaDevices & { selectAudioOutput?: (o?: { deviceId?: string }) => Promise<MediaDeviceInfo> };

const NEXT_KEY = "arena:audio-next";
const PREF_KEY = "arena:audio-out";
const els = new Set<SinkEl>();
const subs = new Set<() => void>();
let state: State = { speaker: false, deviceId: "", via: "none" };
let mic: Mic | null = null;
let callVideo = false;
/** ผู้ใช้เลือกเองในสายนี้ (หูฟังที่ต่อหลุด = กลับทางนี้ ไม่ใช่ลำโพงเสมอ) */
let picked: OutKind | null = null;
let busy: Promise<unknown> = Promise.resolve();

export const isIos = () =>
  typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
const hasSink = () => typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
const canPick = () => typeof navigator !== "undefined" && typeof (navigator.mediaDevices as PickDevices | undefined)?.selectAudioOutput === "function";

/** ทางที่เบราว์เซอร์นี้น่าจะสลับได้ (ก่อนรู้รายการอุปกรณ์จริง) — ใช้ตัดสินหน้าจอสายเข้า */
export function outputSupport(): OutSupport {
  if (isAndroid()) return "route";
  if (hasSink()) return "sink";
  if (canPick()) return "pick";
  return "none";
}

async function devices(): Promise<MediaDeviceInfo[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return [];
  return navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
}

/** ตัวเลือกเสียงออกที่ใช้ได้จริงตอนนี้ + ทางที่ใช้ (≥2 ตัวเลือกเท่านั้นถึงนับว่าสลับได้) */
export async function listChoices(): Promise<{ via: OutSupport; devs: OutDevice[] }> {
  const all = await devices();
  if (hasSink()) {
    const outs = all.filter((d) => d.kind === "audiooutput").map((d) => ({ id: d.deviceId, label: d.label, kind: classify(d) }));
    if (outs.filter((d) => d.kind !== "default").length >= 2) return { via: "sink", devs: outs };
  }
  if (isAndroid() && mic) {
    const seen = new Set<OutKind>();
    const devs: OutDevice[] = [];
    for (const d of all) {
      const k = d.kind === "audioinput" ? routeKind(d.label) : null;
      if (!k || seen.has(k)) continue;
      seen.add(k);
      devs.push({ id: d.deviceId, label: d.label, kind: k });
    }
    if (devs.length >= 2) return { via: "route", devs };
  }
  if (canPick()) return { via: "pick", devs: [] };
  return { via: "none", devs: [] };
}

function apply(el: SinkEl) {
  if (typeof el.setSinkId !== "function") return;
  const id = state.via === "sink" ? state.deviceId : "";
  if (((el as { sinkId?: string }).sinkId ?? "") === id) return;
  void el.setSinkId(id).catch(() => {
    // เบราว์เซอร์ไม่ยอมสลับ (เช่น iPhone ต้องมาจากการแตะ · อุปกรณ์หลุด) = เสียงยังออกตามเครื่อง → ป้ายต้องไม่บอกทางที่ไม่ได้ใช้
    if (!id || state.via !== "sink" || state.deviceId !== id || !els.has(el)) return;
    state = { ...state, deviceId: "", speaker: false, kind: null };
    for (const f of subs) f();
    if (isIos()) void iosKind().then((k) => k && state.kind === null && !state.deviceId && setIos(k));
  });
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

/** ผูกไมค์ของสาย (ทาง route ต้องเปลี่ยนไมค์) · swap = ใส่แทร็กใหม่แทนในสาย (replaceTrack) · คืนฟังก์ชันถอด */
export function registerMic(m: Mic): () => void {
  mic = m;
  emit();
  return () => {
    if (mic !== m) return;
    mic = null;
    picked = null;
    if (state.via === "route" || isIos()) state = { ...state, via: "none", deviceId: "", kind: null };
    emit();
  };
}

export const outputState = () => state;
/** เสียงออกหูฟังแนบหู (ไม่ใช่ลำโพง/บลูทูธ/หูฟังสาย) · ไม่รู้แน่ = null */
export function outputEarpiece(): boolean | null {
  const k = state.kind;
  if (k === "earpiece") return true;
  return k === "speaker" || k === "bluetooth" || k === "wired" ? false : null;
}
export function subscribeOutput(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

function savePref(kind: OutKind) {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? "{}") as Record<string, OutKind>;
    p[callVideo ? "video" : "voice"] = kind;
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    // โหมดส่วนตัว/ปิดที่เก็บ
  }
}
function loadPref(video: boolean): OutKind | null {
  try {
    return (JSON.parse(localStorage.getItem(PREF_KEY) ?? "{}") as Record<string, OutKind>)[video ? "video" : "voice"] ?? null;
  } catch {
    return null;
  }
}

async function swapMic(inputId: string) {
  const m = mic;
  if (!m) throw new Error("no_mic");
  const old = m.track();
  const t = (await navigator.mediaDevices.getUserMedia({ audio: { ...audioConstraints(), deviceId: { exact: inputId } } })).getAudioTracks()[0];
  if (!t) throw new Error("no_track");
  // เครื่องเปิดไมค์ใหม่ช้า: ระหว่างรอสายจบ/เปลี่ยนสายไปแล้ว = ปิดไมค์ใหม่ทิ้ง (เดิมค้างเปิด หรือหลุดเข้าสายถัดไป)
  try {
    if (mic !== m) throw new Error("stale");
    t.enabled = m.track()?.enabled ?? true; // ผู้ใช้อาจกดปิดไมค์ระหว่างรอ
    await m.swap(t);
    if (mic !== m) throw new Error("stale");
  } catch (e) {
    t.stop();
    throw e;
  }
  if (old && old !== t) old.stop();
}

/** iPhone: ทางที่ระบบเลือกเอง — มีหูฟังต่ออยู่ = หูฟัง (รู้จากไมค์ที่ใช้) · มีแต่ไมค์ในเครื่อง = ลำโพง · แยกไม่ได้ = null */
async function iosKind(): Promise<OutKind | null> {
  const ext = (l: string) => {
    const k = classify({ deviceId: "x", label: l });
    return k === "bluetooth" || k === "wired" ? k : null;
  };
  const used = ext(mic?.track()?.label ?? "");
  if (used) return used;
  const ins = (await devices()).filter((d) => d.kind === "audioinput");
  return ins.some((d) => ext(d.label)) || ins.filter((d) => d.deviceId !== "default").length > 1 ? null : "speaker";
}
function setIos(kind: OutKind | null, via = state.via) {
  state = { via, deviceId: "", speaker: kind === "speaker", kind };
  for (const f of subs) f();
}

/** เลือกอุปกรณ์ (จากรายการ/ปุ่มสลับ) · save = ผู้ใช้เลือกเอง → จำ · คืน false = สลับไม่สำเร็จ */
export function chooseOutput(d: OutDevice, via: OutSupport, save = true): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    if (via === "sink") {
      state = { via, deviceId: d.kind === "default" ? "" : d.id, speaker: d.kind === "speaker", kind: d.kind };
    } else if (via === "route") {
      if (!(state.via === "route" && state.deviceId === d.id)) await swapMic(d.id);
      state = { via, deviceId: d.id, speaker: d.kind === "speaker", kind: d.kind };
    } else return false;
    if (save) {
      savePref(d.kind);
      picked = d.kind;
    }
    emit();
    return true;
  };
  const p = busy.then(run, run).catch(() => false);
  busy = p;
  return p;
}

/** หน้าจอสายเข้า (ก่อนเปิดห้อง) จำค่าที่ผู้ใช้เลือกไว้ให้สายที่กำลังจะรับ (อายุ 2 นาที) · id = สายนั้นเท่านั้น (callId · โทรกลุ่ม = ห้อง) ไม่หลุดไปสายอื่น */
export function rememberNext(speaker: boolean, id: string) {
  try {
    sessionStorage.setItem(NEXT_KEY, JSON.stringify({ speaker, id, at: Date.now() }));
  } catch {
    // โหมดส่วนตัว
  }
}
/** ค่าที่เลือกไว้ของสายนี้ · จอสายเข้าขึ้นซ้ำ (หน้าแอป → ห้อง) ต้องตรงกัน · เป็นของสายอื่น/หมดอายุ = ลบทิ้ง */
export function peekNext(id: string): boolean | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(NEXT_KEY) ?? "null") as { speaker: boolean; id: string; at: number } | null;
    if (v && v.id === id && Date.now() - v.at < 120_000) return v.speaker;
    sessionStorage.removeItem(NEXT_KEY);
  } catch {
    // โหมดส่วนตัว
  }
  return null;
}
function takeNext(id: string | null): boolean | null {
  const v = peekNext(id ?? "");
  try {
    sessionStorage.removeItem(NEXT_KEY);
  } catch {
    // โหมดส่วนตัว
  }
  return v;
}
/** หูฟังที่ต่ออยู่ตอนจอสายเข้า (ยังไม่เปิดไมค์) · เบราว์เซอร์ไม่บอกชื่ออุปกรณ์ = null */
export async function ringHeadset(): Promise<OutKind | null> {
  const all = await devices();
  const outs = all.filter((d) => d.kind === "audiooutput").map((d) => ({ id: d.deviceId, label: d.label, kind: classify(d) }));
  const ins = isAndroid() ? all.filter((d) => d.kind === "audioinput").map((d) => ({ id: d.deviceId, label: d.label, kind: routeKind(d.label) ?? ("other" as const) })) : [];
  return extOf([...outs, ...ins])?.kind ?? null;
}

/**
 * เริ่มสายใหม่ (เรียกหลังได้ไมค์ + registerMic แล้ว — ชื่ออุปกรณ์อ่านได้หลังอนุญาต)
 * ค่าเริ่ม = ลำโพงทุกสาย ยกเว้นต่อหูฟังอยู่หรือเลือกไว้ตอนสายเข้า (#call-out-default) · incoming = สายเข้าที่กำลังรับ (callId · โทรกลุ่ม = ห้อง) · โทรออก = null ไม่ใช้ค่าที่ค้างจากสายอื่น
 */
export async function startOutput(video: boolean, incoming: string | null = null): Promise<void> {
  callVideo = video;
  const m = mic;
  const next = takeNext(incoming);
  const { via, devs } = await listChoices();
  const d = pickStart(devs, next, loadPref(video));
  picked = next === null ? null : (d?.kind ?? null);
  state = { via, deviceId: "", speaker: via === "none" && video, kind: null };
  emit();
  if (isIos() && m && !(via === "sink" && next !== null)) {
    const kind = await iosKind();
    if (mic === m && !state.deviceId) setIos(kind, via);
    return;
  }
  if (!d || (via !== "sink" && via !== "route")) return;
  if ((await chooseOutput(d, via, false)) || via !== "route") return;
  // เครื่องที่เปิดไมค์ตัวที่สองไม่ทัน: ลองอีกครั้งเดียว · ผู้ใช้สลับเอง/สายจบระหว่างรอ = ไม่ทับ
  await new Promise((r) => setTimeout(r, 1200));
  if (m && mic === m && !state.deviceId) await chooseOutput(d, via, false);
}

/** อุปกรณ์เปลี่ยน (เสียบ/ถอดหูฟัง, ต่อบลูทูธ): หูฟังตัวใหม่ = ย้ายไปใช้ (แบบโทรศัพท์) · ตัวที่ใช้อยู่หายไป = กลับค่าเริ่ม */
export async function onDevicesChanged(prev: OutDevice[], next: { via: OutSupport; devs: OutDevice[] }): Promise<void> {
  const { via, devs } = next;
  if (isIos() && mic && !state.deviceId) return setIos(await iosKind()); // iPhone ย้ายไปหูฟังที่ต่อใหม่เอง
  if (via !== "sink" && via !== "route") return;
  const added = devs.find((d) => (d.kind === "bluetooth" || d.kind === "wired") && !prev.some((p) => p.id === d.id));
  if (added && prev.length) {
    await chooseOutput(added, via, false);
    return;
  }
  if (state.deviceId && !devs.some((d) => d.id === state.deviceId)) {
    const d = (picked === "earpiece" ? devs.find((x) => x.kind === "earpiece") : undefined) ?? pickStart(devs, null, loadPref(callVideo));
    if (d) await chooseOutput(d, via, false);
  }
}

/** Firefox: ให้เบราว์เซอร์เปิดตัวเลือกอุปกรณ์ (ต้องมาจากการแตะของผู้ใช้) */
export async function pickOutput(): Promise<OutDevice | null> {
  const md = navigator.mediaDevices as PickDevices;
  if (typeof md.selectAudioOutput !== "function") return null;
  try {
    const d = await md.selectAudioOutput();
    const out = { id: d.deviceId, label: d.label, kind: classify(d) };
    state = { via: "sink", deviceId: out.id, speaker: out.kind === "speaker", kind: out.kind };
    savePref(out.kind);
    emit();
    return out;
  } catch {
    return null;
  }
}
