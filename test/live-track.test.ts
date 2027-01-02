/** #live-location · #live-arrive: ความถี่ส่ง + กติกาถึงแล้ว (เครื่องคนแชร์คำนวณ) */
import { expect, it } from "vitest";
import { arrived, arriveStart, arriveStep, distM, shouldSend, type Arrive } from "../src/lib/live-track";

const D = { lat: 13.75, lng: 100.5 };
/** จุดห่างจุดหมาย m เมตรไปทางเหนือ */
const at = (m: number, acc = 10) => ({ lat: D.lat + m / 111_195, lng: D.lng, acc });
const walk = (steps: [number, number?][], gap = 10_000) => {
  let s: Arrive = arriveStart;
  let hits = 0;
  steps.forEach(([m, acc], i) => {
    s = arriveStep(s, at(m, acc), D, 1_000_000 + i * gap);
    if (arrived(s)) {
      hits++;
      s = arriveStart;
    }
  });
  return hits;
};

it("ระยะ", () => expect(distM(D, at(100))).toBeCloseTo(100, 0));
it("ส่ง: ขยับ > 20 ม. ≥ 15 วิ · อยู่กับที่ 60 วิ", () => {
  const last = { p: at(0), at: 0 };
  expect(shouldSend(null, 0, at(0))).toBe(true);
  expect(shouldSend(last, 14_999, at(500))).toBe(false);
  expect(shouldSend(last, 15_000, at(21))).toBe(true);
  expect(shouldSend(last, 30_000, at(19))).toBe(false);
  expect(shouldSend(last, 60_000, at(0))).toBe(true);
});
it("ถึง = 2 ครั้งติดกันใน 100 ม.", () => {
  expect(walk([[500], [90]])).toBe(0);
  expect(walk([[500], [90], [80]])).toBe(1);
  expect(walk([[500], [90], [130], [90], [130], [90]])).toBe(0);
});
it("ความแม่นแย่กว่า 100 ม. ไม่นับ", () => {
  expect(walk([[500], [90, 150], [80, 150], [70, 150]])).toBe(0);
  expect(walk([[500], [90], [80, 150], [70]])).toBe(0);
});
it("GPS ชุดเดียวกันมาถี่ ๆ ไม่นับเป็น 2", () => expect(walk([[500], [90], [90]], 1000)).toBe(0));
it("เริ่มตอนอยู่ในรัศมี = ไม่แจ้ง · แกว่งที่ขอบก็ไม่แจ้ง · ออกไปจริงแล้วกลับมา = แจ้ง", () => {
  expect(walk([[50], [60], [40]])).toBe(0);
  expect(walk([[95], [110], [95], [140], [90], [80]])).toBe(0);
  expect(walk([[50], [300], [90], [60]])).toBe(1);
});
