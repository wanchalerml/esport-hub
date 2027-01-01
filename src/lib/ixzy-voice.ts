/**
 * #ixzy-voice (issue #272): เสียงของน้อง AaiixZ = เด็กผู้ชายการ์ตูน (Kelvin เลือก 1 ม.ค. 2570) · ปรับเสียงแก้ที่ VOICE ที่เดียว
 * ค่าเป็นค่าที่คำนวณ ยังไม่มีใครฟังบนเครื่องจริง · เครื่องที่ไม่รองรับ pitch = พูดเสียงเดิม ห้ามเงียบ
 */
import { spokenNames } from "./assistant-name";

export const VOICE = {
  /** เสียงเบราว์เซอร์/แอป: เสียงผู้หญิงหรือไม่รู้เพศ */
  pitch: 1.4,
  /** มีแต่เสียงผู้ชาย (เช่น Niwat) */
  malePitch: 1.9,
  rate: 1.08,
  /** ไฟล์ MeloTTS (en zh ko): เร่งแล้วปล่อยให้เสียงสูงขึ้นตาม */
  fileRate: 1.15,
};
export type VoiceStyle = "cartoon" | "normal";
const KEY = "aaiixz-ixzy-voice";

export function readVoiceStyle(): VoiceStyle {
  try {
    return localStorage.getItem(KEY) === "normal" ? "normal" : "cartoon";
  } catch {
    return "cartoon";
  }
}
export function saveVoiceStyle(s: VoiceStyle): void {
  try {
    localStorage.setItem(KEY, s);
  } catch {
    // เครื่องไม่ให้เก็บ = ใช้เฉพาะรอบนี้
  }
}

/** เรื่องที่ต้องพูดเสียงปกติ: ความปลอดภัย/ทำร้ายตัวเอง · ส่งต่อแอดมิน · กฎหมาย บัญชี เงิน · เตือน */
const SERIOUS =
  /\b(1323|191|1195|12356|109)\b|ทำร้ายตัวเอง|ฆ่าตัวตาย|สายด่วน|ปลอดภัย|อันตราย|แอดมิน|กฎหมาย|ข้อกำหนด|นโยบาย|บัญชี|รหัสผ่าน|คืนเงิน|โอนเงิน|จ่ายเงิน|ชำระเงิน|ขอโทษ|เสียใจด้วย|suicid|self-harm|hotline|emergency|human admin|legal|\blaw|terms of|privacy policy|password|your account|refund|payment|sorry|自杀|自残|热线|管理员|法律|账号|账户|密码|退款|付款|抱歉|자살|자해|상담 전화|관리자|법률|계정|비밀번호|환불|결제|죄송|ຂ້າຕົວຕາຍ|ແອດມິນ|ກົດໝາຍ|ບັນຊີ|ລະຫັດຜ່ານ|ຂໍໂທດ|tự tử|đường dây nóng|quản trị viên|pháp luật|tài khoản|mật khẩu|hoàn tiền|thanh toán|xin lỗi/i;
export const isSerious = (text: string, emotion?: string | null): boolean => emotion === "sorry" || SERIOUS.test(text);

/** ข้อความที่ส่งไปพูด: AaiixZ → อิ๊กซี่ · ค้าบบบ → ค้าบ (คำบรรยายยังเป็นคำเดิม) */
export const spokenText = (text: string): string => spokenNames(text).replace(/ค้าบ{2,}/g, "ค้าบ");

type V = Pick<SpeechSynthesisVoice, "lang" | "name">;
const MALE = /niwat|pattara|(^|[^e])male|ผู้ชาย|\b(david|mark|daniel|alex|fred|kangkang|yunyang|yunxi|injoon|namminh|chanthavong)\b/i;
const FEMALE = /kanya|premwadee|achara|narisa|female|ผู้หญิง|google/i;
export function pickVoice<T extends V>(voices: readonly T[], code: string, style: VoiceStyle): { voice: T | undefined; pitch: number; rate: number } {
  const own = voices.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(code.slice(0, 2).toLowerCase()));
  if (style === "normal") return { voice: own[0], pitch: 1, rate: 1 };
  const score = (v: T) => (MALE.test(v.name) ? 2 : FEMALE.test(v.name) ? 0 : 1);
  const voice = [...own].sort((a, b) => score(a) - score(b))[0];
  return { voice, pitch: voice && score(voice) === 2 ? VOICE.malePitch : VOICE.pitch, rate: VOICE.rate };
}

const SPEECH_LANG: Record<string, string> = { th: "th-TH", en: "en-US", "zh-Hans": "zh-CN", ko: "ko-KR", lo: "lo-LA", vi: "vi-VN" };

/**
 * แอป Android (สัญญา #app-voice ใน arena-superapp PR 159): ArenaAndroid.speak(id, text, lang, pitch, rate) / stopSpeak()
 * ผลกลับมาเป็น event `arena-speak` บน window · detail { id, state: "start" | "done" | "error" }
 */
type NativeVoice = { speak: (id: string, text: string, lang: string, pitch: number, rate: number) => unknown; stopSpeak?: () => void };
const native = (): NativeVoice | null => {
  const a = (globalThis as { ArenaAndroid?: Partial<NativeVoice> }).ArenaAndroid;
  return a && typeof a.speak === "function" ? (a as NativeVoice) : null;
};
const NATIVE_START_MS = 2500;
const NATIVE_MAX_MS = 60_000;

export type Speaking = { done: Promise<void>; cancel: () => void };
/** พูดด้วยเสียงของเครื่อง · null = เครื่องนี้ไม่มีเสียงภาษานี้ (ไม่แปลงเป็นภาษาอื่น) · onLevel = ปากขยับ */
export function speakDevice(text: string, lang: string, style: VoiceStyle, onLevel: (f: (l: number) => number) => void = () => {}): Speaking | null {
  const code = SPEECH_LANG[lang] ?? "en-US";
  const say = spokenText(text);
  const synth = typeof speechSynthesis !== "undefined" ? speechSynthesis : null;
  const voices = synth?.getVoices() ?? [];
  const pick = pickVoice(voices, code, style);
  const canSynth = !!synth && (!!pick.voice || voices.length === 0);
  const app = native();
  if (!app && !canSynth) return null;

  let over = false;
  let decay: ReturnType<typeof setInterval> | undefined;
  let stopNow = () => {};
  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    finish = () => {
      if (over) return;
      over = true;
      clearInterval(decay);
      onLevel(() => 0);
      resolve();
    };
  });
  const moving = () => {
    clearInterval(decay);
    decay = setInterval(() => onLevel((l) => Math.max(0.15, l * 0.6)), 90);
  };

  const bySynth = (plain: boolean) => {
    if (over) return;
    if (!canSynth) return finish();
    let started = false;
    const u = new SpeechSynthesisUtterance(say);
    u.lang = code;
    try {
      if (pick.voice) u.voice = pick.voice;
    } catch {
      // เบราว์เซอร์ไม่ยอมรับ voice นี้ = ใช้ค่าเริ่มของภาษา
    }
    if (!plain) {
      u.pitch = pick.pitch;
      u.rate = pick.rate;
    }
    u.onstart = () => {
      started = true;
      moving();
    };
    u.onboundary = () => onLevel(() => 0.9);
    u.onend = finish;
    // ไม่ยอมพูดที่ความสูง/ความเร็วนี้ = พูดเสียงเดิมแทน ห้ามเงียบ
    u.onerror = () => (!started && !plain && style === "cartoon" ? bySynth(true) : finish());
    stopNow = () => synth!.cancel();
    synth!.speak(u);
  };

  const byApp = () => {
    const id = `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = () => {
      clearTimeout(timer);
      window.removeEventListener("arena-speak", on);
    };
    const fail = () => (off(), bySynth(false));
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id?: string; state?: string }>).detail;
      if (d?.id !== id) return;
      if (d.state === "start") {
        clearTimeout(timer);
        timer = setTimeout(() => (off(), finish()), NATIVE_MAX_MS);
        onLevel(() => 0.9);
        moving();
      } else if (d.state === "done") {
        off();
        finish();
      } else if (d.state === "error") fail();
    };
    window.addEventListener("arena-speak", on);
    timer = setTimeout(fail, NATIVE_START_MS);
    stopNow = () => (off(), app!.stopSpeak?.());
    try {
      if (app!.speak(id, say.slice(0, 600), code, pick.pitch, pick.rate) === false) fail();
    } catch {
      fail();
    }
  };
  if (app) byApp();
  else bySynth(false);
  return {
    done,
    cancel: () => {
      if (over) return;
      finish();
      stopNow();
    },
  };
}

/** ไฟล์เสียง MeloTTS: เร่ง + ไม่รักษาความสูงเสียง = เสียงเด็กขึ้น */
export function cartoonFile(a: HTMLAudioElement): void {
  const x = a as HTMLAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean };
  x.preservesPitch = false;
  x.webkitPreservesPitch = false;
  x.mozPreservesPitch = false;
  a.defaultPlaybackRate = VOICE.fileRate;
  a.playbackRate = VOICE.fileRate;
}
