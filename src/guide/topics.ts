/**
 * คู่มือในแอป (#esport-guide · Kelvin 1 ธ.ค. 2569) — โครงหัวข้อ/ขั้นตอน + รูปต่อขั้น
 * รูป: public/guide/<locale>/<topic>-<n>.webp สร้างด้วย `node scripts/guide-shots.mjs` (ข้อมูลสมมติเท่านั้น)
 * ข้อความ: src/guide/text/<locale>.ts (zh-Hans/ko/lo = MACHINE DRAFT)
 */
export const GUIDE_TOPICS = [
  { id: "login", steps: 2 },
  { id: "install", steps: 2 },
  { id: "friends", steps: 3 },
  { id: "chat", steps: 2 },
  { id: "group", steps: 2 },
  { id: "server", steps: 2 },
  { id: "calls", steps: 2 },
  { id: "games", steps: 2 },
  { id: "language", steps: 1 },
  { id: "safety", steps: 2 },
  { id: "data", steps: 1 },
  { id: "assistant", steps: 3 },
] as const;

export type GuideTopicId = (typeof GUIDE_TOPICS)[number]["id"];

/** ข้อความต่อภาษา: ชื่อหน้า + ต่อหัวข้อ (ชื่อ + คำอธิบายทีละขั้น ตามจำนวน steps) */
export interface GuideText {
  title: string;
  intro: string;
  toc: string;
  legalNote: string;
  topics: Record<GuideTopicId, { title: string; steps: string[] }>;
}

export const guideImage = (locale: string, topic: GuideTopicId, n: number) => `/chat/guide/${locale}/${topic}-${n}.webp`;
