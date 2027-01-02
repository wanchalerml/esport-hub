/**
 * #ixzy-voice (issue #272): ส่วนที่แตะเบราว์เซอร์/แอป — จำเสียงที่เลือกในเครื่อง · พูดด้วยเสียงของเครื่อง · เร่งไฟล์ MeloTTS
 * ค่าเสียงและกติกาอยู่ที่ ixzy-voice.ts
 */
import { pickVoice, spokenText, VOICE, type VoiceStyle } from "./ixzy-voice";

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
