/**
 * คำค้นสติกเกอร์ 5 ภาษา (#esport-anim-stickers) — ค้นได้ทุกภาษาพร้อมกัน ไม่แสดงบนจอ
 * zh-Hans / ko / lo = MACHINE DRAFT (รอคนตรวจ · docs/i18n-review.md)
 */
type KW = { th: string; en: string; zh: string; ko: string; lo: string };
const K: Record<string, KW> = {
  "stk-hype-gg": { th: "จีจี เกมดี ชนะ จบเกม", en: "gg good game win", zh: "好局 赢了", ko: "지지 굿게임 승리", lo: "ເກມດີ ຊະນະ" },
  "stk-hype-mvp": { th: "เอ็มวีพี ดาว เก่ง ที่สุด", en: "mvp star best player", zh: "最佳 星星", ko: "엠브이피 별 최고", lo: "ດາວ ເກັ່ງ" },
  "stk-hype-clutch": { th: "คลัช ตึง เครียด รอด", en: "clutch tense focus save", zh: "关键 紧张", ko: "클러치 긴장", lo: "ເຄັ່ງ ລອດ" },
  "stk-hype-letsgo": { th: "ไปกัน ลุย เย้", en: "lets go hype yay", zh: "冲 走吧", ko: "가자 렛츠고", lo: "ໄປກັນ ລຸຍ" },
  "stk-hype-combo": { th: "คอมโบ สายฟ้า สามเท่า", en: "combo lightning x3 triple", zh: "连击 闪电", ko: "콤보 번개", lo: "ຄອມໂບ ຟ້າຜ່າ" },
  "stk-hype-fire": { th: "ไฟลุก ร้อน ฟอร์มดี", en: "fire hot on fire", zh: "火 热", ko: "불 핫", lo: "ໄຟ ຮ້ອນ" },
  "stk-hype-ready": { th: "พร้อม เริ่ม รอ", en: "ready start wait", zh: "准备 开始", ko: "준비 레디", lo: "ພ້ອມ ເລີ່ມ" },
  "stk-hype-trophy": { th: "ถ้วย รางวัล แชมป์", en: "trophy champion cup", zh: "奖杯 冠军", ko: "트로피 우승", lo: "ຖ້ວຍ ແຊ້ມ" },
  "stk-hype-lag": { th: "แลค เน็ตช้า กระตุก ปิง", en: "lag ping slow internet", zh: "卡 延迟 网慢", ko: "렉 핑 느림", lo: "ແລັກ ເນັດຊ້າ" },
  "stk-hype-afk": { th: "เอเอฟเค หลับ ไม่อยู่ ง่วง", en: "afk sleep away zz", zh: "挂机 睡觉", ko: "잠수 졸림", lo: "ນອນ ບໍ່ຢູ່" },
  "stk-hype-dance": { th: "เต้น ฉลอง ชนะ", en: "dance celebrate victory", zh: "跳舞 庆祝", ko: "춤 축하", lo: "ເຕັ້ນ ສະຫຼອງ" },
  "stk-hype-rage": { th: "โมโห หัวร้อน แพ้ จอยแตก", en: "rage angry lose tilt", zh: "生气 输了", ko: "분노 빡침 패배", lo: "ໃຈຮ້າຍ ແພ້" },
  "stk-vibes-lol": { th: "ขำ ฮา น้ำตาไหล 555", en: "lol laugh crying funny", zh: "笑哭 哈哈", ko: "웃김 ㅋㅋ", lo: "ຂຳ ຫົວ" },
  "stk-vibes-love": { th: "รัก หัวใจ ชอบ", en: "love heart like", zh: "爱 心", ko: "사랑 하트", lo: "ຮັກ ຫົວໃຈ" },
  "stk-vibes-sus": { th: "สงสัย น่าสงสัย ซัส มอง", en: "sus suspicious side eye", zh: "可疑 怀疑", ko: "수상 의심", lo: "ສົງໄສ" },
  "stk-vibes-dead": { th: "ขำจนตาย กะโหลก ตายแล้ว", en: "dead skull dying laughing", zh: "笑死 骷髅", ko: "죽겠다 해골", lo: "ຂຳຈົນຕາຍ" },
  "stk-vibes-wow": { th: "ว้าว ตะลึง ประกาย", en: "wow amazed sparkle", zh: "哇 惊讶", ko: "와 대박", lo: "ວ້າວ" },
  "stk-vibes-bruh": { th: "เอือม เซ็ง บรู๊ะ", en: "bruh meh unimpressed", zh: "无语", ko: "어이없음", lo: "ເບື່ອ" },
  "stk-vibes-hi": { th: "สวัสดี หวัดดี โบกมือ ทัก", en: "hi hello wave", zh: "你好 嗨", ko: "안녕 하이", lo: "ສະບາຍດີ" },
  "stk-vibes-heartbreak": { th: "อกหัก เสียใจ เศร้า", en: "heartbreak sad broken", zh: "心碎 伤心", ko: "상심 슬픔", lo: "ອົກຫັກ ເສົ້າ" },
  "stk-vibes-clap": { th: "ปรบมือ เยี่ยม ยินดี", en: "clap applause nice", zh: "鼓掌", ko: "박수 짝짝", lo: "ຕົບມື" },
  "stk-vibes-think": { th: "คิด คิดหนัก อืม", en: "think hmm thinking", zh: "思考 嗯", ko: "생각 음", lo: "ຄິດ" },
  "stk-vibes-splash": { th: "สาดน้ำ ฮะ ไฮป์ สนุก", en: "splash hype fun water", zh: "泼水 嗨", ko: "물 신남", lo: "ສາດນ້ຳ ມ່ວນ" },
  "stk-vibes-ok": { th: "โอเค ได้ ตกลง พยักหน้า", en: "ok yes agree nod", zh: "好的 同意", ko: "오케이 좋아", lo: "ໂອເຄ ຕົກລົງ" },
};

/** คำค้นทั้งหมดของสติกเกอร์ (ทุกภาษา รวมเป็นข้อความเดียว ตัวพิมพ์เล็ก) */
export function stickerKeywords(id: string): string {
  const k = K[id];
  return k ? `${k.th} ${k.en} ${k.zh} ${k.ko} ${k.lo}`.toLowerCase() : "";
}

export const KEYWORD_IDS = Object.keys(K);
