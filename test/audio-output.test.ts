import { describe, expect, it } from "vitest";
import { classify, pickStart, privateOf, routeKind, speakerPair, type OutDevice } from "../src/lib/audio-choice";

const d = (id: string, kind: OutDevice["kind"]): OutDevice => ({ id, label: id, kind });

describe("#call-audio-output", () => {
  it("Chromium Android: ไมค์สื่อสาร (ชื่อคงที่ในซอร์ส) → ชนิดเสียงออก", () => {
    expect(routeKind("Speakerphone")).toBe("speaker");
    expect(routeKind("Headset earpiece")).toBe("earpiece");
    expect(routeKind("Wired headset")).toBe("wired");
    expect(routeKind("Bluetooth headset")).toBe("bluetooth");
    expect(routeKind("USB audio")).toBe("wired");
    expect(routeKind("Default")).toBeNull();
    expect(routeKind("Built-in microphone")).toBeNull();
  });
  it("จัดชนิดจากชื่อ audiooutput", () => {
    expect(classify({ deviceId: "default", label: "Default - Speakers" })).toBe("default");
    expect(classify({ deviceId: "communications", label: "Communications" })).toBe("default");
    expect(classify({ deviceId: "a", label: "AirPods Pro" })).toBe("bluetooth");
    expect(classify({ deviceId: "b", label: "Headphones (USB Audio)" })).toBe("wired");
    expect(classify({ deviceId: "c", label: "Speakers (Realtek)" })).toBe("speaker");
  });
  it("ส่วนตัว: บลูทูธ > หูฟังมีสาย > หูฟังโทรศัพท์ · คู่สลับต้องมีลำโพง", () => {
    expect(privateOf([d("e", "earpiece"), d("w", "wired"), d("b", "bluetooth")])?.id).toBe("b");
    expect(privateOf([d("e", "earpiece"), d("w", "wired")])?.id).toBe("w");
    expect(speakerPair([d("s", "speaker"), d("e", "earpiece")])?.other.id).toBe("e");
    expect(speakerPair([d("e", "earpiece"), d("b", "bluetooth")])).toBeNull();
  });
  it("#call-out-default: ทุกสายเริ่มที่ลำโพง · หูฟังต่ออยู่ = หูฟัง · เลือกตอนสายเข้ามาก่อน · แนบหูที่จำไว้ไม่ใช้", () => {
    const phone = [d("s", "speaker"), d("e", "earpiece")];
    expect(pickStart(phone, null, null)?.id).toBe("s");
    expect(pickStart(phone, null, "earpiece")?.id).toBe("s");
    expect(pickStart(phone, null, "bluetooth")?.id).toBe("s"); // จำบลูทูธไว้แต่ไม่ได้ต่อ
    expect(pickStart([...phone, d("b", "bluetooth")], null, "speaker")?.id).toBe("b");
    expect(pickStart([...phone, d("w", "wired")], null, "earpiece")?.id).toBe("w");
    expect(pickStart([...phone, d("b", "bluetooth")], true, null)?.id).toBe("s");
    expect(pickStart([...phone, d("b", "bluetooth")], false, null)?.id).toBe("b");
    expect(pickStart(phone, false, null)?.id).toBe("e");
    expect(pickStart([d("s", "speaker")], false, null)?.id).toBe("s"); // ไม่มีทางแนบหู
    expect(pickStart([d("e", "earpiece")], null, null)).toBeUndefined(); // ไม่มีลำโพงให้สั่ง = ไม่เดาเป็นแนบหู
  });
});
