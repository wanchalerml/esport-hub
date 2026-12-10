/** #avatar-fix (Kelvin 21:55): วงกลมตัวอักษร = โทนธีม RRevX ฟ้า→เขียว · เฉดคงที่ต่อ user id · contrast ≥ 4.5:1 */
import { describe, expect, it } from "vitest";
import { LETTER_FG, LETTER_SHADES, letterColor } from "../src/lib/avatar-color";

const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const read = (f: string) => src[`../${f}`]!;

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("#avatar-fix สีวงกลมตัวอักษร", () => {
  it("เริ่ม #22D3EE จบ #A3E635 · ทุกเฉดต่างกัน · ตัวอักษร contrast ≥ 4.5:1", () => {
    expect(LETTER_SHADES[0].toLowerCase()).toBe("#22d3ee");
    expect(LETTER_SHADES.at(-1)!.toLowerCase()).toBe("#a3e635");
    expect(new Set(LETTER_SHADES).size).toBe(LETTER_SHADES.length);
    for (const c of LETTER_SHADES) expect(contrast(c, LETTER_FG)).toBeGreaterThanOrEqual(4.5);
  });

  it("เฉดคงที่ต่อ id · คนต่างกันกระจายหลายเฉด", () => {
    expect(letterColor("user-123")).toBe(letterColor("user-123"));
    const used = new Set(Array.from({ length: 64 }, () => letterColor(crypto.randomUUID())));
    expect(used.size).toBeGreaterThanOrEqual(5);
  });

  it("ไม่เหลือสีสุ่ม hsl เดิม · ทุกจุดที่เป็นคนส่ง seed (id)", () => {
    expect(read("src/components/Avatar.tsx")).not.toMatch(/hsl\(/);
    const people = ["src/app/home/ChatList.tsx", "src/app/c/[room]/ChatRoomClient.tsx", "src/app/c/[room]/GroupMenu.tsx", "src/app/friends/FriendsClient.tsx", "src/app/settings/ProfileForm.tsx", "src/components/IncomingCall.tsx", "src/app/c/[room]/DirectCall.tsx"];
    for (const f of people) for (const tag of read(f).match(/<Avatar [^>]*\/>/g) ?? []) expect(tag, `${f}: ${tag}`).toMatch(/seed=/);
  });
});
