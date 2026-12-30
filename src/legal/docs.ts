/**
 * ร่างหน้ากฎหมาย (#esport-safety ข้อ 6) — **ร่าง ยังไม่ใช่ฉบับจริง ต้องให้ทนายตรวจก่อนเบต้า** · ห้ามเผยแพร่เป็นฉบับจริง
 * ผู้ให้บริการ: HASHBX GLOBAL COMPANY LIMITED · เปลี่ยนข้อความ = เพิ่มเวอร์ชันใหม่ (การยอมรับผูกกับเวอร์ชัน)
 */
export type LegalDoc = "privacy" | "terms" | "guidelines";
/** r2 (#esport-teen-relay): เพิ่มหัวข้อการโทร (ผู้เยาว์ผ่านเซิร์ฟเวอร์เสมอ) + ตัด user agent ออกจากข้อมูลจราจร
 * r3 (#esport-no-discord): เลิกใช้ล็อกอินอื่นนอกจาก Google + ลิงก์อีเมล → ตัดชื่อบริการนั้นออก ถ้อยคำอื่นไม่เปลี่ยน
 * r4 (#arena-no-age-step-ก · Kelvin ตัดสิน ก 8 ธ.ค.): ไม่ถามวันเกิด → ยืนยันอายุตอนเข้าใช้ (บรรทัดใต้ปุ่มเข้าสู่ระบบ) · ไม่รู้อายุ = ถือเป็นผู้เยาว์ · ร่าง รอทนายตรวจ
 * r5 (#arena-age-jit-ก · Kelvin 8 ธ.ค. 22:4x): ถามวันเกิดตอนจะใช้ครั้งแรก (ค้นหา/ขอเพื่อน/DM คนแปลกหน้า · ห้อง 18+) แล้วใช้กฎตามอายุจริง
 * r6 (#call-history-legal-ก · Kelvin 28 ธ.ค. 00:17): ข้อมูลที่เก็บ — ประวัติสายที่ไม่ได้รับ → ประวัติการโทร (สายที่ไม่ได้รับ + สายที่รับแล้วพร้อมความยาว) · ถ้อยคำอื่นไม่เปลี่ยน · ร่าง รอทนายตรวจ
 * r7 (#brand-aaiixz-chat · Kelvin เลือกแบบ ก 27 ธ.ค. 22:35): เปลี่ยนชื่อแอป AaiixZ Arena → AaiixZ Chat เท่านั้น (โดเมนเดิม) ถ้อยคำอื่นไม่เปลี่ยน · ผู้ใช้เดิมไม่ต้องกดยอมรับใหม่
 * r8 (#legal-label-off · Kelvin ตัดสิน 29 ธ.ค. 16:36): เอาป้ายร่างออกจากหน้าเว็บ · **ทนายยังไม่ตรวจ** · สาระไม่เปลี่ยน · ผู้ใช้เดิมไม่ต้องกดยอมรับใหม่
 * r9 (#timeline-open · Kelvin เลือกทาง ก 29 ธ.ค. 21:13): ข้อมูลที่เก็บ — เพิ่มข้อ "ไทม์ไลน์" 1 ข้อ (ถ้อยคำตามใบสั่ง issue #239) · ถ้อยคำอื่นไม่เปลี่ยน · **ทนายยังไม่ตรวจ** · ผู้ใช้เดิมไม่ต้องกดยอมรับใหม่ */
export const LEGAL_VERSION = "2026-12-29-r9";
export const PROVIDER = { name: "HASHBX GLOBAL COMPANY LIMITED", address: "78 Soi Phahonyothin 33, Lat Yao, Chatuchak, Bangkok 10900" };

type Section = { h: string; p: string[] };
type Doc = { title: string; sections: Section[] };

export const LEGAL: Record<LegalDoc, { th: Doc; en: Doc }> = {
  privacy: {
    th: {
      title: "นโยบายความเป็นส่วนตัว",
      sections: [
        { h: "ผู้ควบคุมข้อมูล", p: [`${PROVIDER.name} (“เรา”) ${PROVIDER.address} ให้บริการ AaiixZ Chat (arena.aaiixz.com)`] },
        { h: "ข้อมูลที่เก็บ", p: ["อีเมล, บัญชีที่ใช้ล็อกอิน (Google), โซนประเทศ, ชื่อผู้ใช้/ชื่อที่แสดง", "การยืนยันอายุ: ตอนสมัคร/เข้าสู่ระบบเราไม่ถามวันเกิด — การเข้าสู่ระบบถือว่าคุณยืนยันว่าอายุ 13 ปีขึ้นไป (ต่ำกว่า 20 ปีได้รับความยินยอมจากผู้ปกครองแล้ว)", "วันเกิด: ถามครั้งแรกเมื่อคุณจะค้นหาหรือขอเป็นเพื่อน/ส่งข้อความหาคนที่ยังไม่รู้จัก เปิดรับข้อความจากคนแปลกหน้า หรือเข้าห้อง 18+ — ตั้งได้ครั้งเดียว ไม่แสดงให้ผู้อื่น ใช้กำหนดการตั้งค่าความปลอดภัยตามอายุ · วันเกิดที่เคยให้ไว้ก่อนหน้านี้ยังเก็บไว้", "เวลาที่เห็นล่าสุด (แสดงให้คู่สนทนาเฉพาะเมื่อคุณเปิดแสดงสถานะออนไลน์) และประวัติการโทรในแชท (สายที่ไม่ได้รับ และสายที่รับแล้วพร้อมความยาวสาย)", "ข้อความ รูป สติกเกอร์ที่คุณส่ง, เซิร์ฟเวอร์/ห้องที่เข้าร่วม, เกมที่เล่น/เกมโปรด, โพสต์หาทีม, รายงานที่ส่ง", "ผู้ใช้โซนไทยอายุ 13–19 ปี: อีเมลผู้ปกครอง เวลาและเวอร์ชันข้อความที่ผู้ปกครองยินยอม", "ข้อมูลจราจรคอมพิวเตอร์ต่อการเข้าสู่ระบบ: IP, เวลาเริ่ม/จบ (ตาม พ.ร.บ.คอมพิวเตอร์ ม.26) เก็บอย่างน้อย 90 วัน แยกจากเนื้อหา", "ไทม์ไลน์: เราเก็บโพสต์ กลุ่มผู้ชมที่คุณเลือก และข้อมูลการชวนเข้าตี้ เพื่อแสดงให้เพื่อนที่คุณอนุญาต เมื่อคุณลบโพสต์ คนอื่นจะไม่เห็นทันที และเราลบออกจากระบบภายในประมาณ 7 วัน เนื้อหาที่ถูกรายงานอาจเก็บไว้นานกว่านั้นเพื่อตรวจสอบ"] },
        { h: "การโทร", p: ["สายโทร 1:1 ระหว่างผู้ใหญ่อาจเชื่อมต่อตรงระหว่างอุปกรณ์ ทำให้คู่สายเห็นที่อยู่ IP ของกันและกัน", "สายที่มีผู้ใช้อายุต่ำกว่า 18 ปี (หรือผู้ใช้โซนไทยอายุต่ำกว่า 20 ปี) หรือผู้ใช้ที่ไม่ได้ให้วันเกิดไว้ และห้องเสียงกลุ่ม ส่งผ่านเซิร์ฟเวอร์ของ Cloudflare เสมอ คู่สายจะไม่เห็น IP ของกัน", "เราไม่บันทึกเสียงหรือภาพจากการโทร"] },
        { h: "วัตถุประสงค์", p: ["ให้บริการแชท/โทร/ชุมชน, ความปลอดภัยของผู้ใช้ (โดยเฉพาะผู้เยาว์), ตรวจสอบรายงาน, ปฏิบัติตามกฎหมาย"] },
        { h: "ไฟล์แนบ", p: ["ไฟล์ที่คุณแนบในแชท (PDF, เอกสาร Office, ข้อความ, เสียง) เก็บในระบบของ Cloudflare ร่วมกับข้อความของห้องนั้น เปิดได้เฉพาะสมาชิกห้องที่ล็อกอิน", "ไฟล์ถูกลบอัตโนมัติเมื่อครบอายุ (ค่าเริ่มต้น 90 วัน) เมื่อคุณลบข้อความ หรือเมื่อลบบัญชี (ชื่อไฟล์/ขนาดอาจเก็บไว้กับข้อความที่ถูกรายงานเพื่อการตรวจสอบ)", "ระบบตรวจชนิดไฟล์จริงแต่ไม่มีการสแกนไวรัส — โปรดเปิดเฉพาะไฟล์จากคนที่ไว้ใจ"] },
        { h: "ผู้ประมวลผลข้อมูล", p: ["Cloudflare (โฮสต์/ฐานข้อมูล/การโทร · Workers AI แปลข้อความในแชทเมื่อคุณกดแปลหรือเปิดแปลอัตโนมัติ และถอดข้อความเสียงเป็นตัวอักษรเมื่อมีคนกด “แสดงข้อความ” (เสียงไม่ออกนอก Cloudflare · ผลถอดลบพร้อมคลิปเมื่อครบ 90 วัน) — ส่งเฉพาะข้อความที่จะแปล ไม่ใช้ฝึกโมเดล · เบราว์เซอร์ที่แปลในเครื่องได้จะไม่ส่งออก), Resend (ส่งอีเมล), Google (ล็อกอินเมื่อคุณเลือก)"] },
        { h: "สิทธิของคุณ", p: ["ดาวน์โหลดข้อมูลของคุณ และลบบัญชีได้เองในหน้าตั้งค่า (ข้อมูลจราจรที่กฎหมายบังคับเก็บจะลบเมื่อครบกำหนด)", "ขอแก้ไข คัดค้าน หรือร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล"] },
        { h: "ระยะเวลาเก็บ", p: ["ข้อมูลบัญชี/ข้อความ: จนกว่าคุณลบบัญชี · ข้อมูลจราจร: 90 วัน (ปรับตามที่กฎหมายกำหนด) · บัญชีที่ผู้ปกครองไม่ยินยอมภายใน 14 วัน: ลบ"] },
      ],
    },
    en: {
      title: "Privacy Policy",
      sections: [
        { h: "Data controller", p: [`${PROVIDER.name} (“we”), ${PROVIDER.address}, operates AaiixZ Chat (arena.aaiixz.com).`] },
        { h: "Data we collect", p: ["Email, login provider (Google), country zone, username/display name", "Age confirmation: we do not ask for your date of birth at sign-up or login — by logging in you confirm you are 13 or older (if under 20, with parental consent)", "Date of birth: asked the first time you search for, add or message someone you don't know, turn on messages from strangers, or open an 18+ room — set once, never shown to others, used for age-based safety settings · a date of birth you gave earlier is kept", "Last-seen time (shown to people you chat with only if you show your online status) and call history in chats (missed calls, and answered calls with their duration)", "Messages, images and stickers you send, servers/rooms you join, games you play, LFG posts, reports you file", "Thailand-zone users aged 13–19: parent email, time and text version of parental consent", "Computer traffic data per login session: IP, start/end time (Thai Computer Crime Act s.26), kept at least 90 days, separate from content", "Timeline: we store your posts, the audience you choose and party invitation details to show them to the friends you allow. When you delete a post, others stop seeing it immediately and we erase it within about 7 days. Reported content may be kept longer for review."] },
        { h: "Calls", p: ["1:1 calls between adults may connect directly between devices, so each side can see the other's IP address", "Calls that include a user under 18 (or a Thailand-zone user under 20) or a user who has not given a date of birth, and group voice rooms, always go through Cloudflare servers, so participants do not see each other's IP address", "We do not record call audio or video"] },
        { h: "Purposes", p: ["Providing chat/calls/community, user safety (especially minors), handling reports, legal compliance"] },
        { h: "File attachments", p: ["Files you attach in chat (PDF, Office documents, text, audio) are stored on Cloudflare together with that room's messages and can only be opened by logged-in room members", "Files are deleted automatically when they expire (90 days by default), when you delete the message, or when you delete your account (file name/size may be kept with reported messages for review)", "File types are checked but files are not virus-scanned — only open files from people you trust"] },
        { h: "Processors", p: ["Cloudflare (hosting/database/calls · Workers AI translates chat messages when you tap Translate or turn on auto-translate, and transcribes a voice message when someone taps “Show text” (audio stays within Cloudflare · transcripts are deleted with the clip after 90 days) — only the message being translated is sent, not used for training · browsers that translate on-device send nothing), Resend (email), Google (login when you choose)"] },
        { h: "Your rights", p: ["Download your data and delete your account in Settings (legally required traffic data is deleted when its retention ends)", "Request correction, object, or complain to the Thai PDPC"] },
        { h: "Retention", p: ["Account/messages: until you delete your account · Traffic data: 90 days (or as the law requires) · Accounts without parental consent within 14 days: deleted"] },
      ],
    },
  },
  terms: {
    th: {
      title: "ข้อกำหนดการใช้งาน",
      sections: [
        { h: "ผู้ให้บริการ", p: [`${PROVIDER.name} · บริการอยู่ระหว่างทดสอบ (เบต้า) อาจเปลี่ยนแปลงหรือหยุดได้`] },
        { h: "อายุ", p: ["ต้องมีอายุอย่างน้อย 13 ปี · ผู้ใช้อายุต่ำกว่า 20 ปีต้องได้รับความยินยอมจากผู้ปกครองก่อนใช้งาน", "เราไม่ถามวันเกิด — การเข้าสู่ระบบ/เข้าใช้ ถือว่าคุณยืนยันว่าอายุ 13 ปีขึ้นไป (ต่ำกว่า 20 ปีได้รับความยินยอมจากผู้ปกครองแล้ว) และยอมรับข้อกำหนดนี้และนโยบายความเป็นส่วนตัว", "ครั้งแรกที่คุณจะค้นหาหรือขอเป็นเพื่อน/ส่งข้อความหาคนที่ยังไม่รู้จัก เปิดรับข้อความจากคนแปลกหน้า หรือเข้าห้อง 18+ เราจะถามวันเกิด แล้วใช้กฎตามอายุจริง (ห้อง 18+ เฉพาะอายุ 18 ปีขึ้นไป · ผู้ใช้โซนไทยอายุต่ำกว่า 20 ปีต้องได้รับความยินยอมจากผู้ปกครองก่อนใช้งานต่อ)", "ก่อนให้วันเกิด ใช้การตั้งค่าความปลอดภัยแบบผู้เยาว์ (เช่น ปิดข้อความจากคนแปลกหน้า · โทรผ่านเซิร์ฟเวอร์เสมอ)"] },
        { h: "บัญชี", p: ["ข้อมูลที่ให้ต้องเป็นจริง · ห้ามแอบอ้างผู้อื่น · รักษาบัญชีของคุณเอง"] },
        { h: "เนื้อหา", p: ["คุณรับผิดชอบเนื้อหาที่ส่ง · ต้องทำตามแนวปฏิบัติชุมชน · เราอาจลบเนื้อหา ระงับ หรือปิดบัญชีที่ละเมิด"] },
        { h: "ค่าบริการ", p: ["ปัจจุบันไม่มีค่าบริการ ไม่มีการขาย ไม่มีโฆษณา · กิจกรรม/ทัวร์นาเมนต์บน AaiixZ Chat ไม่มีค่าสมัครและไม่มีรางวัลเงิน"] },
        { h: "ข้อจำกัดความรับผิด", p: ["บริการให้ตามสภาพที่เป็น (as is) ในช่วงทดสอบ"] },
      ],
    },
    en: {
      title: "Terms of Service",
      sections: [
        { h: "Provider", p: [`${PROVIDER.name} · The service is in beta and may change or stop.`] },
        { h: "Age", p: ["You must be at least 13 · Users under 20 need parental consent first", "We do not ask for your date of birth — by logging in or using the service you confirm you are 13 or older (if under 20, with parental consent) and accept these Terms and the Privacy Policy", "The first time you search for, add or message someone you don't know, turn on messages from strangers, or open an 18+ room, we ask for your date of birth and then apply the rules for your actual age (18+ rooms only for 18 and over · Thailand-zone users under 20 need parental consent before continuing)", "Until you give a date of birth, the minor safety settings apply (e.g. no messages from strangers · calls always relayed through servers)"] },
        { h: "Accounts", p: ["Provide true information · No impersonation · Keep your account secure"] },
        { h: "Content", p: ["You are responsible for what you post · Follow the Community Guidelines · We may remove content, suspend or close violating accounts"] },
        { h: "Fees", p: ["No fees, no sales, no ads at this time · Events/tournaments on AaiixZ Chat have no entry fees and no cash prizes"] },
        { h: "Liability", p: ["Provided as is during beta"] },
      ],
    },
  },
  guidelines: {
    th: {
      title: "แนวปฏิบัติชุมชน",
      sections: [
        { h: "เคารพกัน", p: ["ห้ามคุกคาม ข่มขู่ เกลียดชัง เหยียด หรือกลั่นแกล้ง"] },
        { h: "ปกป้องผู้เยาว์", p: ["ห้ามเนื้อหาทางเพศที่เกี่ยวกับผู้เยาว์โดยเด็ดขาด (รายงานทันที) · ห้ามชักชวนผู้เยาว์ไปคุยนอกแพลตฟอร์ม", "ห้อง 18+ ผู้ใช้อายุต่ำกว่า 18 ปีมองไม่เห็น"] },
        { h: "ไม่หลอกลวง", p: ["ห้ามสแปม ฟิชชิง ลิงก์อันตราย ขายของผิดกฎหมาย หรือหลอกเอาบัญชี/ไอเท็ม"] },
        { h: "เนื้อหาผิดกฎหมาย", p: ["ห้ามเนื้อหาที่ผิดกฎหมายไทย รวมถึงการละเมิดลิขสิทธิ์"] },
        { h: "การบังคับใช้", p: ["แอดมินเซิร์ฟเวอร์ลบข้อความ ปิดเสียงชั่วคราว หรือแบนได้ · ทีมงานตรวจรายงานและอาจระงับบัญชี"] },
      ],
    },
    en: {
      title: "Community Guidelines",
      sections: [
        { h: "Respect", p: ["No harassment, threats, hate, discrimination or bullying"] },
        { h: "Protect minors", p: ["Zero tolerance for sexual content involving minors (report immediately) · Do not lure minors off-platform", "18+ rooms are invisible to users under 18"] },
        { h: "No scams", p: ["No spam, phishing, dangerous links, illegal sales, or account/item scams"] },
        { h: "Illegal content", p: ["Nothing illegal under Thai law, including copyright infringement"] },
        { h: "Enforcement", p: ["Server admins can delete messages, time out or ban · Our team reviews reports and may suspend accounts"] },
      ],
    },
  },
};
