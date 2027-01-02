import { describe, expect, it } from "vitest";
import { micCode, outTag, readSound, soundCode, type SoundStats } from "../src/lib/call-sound";
import { pickDb } from "../scripts/d1-read.mjs";

/** #call-no-sound (issue #290): แยกสาเหตุ "ต่อติดแต่ไม่ได้ยิน" จากตัวเลข getStats */
const s = (x: Partial<SoundStats> = {}): SoundStats => ({ packets: 400, played: 8, energy: 0.08, micEnergy: 0.08, micTime: 8, ...x });
const at5 = s({ packets: 250, played: 5, energy: 0.05 });

describe("soundCode", () => {
  it("ไม่มีแพ็กเก็ต · ตัวเล่นหยุด · เครื่องไม่ดึงเสียง · เงียบ · ปกติ — แยกกันครบ พร้อมทางเสียงออก", () => {
    expect(soundCode(s({ packets: 0 }), s({ packets: 0 }), true, "earpiece")).toBe("no_audio_5s:ear");
    expect(soundCode(at5, s(), false, "speaker")).toBe("player_stopped:spk");
    expect(soundCode(at5, s({ played: 5 }), true, "earpiece")).toBe("no_playout:ear");
    expect(soundCode(s({ packets: 250, played: 5, energy: 0 }), s({ energy: 0 }), true, "bluetooth")).toBe("info:peer_quiet:bt");
    expect(soundCode(at5, s(), true, "earpiece")).toBe("info:sound_ok:ear");
  });
  it("เบราว์เซอร์ไม่บอกพลังเสียง = ไม่เดาว่าเงียบ", () => {
    expect(soundCode(s({ played: null, energy: null }), s({ played: null, energy: null }), true, null)).toBe("info:sound_ok:auto");
  });
  it("พูดแค่ครู่เดียวใน 8 วิ = ไม่นับว่าเงียบ", () => {
    expect(soundCode(at5, s({ energy: 0.02 ** 2 * 1 }), true, "wired")).toBe("info:sound_ok:wire");
  });
  it("ทางเสียงที่ไม่รู้ = auto", () => expect([outTag(null), outTag("default"), outTag("other")]).toEqual(["auto", "auto", "auto"]));
});

describe("micCode", () => {
  const t = { readyState: "live", muted: false, enabled: true };
  it("ไมค์ตาย/ถูกระบบปิด = error · เงียบสนิท = info · ผู้ใช้ปิดเอง/ปกติ = ไม่มีรหัส", () => {
    expect(micCode(undefined, s())).toBe("mic_ended");
    expect(micCode({ ...t, readyState: "ended" }, s())).toBe("mic_ended");
    expect(micCode({ ...t, muted: true }, s())).toBe("mic_muted");
    expect(micCode(t, s({ micEnergy: 0 }))).toBe("info:mic_zero");
    expect(micCode({ ...t, enabled: false }, s({ micEnergy: 0 }))).toBeNull();
    expect(micCode(t, s())).toBeNull();
    expect(micCode(t, s({ micEnergy: null, micTime: null }))).toBeNull();
  });
});

it("readSound รวมเฉพาะเสียง", () => {
  const rows = [
    { type: "inbound-rtp", kind: "audio", packetsReceived: 5, totalSamplesDuration: 1, totalAudioEnergy: 0.5 },
    { type: "inbound-rtp", kind: "video", packetsReceived: 99 },
    { type: "media-source", kind: "audio", totalAudioEnergy: 0.2, totalSamplesDuration: 2 },
  ];
  expect(readSound(rows)).toEqual({ packets: 5, played: 1, energy: 0.5, micEnergy: 0.2, micTime: 2 });
});

describe("D1 read เลือกฐานเดียวกับเว็บจริง", () => {
  const list = [{ name: "aaiixz-arena" }, { name: "aaiixz-arena-apac" }];
  const name = async (l: { name: string }[], st: () => Promise<unknown>) => (await pickDb(l, "aaiixz-arena", st))?.name;
  it("ย้ายเสร็จ = -apac · ยังไม่เสร็จ/อ่านไม่ได้/ไม่มี = ตัวเดิม", async () => {
    expect(await name(list, async () => "done")).toBe("aaiixz-arena-apac");
    expect(await name(list, async () => "rolled_back")).toBe("aaiixz-arena");
    expect(await name(list, async () => Promise.reject(new Error("no table")))).toBe("aaiixz-arena");
    expect(await name(list.slice(0, 1), async () => "done")).toBe("aaiixz-arena");
  });
});
