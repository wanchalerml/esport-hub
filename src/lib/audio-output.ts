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
 * - "session" iPhone/iPad Safari 16.4+: navigator.audioSession.type — "play-and-record" (หูฟังโทรศัพท์) ↔ "playback" (ลำโพง)
 *             ตรวจตัวเองทุกครั้ง: ไมค์ต้องยังทำงานหลังสลับ ไม่งั้นย้อนกลับ + ปิดทางนี้ในเครื่องนั้น (จำไว้)
 * - "pick"    Firefox selectAudioOutput: เบราว์เซอร์เปิดตัวเลือกอุปกรณ์เอง
 * ทำไม่ได้ทุกทาง = ซ่อนปุ่ม (ไม่มีแผ่นทางตัน)
 *
 * ทุก <audio>/<video> ที่เล่นเสียงสายต้องผ่าน attachOutput() · ไมค์ของสายต้องผ่าน registerMic() (ทาง route/session)
 */
import { audioConstraints } from "./call-quality";
import { classify, pickStart, privateOf, routeKind, speakerPair, type OutDevice, type OutKind } from "./audio-choice";

export { classify, pickStart, privateOf, routeKind, speakerPair };
export type { OutDevice, OutKind };

export type OutSupport = "sink" | "route" | "session" | "pick" | "none";

interface State {
  /** true = ลำโพง · false = หูฟังโทรศัพท์/หูฟัง */
  speaker: boolean;
  /** อุปกรณ์ที่เลือก ("" = ค่าเริ่มต้นของเครื่อง) — sink: id เสียงออก · route: id ไมค์สื่อสาร · session: "ios:speaker"/"ios:earpiece" */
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
type AudioSessionNav = Navigator & { audioSession?: { type: string } };

const NEXT_KEY = "arena:audio-next";
const PREF_KEY = "arena:audio-out";
const IOS_OFF_KEY = "arena:audio-session-off";
const els = new Set<SinkEl>();
const subs = new Set<() => void>();
let state: State = { speaker: false, deviceId: "", via: "none" };
let mic: Mic | null = null;
let callVideo = false;
let busy: Promise<unknown> = Promise.resolve();

export const isIos = () =>
  typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
const hasSink = () => typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
const canPick = () => typeof navigator !== "undefined" && typeof (navigator.mediaDevices as PickDevices | undefined)?.selectAudioOutput === "function";
function sessionOk() {
  if (!isIos() || !(navigator as AudioSessionNav).audioSession) return false;
  try {
    return localStorage.getItem(IOS_OFF_KEY) !== "1";
  } catch {
    return true;
  }
}

/** ทางที่เบราว์เซอร์นี้น่าจะสลับได้ (ก่อนรู้รายการอุปกรณ์จริง) — ใช้ตัดสินหน้าจอสายเข้า */
export function outputSupport(): OutSupport {
  if (isAndroid()) return "route";
  if (sessionOk()) return "session";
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
  if (sessionOk() && mic) {
    return {
      via: "session",
      devs: [
        { id: "ios:speaker", label: "", kind: "speaker" },
        { id: "ios:earpiece", label: "", kind: "earpiece" },
      ],
    };
  }
  if (canPick()) return { via: "pick", devs: [] };
  return { via: "none", devs: [] };
}

function apply(el: SinkEl) {
  if (typeof el.setSinkId !== "function") return;
  const id = state.via === "sink" ? state.deviceId : "";
  if (((el as { sinkId?: string }).sinkId ?? "") === id) return;
  void el.setSinkId(id).catch(() => {});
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

/** ผูกไมค์ของสาย (ทาง route/session ต้องเปลี่ยนไมค์) · swap = ใส่แทร็กใหม่แทนในสาย (replaceTrack) · คืนฟังก์ชันถอด */
export function registerMic(m: Mic): () => void {
  mic = m;
  emit();
  return () => {
    if (mic !== m) return;
    mic = null;
    if (state.via === "session") resetSession();
    if (state.via === "route" || state.via === "session") state = { ...state, via: "none", deviceId: "", kind: null };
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

function resetSession() {
  const n = navigator as AudioSessionNav;
  if (!n.audioSession) return;
  try {
    n.audioSession.type = "auto";
  } catch {
    // ignore
  }
}
/** iPhone: ลำโพง = "playback" · หูฟังโทรศัพท์ = "play-and-record" — ไมค์ต้องยังทำงาน ไม่งั้นย้อนกลับ + ปิดทางนี้ในเครื่องนี้ */
async function setSession(speaker: boolean): Promise<boolean> {
  const n = navigator as AudioSessionNav;
  if (!n.audioSession) return false;
  const before = n.audioSession.type;
  try {
    n.audioSession.type = speaker ? "playback" : "play-and-record";
  } catch {
    return false;
  }
  await new Promise((r) => setTimeout(r, 700));
  const t = mic?.track();
  if (t && (t.readyState !== "live" || t.muted)) {
    try {
      n.audioSession.type = before;
    } catch {
      // ignore
    }
    try {
      localStorage.setItem(IOS_OFF_KEY, "1");
    } catch {
      // ignore
    }
    return false;
  }
  return true;
}

/** เลือกอุปกรณ์ (จากรายการ/ปุ่มสลับ) · save = จำเป็นค่าของเครื่องนี้ · คืน false = สลับไม่สำเร็จ */
export function chooseOutput(d: OutDevice, via: OutSupport, save = true): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    if (via === "sink") {
      state = { via, deviceId: d.kind === "default" ? "" : d.id, speaker: d.kind === "speaker", kind: d.kind };
    } else if (via === "route") {
      if (!(state.via === "route" && state.deviceId === d.id)) await swapMic(d.id);
      state = { via, deviceId: d.id, speaker: d.kind === "speaker", kind: d.kind };
    } else if (via === "session") {
      if (!(await setSession(d.kind === "speaker"))) {
        state = { via: "none", deviceId: "", speaker: false, kind: null };
        emit();
        return false;
      }
      state = { via, deviceId: d.id, speaker: d.kind === "speaker", kind: d.kind };
    } else return false;
    if (save) savePref(d.kind);
    emit();
    return true;
  };
  const p = busy.then(run, run).catch(() => false);
  busy = p;
  return p;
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
 * เริ่มสายใหม่ (เรียกหลังได้ไมค์ + registerMic แล้ว — ชื่ออุปกรณ์อ่านได้หลังอนุญาต)
 * ค่าเริ่ม: วิดีโอคอล = ลำโพง · สายเสียง = หูฟังโทรศัพท์ (แบบ LINE/WhatsApp)
 */
export async function startOutput(video: boolean): Promise<void> {
  callVideo = video;
  const next = takeNext();
  const { via, devs } = await listChoices();
  state = { via, deviceId: "", speaker: video, kind: null };
  const d = pickStart(devs, video, next, loadPref(video));
  if (d && (via === "sink" || via === "route" || via === "session")) await chooseOutput(d, via, false);
  else emit();
}

/** อุปกรณ์เปลี่ยน (เสียบ/ถอดหูฟัง, ต่อบลูทูธ): หูฟังตัวใหม่ = ย้ายไปใช้ (แบบโทรศัพท์) · ตัวที่ใช้อยู่หายไป = กลับค่าเริ่ม */
export async function onDevicesChanged(prev: OutDevice[], next: { via: OutSupport; devs: OutDevice[] }): Promise<void> {
  const { via, devs } = next;
  if (via !== "sink" && via !== "route") return;
  const added = devs.find((d) => (d.kind === "bluetooth" || d.kind === "wired") && !prev.some((p) => p.id === d.id));
  if (added && prev.length) {
    await chooseOutput(added, via, false);
    return;
  }
  if (state.deviceId && !devs.some((d) => d.id === state.deviceId)) {
    const d = pickStart(devs, callVideo, null, loadPref(callVideo));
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
