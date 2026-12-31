/**
 * #kool-fix-calls (issue #250 ขั้น 1): KOOL ตอบ "สายเข้าไม่ดัง / ตั้งแบตตรงไหน" ตามยี่ห้อที่ผู้ใช้ "พิมพ์บอกในแชทนี้"
 * - ข้อความเมนู = สำเนาตรงจาก arena-superapp (call-help/*.json · source.json จดเวอร์ชัน) ห้ามเขียนเมนูเอง → scripts/sync-call-help.mjs
 * - ใส่ในคำขอ AI เฉพาะคำถามที่เกี่ยว และเฉพาะยี่ห้อเดียว · ไม่รู้ยี่ห้อ = ให้ AI ถามกลับ 1 คำถาม
 * - ไม่อ่านข้อมูลเครื่องจาก D1 (ขั้น 2 รอ Kelvin เลือก)
 * ไม่มี import นามแฝง @/ — สคริปต์ eval โหลดใน Node ล้วน ๆ
 */
import android from "./call-help/android.json" with { type: "json" };
import huawei from "./call-help/huawei.json" with { type: "json" };
import index from "./call-help/index.json" with { type: "json" };
import oppo from "./call-help/oppo.json" with { type: "json" };
import samsung from "./call-help/samsung.json" with { type: "json" };
import vivo from "./call-help/vivo.json" with { type: "json" };
import xiaomi from "./call-help/xiaomi.json" with { type: "json" };

const FILES = { samsung, xiaomi, oppo, vivo, huawei, android };
export type Brand = keyof typeof FILES;
export const BRANDS = Object.keys(FILES) as Brand[];
const CHECKS = ["battery", "fullScreen", "notify", "ringtone"] as const;
type FileLang = keyof typeof index.ui;
const fileLang = (lang: string): FileLang => (lang === "zh-Hans" ? "zh" : lang in index.ui ? (lang as FileLang) : "en");
/** ชื่อแอปในเครื่อง (ขึ้นต้นด้วยคำนี้ทั้งชื่อเก่าและชื่อใหม่) */
const APP = "AaiixZ";
export const HELP_ORIGIN = "https://app.aaiixz.com";

/** ยี่ห้อ: ชื่ออังกฤษจาก index.brandFor (ต้นทาง) + ชื่อที่คนพิมพ์/ถอดเสียงในภาษาอื่น */
const ALIASES: Record<Exclude<Brand, "android">, string> = {
  samsung: "ซัมซุ[งม]|ซำซุง|แซมซุง|galaxy|กาแล็?กซี่|三星|삼성|갤럭시|ຊຳຊຸງ|ຊໍາຊຸງ|ຊັມຊຸງ|ແຊມຊຸງ",
  xiaomi: "เสี่ยวหมี่|เสียวหมี่|เซียวหมี่|เชียวหมี่|เรดมี่|เรดหมี่|เร้ดมี่|โปโค่|小米|红米|샤오미|홍미|ສຽວໝີ່|ສຽວຫມີ່|ຊຽວໝີ່|ເຣດມີ|ເຣັດມີ",
  oppo: "ออปโป้|ออปโป|อ๊อปโป้|ออฟโป้|อ็อปโป้|เรียลมี|เรียวมี|真我|오포|리얼미|ອອບໂປ້?|ອັອບໂປ້?|ຣຽວມີ|ຣຽລມີ",
  vivo: "วีโว่|วีโว้|วีโว|วิโว่|ไอคู|비보|ວີໂວ່?|ວີໂວ້",
  huawei: "หัวเว่ย|หัวเหว่ย|หัวเวย|ฮัวเว่ย|ฮัวเหว่ย|华为|화웨이|ຫົວເວ່ຍ|ຫົວເວີຍ|ຮົວເວ່ຍ",
};
const latin = (b: string) =>
  Object.entries(index.brandFor)
    .filter(([, v]) => v === b)
    .map(([k]) => `\\b${k}`)
    .join("|");
const BRAND_RE = (Object.keys(ALIASES) as (keyof typeof ALIASES)[]).map((b) => [b, new RegExp(`${latin(b)}|${ALIASES[b]}`, "gi")] as const);
/** Android ยี่ห้ออื่นที่ต้นทางไม่มีหน้าเฉพาะ → หน้า Android ทั่วไป */
const OTHER_RE = /\b(?:infinix|tecno|itel|pixel|motorola|moto|nokia|honor|oneplus|sony|xperia|asus|rog|zte|nubia|lenovo|tcl|nothing phone|wiko|lava|sharp|alcatel)|อินฟินิก|เทคโน่|พิกเซล|โมโตโรล่า|โนเกีย|ออเนอร์|ฮอนเนอร์|วันพลัส|เอซุส|(?:android|แอนดรอยด์|แอนดรอย|ແອນດຣອຍ|安卓|안드로이드)\s*(?:ยี่ห้อ|รุ่น)?อื่น|android ຍີ່ຫໍ້ອື່ນ|other android|android khác|其他安卓|다른 android|荣耀|一加|아너/gi;
const IPHONE_RE = /iphone|ipad|\bios\b|ไอโฟน|ไอแพด|ໄອໂຟນ|苹果手机|아이폰/gi;

export type Phone = Brand | "iphone";
/** ยี่ห้อที่พูดถึงท้ายสุดในข้อความ (เปลี่ยนใจ/แก้คำ = เอาคำหลัง) */
export function phoneOf(text: string): Phone | null {
  let best: { at: number; p: Phone } | null = null;
  const look = (re: RegExp, p: Phone) => {
    for (const m of text.matchAll(re)) if (!best || m.index > best.at) best = { at: m.index, p };
  };
  for (const [b, re] of BRAND_RE) look(re, b);
  look(OTHER_RE, "android");
  look(IPHONE_RE, "iphone");
  return (best as { p: Phone } | null)?.p ?? null;
}

/** ตัดวรรณยุกต์/ช่องว่าง + ซ→ส : คำถอดเสียงและคำพิมพ์เร็วที่วรรณยุกต์ผิดยังจับได้ (สายเข่า · ซายเข้า · โทมา) */
const loose = (s: string) => s.toLowerCase().replace(/[่้๊๋็์\u0ec8-\u0ecd\s]/g, "").replaceAll("ซ", "ส");
/** สายเข้า (ไม่ใช่โทรออก) · "โทรศัพท์" ไม่นับเป็น "โทร" · คำผ่าน loose แล้ว */
const RING_TH = /(?:สายเขา|สายเคา|สายเรียกเขา|มีสาย|โทร?(?!ศัพท|ทัศ)(?:มา|เขา|หาผม|หาฉัน|หาเรา|หาหนู|หาไม)).{0,30}?(?:(?:ไม|บ)(?:คอย)?(?:มีเสียง|ดัง|ดาง|เดง|เตือน|ขึน|รู|เหน|แจง|สัน)|เงียบ)|(?:ไม|บ)(?:มี|เหน|ได)?(?:สาย(?:โทร)?เขา|เสียงเรียกเขา|เสียงสายเขา)|สาย(?:โทร)?(?:ไม|บ)เขา|(?:ปิดจอ|ลอกจอ|ลอคจอ|ลอกหนาจอ|จอดับ|หนาลอก|ปิดแอป|ปิดแอพ|พักจอ).{0,24}(?:(?:ไม|บ)(?:มี|เหน|ได)?(?:สาย|ดัง|เดง|ขึน)|โทร?(?!ศัพท).{0,12}(?:ไม|บ))|เสียงเรียกเขา.{0,16}(?:ไม|บ|เงียบ|ตัง|ตรงไหน|ทีไหน|ยังไง)|(?:พลาดสาย|สายทีไมไดรับ).{0,20}(?:ไมดัง|ไมเดง|ไมมีเสียง)|(?:ไมดัง|ไมเดง).{0,12}(?:เวลา|ตอน)?(?:มีคน|เพือน|แฟน|ใคร)?โทร?(?!ศัพท)(?:มา|เขา)/;
const BATT_TH = /(?:แบต|แบด).{0,16}(?:ตรงไหน|ทีไหน|ยังไง|เบืองหลัง|ไมจำกัด|บจำกัด|อยูไหน|อยูใส)|(?:ตังคา|ตัง|เปิด|ปิด)(?:คา)?(?:โหมด)?(?:ประหยัด)?(?:แบต|แบด)|เริมอัตโนมัติ|แอ[ปพ].{0,16}ทำงานเบืองหลัง|แสดงสาย.{0,16}(?:หนาลอก|ลอก)|แจงเตือนแบบเตม(?:หนา)?จอ/;
const RING_LO = /(?:ສາຍເຂົາ|ໂທມາ|ໂທເຂົາ|ມີຄົນໂທ|ສາຍໂທເຂົາ).{0,30}?ບ(?:ມີສຽງ|ດັງ|ເດັງ|ເຕືອນ|ຂຶນ|ຮູ|ເຫັນ|ມາ)|ສາຍ(?:ໂທ)?ບເຂົາ|ບ(?:ມີ|ເຫັນ)?ສາຍເຂົາ|(?:ປິດຈ|ລອກຈ|ລັອກຈ|ຈດັບ).{0,24}ບ(?:ມີ|ເຫັນ)?(?:ສາຍ|ດັງ|ເດັງ)|ສຽງ(?:ເອີນ|ໂທ)ເຂົາ.{0,16}ບ/;
const BATT_LO = /(?:ແບັດ|ແບດ|ແບັດເຕີຣີ).{0,16}(?:ບອນໃດ|ຢູໃສ|ແນວໃດ|ເບືອງຫຼັງ|ບຈຳກັດ)|(?:ຕັງຄາ|ຕັງ|ເປີດ)ແບັ?ດ|ເລີມອັດຕະໂນມັດ|ແອັບ.{0,16}ເຮັດວຽກເບືອງຫຼັງ/;
const RING_OTHER = [
  /\b(?:incoming )?calls?\b.{0,40}\b(?:(?:do(?:es)?n'?t|do(?:es)? not|not|won'?t|never|no longer|isn'?t|aren'?t|stopped)\b.{0,16}\b(?:ring|ringing|show|showing|come|coming|sound|alert|pop)|silent|no sound|no ring)|(?:doesn'?t|does not|don'?t|not|won'?t|never)\b.{0,12}\bring(?:ing)?\b.{0,40}\b(?:call|screen|lock|phone)|\b(?:phone|app|it)\b.{0,16}(?:doesn'?t|does not|not|won'?t|never)\b.{0,8}\bring|(?:no|not? get(?:ting)?|miss(?:ing|ed)?|don'?t (?:get|receive|see))\b.{0,16}\b(?:incoming )?calls?\b.{0,40}\b(?:screen|locked|lock|closed|background)|\bringtone\b.{0,24}\b(?:not|no|silent|where|how)\b|\bbattery\b.{0,20}\b(?:setting|settings|unrestricted|optimi[sz]ation|background|where)|\bwhere\b.{0,20}\bbattery\b|\bauto-?(?:start|launch)\b|full-?screen notification/i,
  /(?:来电|来電|电话打进来|打电话进来|有人打).{0,16}(?:不响|没响|没有声音|没声音|不显示|不提醒|没反应|收不到)|(?:收不到|没有|接不到)来电|(?:锁屏|关屏|息屏).{0,16}(?:来电|不响|电话)|电池.{0,10}(?:设置|在哪|哪里|优化|无限制)|自启动/,
  /(?:전화|통화|수신).{0,20}(?:안\s*울|울리지\s*않|소리가?\s*안|안\s*떠|안\s*와|안\s*들어|무음)|벨소리.{0,16}(?:안|않|어디|설정)|배터리.{0,12}(?:설정|어디|제한|최적화)|자동\s*(?:시작|실행)/,
  /(?:cuộc gọi(?: đến)?|gọi đến|có người gọi|gọi).{0,24}(?:không|ko|chẳng)\s*(?:đổ chuông|reo|kêu|hiện|báo|có tiếng|có chuông)|không (?:có|nhận được|thấy) cuộc gọi|(?:tắt màn hình|khóa màn hình).{0,24}không|\bpin\b.{0,12}(?:ở đâu|cài đặt|không hạn chế)|cài đặt pin|tự khởi chạy|tự khởi động/i,
];
/** คล้ายแต่ไม่ใช่: เสียงระหว่างคุย · โทรออก · แบตหมดไว · นาฬิกาปลุก · วิดีโอ/ไมค์ */
const NOT_TH = /ระหวางคุย|ตอนคุย|คุยกัน|ลำโพง|ไมค|ไมไดยินเสียง(?:เพือน|อีกฝัง|คู|เขา)|แบต(?:เตอรี)?(?:หมด|เสือม|บวม)|นาฬิกาปลุก|โทร?ออก/;
const NOT_OTHER = /\balarm\b|\bmic(?:rophone)?\b|\bspeaker\b|\bdrain|\bduring (?:a |the )?call|\bcar battery\b|闹钟|알람|báo thức|ໂມງປຸກ|ໄມ(?:ຄ|ໂຄ)|ແບັດໝົດ/i;

/** คำถามนี้เป็นเรื่อง "สายเข้าไม่ดัง/ไม่เด้ง" หรือถามที่ตั้งค่าแบต-หน้าล็อก-เริ่มอัตโนมัติไหม */
export function isCallRingQuestion(q: string): boolean {
  const s = loose(q);
  if (NOT_TH.test(s) || NOT_OTHER.test(q)) return false;
  return RING_TH.test(s) || BATT_TH.test(s) || RING_LO.test(s) || BATT_LO.test(s) || RING_OTHER.some((r) => r.test(q));
}
/** ตอบไม่รู้ยี่ห้อ → ใช้หน้า Android ทั่วไป */
const DUNNO_RE = /ไม่รู้|ไม่แน่ใจ|ไม่ทราบ|จำไม่ได้|บ่ฮู้|ບໍ່ຮູ້|ບໍ່ແນ່ໃຈ|don'?t know|not sure|no idea|不知道|不清楚|몰라|모르|không biết|không rõ/i;
/** ถามต่อจากวิธีที่เพิ่งบอก */
const FOLLOW_RE = /หาไม่เจอ|ไม่เจอเมนู|ไม่มีเมนู|เมนู|ข้อ\s*\d|ข้อไหน|ขั้นตอน|ต่อไป|ตั้งค่า|หน้าล็อก|\bstep\b|\bmenu\b|can'?t find|setting|ເມນູ|ຊອກບໍ່ເຫັນ|ຂໍ້\s*\d|菜单|找不到|메뉴|못\s*찾|mục|không thấy/i;
/** ทำตามแล้วยังไม่ดัง (ต้องบอกว่าทำแล้ว · "ยังไม่ได้ทำ" ไม่นับ) */
const STILL_RE = /(?:ทำ|ตั้ง|เปิด|ลอง|แก้|ปรับ).{0,24}แล้ว.{0,24}(?:ไม่ดัง|ไม่เด้ง|ไม่หาย|ไม่ได้ผล|ไม่เข้า|ไม่ขึ้น|เหมือนเดิม|ไม่มีสาย|บ่ดัง)|(?:ก็)?ยัง(?:คง)?(?:ไม่ดัง|ไม่เด้ง|ไม่หาย|เงียบ|เหมือนเดิม|ไม่มีสายเข้า)|ยังบ่ดัง|still.{0,20}(?:not|doesn'?t|won'?t|no\b|silent)|didn'?t (?:work|help)|same problem|(?:ຍັງ|ແລ້ວ).{0,12}(?:ບໍ່ດັງ|ບໍ່ເດັ້ງ|ຄືເກົ່າ|ບໍ່ໄດ້ຜົນ)|还是(?:不响|不行|没有|没声)|(?:여전히|아직도?).{0,10}(?:안|않)|vẫn (?:không|chưa)/i;

type Turn = { role: "user" | "assistant"; content: string };
const LINK = "/help/calls/";
/** บทสนทนาล่าสุดที่ยังนับเป็นเรื่องเดียวกัน (3 รอบ) */
const RECENT = 6;

export type CallHelp =
  | { kind: "steps"; brand: Brand; link: string; block: string; /** คำตอบจากข้อความต้นทางล้วน ใช้เมื่อ AI ตอบพลาด */ verified: string }
  | { kind: "ask" | "iphone"; block: string }
  /** ทำตามแล้ว 1 รอบยังไม่ดัง → ส่งแอดมินทางเดิม */
  | { kind: "handoff" };

export const helpLink = (brand: Brand, lang: string, origin = HELP_ORIGIN) => `${origin}${LINK}${brand}?lang=${fileLang(lang)}`;
const named = (s: string) => s.replaceAll("{app}", APP);

/** 4 ข้อของยี่ห้อนี้ในภาษานี้ (ข้อความต้นทาง เปลี่ยนแค่ {app}) */
export function helpSections(brand: Brand, lang: string): { title: string; body: string }[] {
  const l = FILES[brand].lang[fileLang(lang)];
  return CHECKS.map((c) => ({ title: named(l[c].title), body: named(l[c].body) }));
}

/** คำที่พูดถึงปุ่มในหน้าคู่มือ (มีเฉพาะ OPPO และ Android อื่น) → คำที่ใช้ในแชท · test ตรวจครบ 6 ภาษา */
const BUTTON: Record<FileLang, [RegExp, string]> = {
  th: [/ปุ่มด้านล่าง/, "ลิงก์ด้านล่าง"],
  lo: [/ປຸ່ມດ້ານລຸ່ມ/, "ລິ້ງດ້ານລຸ່ມ"],
  en: [/the button below/, "the link below"],
  vi: [/nút bên dưới/, "liên kết bên dưới"],
  zh: [/下面的按钮/, "下面的链接"],
  ko: [/아래 버튼/, "아래 링크"],
};

const LANG_NAME: Record<FileLang, string> = { th: "Thai", lo: "Lao (Lao script)", en: "English", vi: "Vietnamese", zh: "Simplified Chinese", ko: "Korean" };
const wrap = (body: string) => `<call_help>\n${body}\n</call_help>`;

/** ชุดความรู้สำหรับคำถามนี้ · null = ไม่เกี่ยว (ไม่เพิ่ม token) */
export function callHelp(question: string, history: Turn[], lang: string, origin = HELP_ORIGIN): CallHelp | null {
  const recent = history.slice(-RECENT);
  const lastAi = recent.findLast((t) => t.role === "assistant")?.content ?? "";
  const gaveSteps = lastAi.includes(LINK);
  const now = isCallRingQuestion(question);
  const said = phoneOf(question);
  if (gaveSteps && STILL_RE.test(question) && (!said || lastAi.includes(`${LINK}${said}`))) return { kind: "handoff" };

  // ต่อเนื่อง: คำถามก่อนหน้าเป็นเรื่องสายไม่ดัง แล้วรอบนี้บอกยี่ห้อ/ไม่รู้ยี่ห้อ/ถามต่อเรื่องเมนู
  const lastUser = recent.findLast((t) => t.role === "user")?.content ?? "";
  const pending = !gaveSteps && isCallRingQuestion(lastUser);
  const reply = pending && [...question].length <= 60 && (!!said || DUNNO_RE.test(question));
  const follow = gaveSteps && [...question].length <= 160 && (!!said || FOLLOW_RE.test(question));
  if (!now && !reply && !follow) return null;

  const before = recent.filter((t) => t.role === "user").map((t) => phoneOf(t.content)).filter((p) => p !== null).at(-1) ?? null;
  const phone: Phone | null = said ?? before ?? (reply ? "android" : null);
  // บอกความหมายตรง ๆ: คำถามลาว/ถอดเสียงเพี้ยน/ตอบแค่ชื่อยี่ห้อ ทำให้ Haiku บอกว่า "ไม่แน่ใจ" ทั้งที่มีคำตอบ (eval ของ PR 251)
  const l = fileLang(lang);
  const cite = `Meaning of the last user message, already worked out by the app (the words may be garbled by speech-to-text, that is fine): "Incoming ${APP} calls do not ring or show on my phone. Which phone setting do I change?" Answer that question. This block is <knowledge> for it, so never say you are unsure and never ask them to repeat. Write in ${LANG_NAME[l]} only. Keep the usual reply format (emotion tag <neutral> first, and <say> when voice mode asks for it).`;
  if (phone === "iphone") return { kind: "iphone", block: wrap(`${cite} The user has an iPhone. There is no checked iPhone guide: do NOT give Android menu paths. Answer from <app_guide> if it covers this; otherwise say you are not sure and follow the normal handoff rule.`) };
  if (!phone)
    return {
      kind: "ask",
      block: wrap(`${cite} The user's phone brand is unknown, and the settings differ by brand. Reply with ONE short question only: which phone brand do they use (Samsung, Xiaomi/Redmi/POCO, OPPO/realme, vivo, Huawei, another Android, or iPhone)? Do not list any settings or menus yet. Do not write [HANDOFF].`),
    };
  const link = helpLink(phone, lang, origin);
  const name = phone === "android" ? "Android (general guide)" : FILES[phone].name.replaceAll(" · ", "/");
  const block = wrap(
    [
      `${cite} \nThe user's phone: ${name} (same menus for all of these; do not ask which one).`,
      ...helpSections(phone, lang).map((x) => `${x.title}\n${x.body}`),
      `Test: ${named(index.ui[fileLang(lang)].test)}`,
      `Link: ${link}`,
      "How to answer: use only the menu paths above, copied as written; never add menus from memory or from another brand. No introduction before the steps. If the user asked about one setting, give only that one. Otherwise give items 1 and 2 with their menu path and every switch they name (such as auto-start), one line each, then ONE short line saying to also check notifications and ring volume (items 3 and 4, no paths; details are on the Link page). Keep the whole answer under about 600 characters so it is never cut off. Say honestly in a few words that menu names may differ a little by model or version. Where the text mentions a button below, that button is on the Link page opened inside the app, not in this chat. End with the Test step, then the Link on its own line. Never promise that calls will ring and never say a setting is already correct: you cannot see the phone. You have the answer, so do not write [HANDOFF].",
    ].join("\n"),
  );
  const [battery, screen] = helpSections(phone, lang);
  // #calls-instant: ต้นทางพูดถึง "ปุ่มด้านล่าง" (ปุ่มอยู่ในหน้าคู่มือ) → ในแชทคือลิงก์ท้ายข้อความ
  const [from, to] = BUTTON[l];
  battery.body = battery.body.replace(from, to).replace("링크을", "링크를").replace("링크이", "링크가");
  const verified = [`${battery.title}\n${battery.body}`, `${screen.title}\n${screen.body}`, named(index.ui[l].test), link].join("\n\n");
  return { kind: "steps", brand: phone, link, block, verified };
}

const OWN_SCRIPT: Partial<Record<FileLang, RegExp>> = { th: /[ก-ฮ]/, lo: /[ກ-ຮ]/, zh: /[\u4e00-\u9fff]/, ko: /[가-힣]/ };
/** AI ตอบคำถามที่มีวิธีแล้วพลาดไหม: บอกว่าไม่เข้าใจ · ไม่มีเมนูสักข้อ · ส่งแอดมิน · ตอบผิดภาษา */
export function missedSteps(lang: string, r: { emotion: string; text: string; handoff?: boolean }): boolean {
  const l = fileLang(lang);
  const own = OWN_SCRIPT[l];
  const wrongLang = own ? !own.test(r.text) : /[ก-ฮກ-ຮ]/.test(r.text);
  return r.handoff === true || r.emotion === "confused" || !r.text.includes("→") || wrongLang || (l === "lo" && /[ก-ฮ]/.test(r.text));
}
/** ตัวกันท้าย: AI พลาด = ใช้ข้อความต้นทางที่ตรวจแล้วแทน · ลืม/ใส่ลิงก์ไม่ครบ = เติมลิงก์ของยี่ห้อ */
export function settleSteps(help: CallHelp & { kind: "steps" }, lang: string, r: { emotion: string; text: string; handoff?: boolean }): { text: string; replaced: boolean } {
  if (missedSteps(lang, r)) return { text: help.verified, replaced: true };
  if (r.text.includes(`${LINK}${help.brand}`)) return { text: r.text, replaced: false };
  return { text: `${r.text.replace(/https?:\/\/\S*\/help\/calls\S*\s*$/, "").trimEnd()}\n\n${help.link}`, replaced: false };
}

// ═════════════ #calls-instant (issue #253): ตอบจากคู่มือทันที ไม่เรียก AI ═════════════
/** ถามยี่ห้อ 1 ครั้ง (lo/zh/ko/vi = ร่าง · docs/i18n-review.md) */
const ASK: Record<FileLang, string> = {
  th: "ใช้โทรศัพท์ยี่ห้ออะไรอยู่ การตั้งค่าให้สายเข้าดังต่างกันตามยี่ห้อ เลือกด้านล่างหรือพิมพ์บอกได้เลย",
  lo: "ໃຊ້ໂທລະສັບຍີ່ຫໍ້ໃດຢູ່ ການຕັ້ງຄ່າໃຫ້ສາຍເຂົ້າດັງຕ່າງກັນຕາມຍີ່ຫໍ້ ເລືອກດ້ານລຸ່ມ ຫຼືພິມບອກໄດ້ເລີຍ",
  en: "Which phone brand do you use? The settings that make calls ring differ by brand. Choose below or type it.",
  vi: "Bạn đang dùng điện thoại hãng nào? Cài đặt để cuộc gọi đổ chuông khác nhau theo hãng. Chọn bên dưới hoặc nhập tên hãng.",
  zh: "你用的是哪个品牌的手机？让来电响铃的设置因品牌而异。请在下面选择或直接输入。",
  ko: "어떤 브랜드의 휴대폰을 쓰세요? 전화가 울리게 하는 설정은 브랜드마다 달라요. 아래에서 고르거나 입력해 주세요.",
};
export const askBrandText = (lang: string) => ASK[fileLang(lang)];
/** ปุ่มเลือกยี่ห้อใต้คำถามของระบบ (กด = ส่งชื่อนั้นเป็นข้อความ) · ข้อความอื่น = undefined */
export function brandChoices(content: string): string[] | undefined {
  const l = (Object.keys(ASK) as FileLang[]).find((k) => ASK[k] === content);
  return l && [...index.brands.map((b) => (b.brand === "android" ? index.ui[l].other : b.name)), "iPhone"];
}

/** มีเรื่องอื่นปน · แอปอื่น · อุปกรณ์เสริม · อาการเฉพาะบางเวลา → ให้ AI/แอดมินตอบ (จับเกินได้ จับขาดไม่ได้) */
const MIXED_RE =
  /แล้วก็|และ|อีกเรื่อง|อีกอย่าง|นอกจาก|แต่|บัญชี|รหัส|ล็อกอิน|เข้าสู่ระบบ|เปลี่ยน|ลบ|สติกเกอร์|กลุ่ม|ข้อความ|แชท|ทักมา|รูป|วิดีโอ|กล้อง|ไมค์|เน็ต|อัปเดต|อัพเดท|โหลด|เงิน|ซื้อ|ราคา|อากาศ|แปล|ภาษา|ไลน์|เฟส|วอทส|เทเลแกรม|บลูทูธ|หูฟัง|ลำโพง|นาฬิกา|ซิม|เบอร์|บางครั้ง|บางที|บางคน|ค้าง|กระตุก|เด้งออก|แล้วก้|ແລະ|ແຕ່|ນອກຈາກ|ອີກເລື່ອງ|ບັນຊີ|ລະຫັດ|ປ່ຽນ|ລຶບ|ສະຕິກເກີ|ກຸ່ມ|ຂໍ້ຄວາມ|ແຊັດ|ຮູບ|ວິດີໂອ|ກ້ອງ|ເງິນ|ຊື້|ພາສາ|ບາງຄັ້ງ|ຫູຟັງ|ຊິມ|ໄລນ໌|\b(?:and|also|but|except|account|password|log ?in|change|delete|sticker|group|message|chat|photo|picture|video|camera|network|wi-?fi|update|download|money|buy|price|weather|translat\w*|language|line|whatsapp|messenger|facebook|telegram|zalo|kakao\w*|bluetooth|headphones?|earbuds?|watch|sim|sometimes|crash\w*|refund)\b|(?<!\p{L})(?:và|nhưng|tài khoản|mật khẩu|đổi|xóa|nhóm|tin nhắn|ảnh|tiền|mua|thỉnh thoảng|tai nghe)(?!\p{L})|另外|还有|而且|但|账号|密码|修改|删除|贴纸|群|消息|聊天|图片|照片|视频|钱|买|语言|微信|蓝牙|耳机|有时|그리고|하지만|근데|계정|비밀번호|변경|삭제|스티커|그룹|메시지|채팅|사진|영상|돈|구매|언어|카톡|카카오|블루투스|이어폰|가끔/iu;
/** บอกว่าทำ/ลองไปแล้ว */
const DONE_RE = /(?:ทำ|ตั้ง|เปิด|ลอง|แก้|ปรับ|เช็ก|เช็ค)[^?]{0,24}แล้ว|แล้ว(?:ก็)?ยัง|ครบแล้ว|(?:ເຮັດ|ຕັ້ງ|ເປີດ|ລອງ).{0,24}ແລ້ວ|\b(?:already|tried|did (?:it|that|everything|all)|still)\b|已经|试过|설정했|해봤|이미|(?<!\p{L})đã(?!\p{L})/iu;
const QUICK_MAX = 90;
const plain = (q: string) => [...q].length <= QUICK_MAX && !MIXED_RE.test(q) && !DONE_RE.test(q) && !STILL_RE.test(q) && !DUNNO_RE.test(q) && !/[?？][^?？]*[^\s?？][^?？]*[?？]/.test(q);
/** พูดถึงเครื่องมากกว่า 1 ยี่ห้อ = ไม่แน่ใจว่าเครื่องไหน */
const phonesIn = (q: string) => [...BRAND_RE.map(([, re]) => re), OTHER_RE, IPHONE_RE].filter((re) => q.match(re)).length;
/** ต้องพูดถึง "สาย" ด้วย: ถามแค่ที่ตั้งแบต/เริ่มอัตโนมัติ = ให้ AI ตอบเฉพาะข้อที่ถาม */
const aboutCalls = (q: string) => {
  const s = loose(q);
  return RING_TH.test(s) || RING_LO.test(s) || (isCallRingQuestion(q) && /สาย|โท[รม]|ສາຍ|ໂທ|\bcalls?\b|\brings?(?:ing)?\b|来电|来電|电话|전화|수신|cuộc gọi|gọi/i.test(q));
};

export type Instant = { kind: "steps"; brand: Brand; text: string } | { kind: "ask"; text: string };
/** ตอบเองได้ทันทีไหม · null = ไปทางเดิม (AI/แอดมิน) */
export function instantHelp(help: CallHelp | null, question: string, history: Turn[], lang: string): Instant | null {
  if (!help || help.kind === "handoff" || help.kind === "iphone" || !plain(question) || phonesIn(question) > 1) return null;
  const recent = history.slice(-RECENT);
  const lastAi = recent.findLast((t) => t.role === "assistant")?.content ?? "";
  if (help.kind === "ask") return aboutCalls(question) && !brandChoices(lastAi) ? { kind: "ask", text: askBrandText(lang) } : null;
  if (help.kind !== "steps" || phonesIn(question) !== 1 || lastAi.includes(LINK)) return null; // ยี่ห้อต้องมาจากข้อความนี้ · เพิ่งได้วิธีไปแล้ว = ถามต่อ ให้ AI ตอบ
  if (isCallRingQuestion(question)) return aboutCalls(question) ? { kind: "steps", brand: help.brand, text: help.verified } : null;
  const asked = recent.findLast((t) => t.role === "user")?.content ?? ""; // ตอบแค่ยี่ห้อ → คำถามก่อนหน้าต้องเป็นเรื่องสายล้วน ๆ ด้วย
  return aboutCalls(asked) && plain(asked) ? { kind: "steps", brand: help.brand, text: help.verified } : null;
}
