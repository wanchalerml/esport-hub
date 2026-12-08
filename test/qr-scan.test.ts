/** #qr-scan-ios: ถอด QR ด้วย jsQR (ทาง iPhone/Safari ที่ไม่มี BarcodeDetector) + รับเฉพาะลิงก์เชิญของเรา */
import jsQR from "jsqr";
import qrcode from "qrcode-generator";
import { describe, expect, it } from "vitest";
import { decodeRgba, inviteToken } from "../src/lib/qr-invite";

const TOKEN = "AbCdEfGh12345678_-xyz";

/** QR → พิกเซล RGBA (ขอบขาว 4 โมดูล · โมดูลละ cell px) */
function qrImage(text: string, cell = 6) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const size = (n + 8) * cell;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (!q.isDark(r, c)) continue;
      for (let y = 0; y < cell; y++)
        for (let x = 0; x < cell; x++) {
          const i = (((r + 4) * cell + y) * size + (c + 4) * cell + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
    }
  return { data, width: size, height: size };
}

describe("#qr-scan-ios", () => {
  it("ถอด QR ลิงก์เชิญจากรูป → token", () => {
    const text = decodeRgba(jsQR, qrImage(`https://arena.aaiixz.com/f/${TOKEN}`));
    expect(text).toBe(`https://arena.aaiixz.com/f/${TOKEN}`);
    expect(inviteToken(text!)).toBe(TOKEN);
  });

  it("ลิงก์เชิญบน app.aaiixz.com/chat/f (หลัง #68) · origin ของหน้านี้", () => {
    expect(inviteToken(decodeRgba(jsQR, qrImage(`https://app.aaiixz.com/chat/f/${TOKEN}`))!)).toBe(TOKEN);
    expect(inviteToken(`https://localhost:8790/f/${TOKEN}`, "https://localhost:8790")).toBe(TOKEN);
    expect(inviteToken(`https://localhost:8790/f/${TOKEN}`)).toBeNull();
  });

  it("ลิงก์อื่น = ไม่ใช่ลิงก์เพิ่มเพื่อน", () => {
    const other = decodeRgba(jsQR, qrImage("https://example.com/f/" + TOKEN));
    expect(other).toBe("https://example.com/f/" + TOKEN);
    expect(inviteToken(other!)).toBeNull();
    for (const t of [
      "hello",
      "https://aaiixz.com/f/" + TOKEN,
      "http://arena.aaiixz.com/f/" + TOKEN,
      "https://arena.aaiixz.com/shop",
      "https://arena.aaiixz.com/f/short",
      "https://arena.aaiixz.com/f/" + TOKEN + "/x",
      "https://user:pw@arena.aaiixz.com/f/" + TOKEN,
      "https://arena.aaiixz.com.evil.example/f/" + TOKEN,
      "javascript:alert(1)",
    ])
      expect(inviteToken(t)).toBeNull();
  });

  it("รูปไม่มี QR = null", () => {
    const blank = { data: new Uint8ClampedArray(200 * 200 * 4).fill(255), width: 200, height: 200 };
    expect(decodeRgba(jsQR, blank)).toBeNull();
    const noise = { data: Uint8ClampedArray.from({ length: 200 * 200 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 7919) % 256)), width: 200, height: 200 };
    expect(decodeRgba(jsQR, noise)).toBeNull();
  });

  it("QR กลับสี (โหมดมืด) ก็อ่านได้", () => {
    const img = qrImage(`https://arena.aaiixz.com/f/${TOKEN}`);
    for (let i = 0; i < img.data.length; i += 4) img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 - img.data[i];
    expect(inviteToken(decodeRgba(jsQR, img)!)).toBe(TOKEN);
  });
});
