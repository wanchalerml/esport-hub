# รายการคำแปลให้คนตรวจ (#esport-i18n)

> ภาษาจีนตัวย่อ / เกาหลี / ลาว ใน `src/i18n/locales/{zh-Hans,ko,lo}.ts` = **machine draft** (DEV ร่าง ไม่ได้ใช้บริการแปล) รอเจ้าของภาษาตรวจ
> ไทย/อังกฤษ = ต้นฉบับ · ข้อความกฎหมาย (/privacy /terms /guidelines, ยินยอมผู้ปกครอง, อีเมลผู้ปกครอง) **ไม่แปล** — ภาษาอื่นแสดงฉบับอังกฤษ + บรรทัดแจ้ง (`legalFallbackNote`) ว่าฉบับที่มีผลคือไทย/อังกฤษ

**วิธีตรวจ:** ให้ผู้ตรวจดูตารางคำสำคัญด้านล่างก่อน (เมนู/ปุ่ม/ข้อความความปลอดภัย) แล้วค่อยไล่ทั้งไฟล์ · แก้ = แก้ค่าในไฟล์ภาษานั้นตรง ๆ (key ห้ามเปลี่ยน — `pnpm test` ตรวจว่า key ครบ 5 ภาษา) · ตรวจเสร็จแล้วเอาป้าย MACHINE DRAFT ออกจากหัวไฟล์ (และแก้ test ใน `test/i18n.test.ts` ตาม)

**คำหยาบเริ่มต้น (migration 0008, แก้ใน /admin ได้):** จีน 操你妈 肏你妈 傻逼 煞笔 他妈的 妈逼 狗日的 王八蛋 · เกาหลี 씨발 시발놈 개새끼 병신 좆까 미친놈 엿먹어 · ลาว ເຫີ້ຍ ຄວຍ ແມ່ເຢັດ ອີ່ຫ່າ — ผู้ตรวจช่วยดูว่าไม่ชนคำปกติ (จับเป็นส่วนของข้อความ) และเพิ่มคำที่ใช้จริง

## #text-size-web (issue #244) — คีย์ใหม่ (machine draft)
`u.textSize.*` · ชื่อขนาด 7 ระดับใช้คำเดียวกับแอป (test ล็อกไว้) · `hint` เป็นของแชทเอง รอตรวจ zh-Hans/ko/lo/vi

## #call-expand-btn (issue #231) — คีย์ใหม่ (machine draft)
`u.callUi.expandShort` (ป้ายปุ่มขยายจอโทร สั้นไม่เกิน ~8 ตัวอักษร)

## 简体中文 (zh-Hans)
| key | English | 简体中文 |
|---|---|---|
| u.navServers | Servers | 服务器 |
| u.navDm | Messages | 私信 |
| u.navDiscover | Discover | 发现 |
| u.navSettings | Settings | 设置 |
| u.navGames | Games | 游戏 |
| u.channels | Channels | 频道 |
| t.send | Send | 发送 |
| t.join | Join | 加入 |
| u.callAudio | Voice call | 语音通话 |
| u.callVideo | Video call | 视频通话 |
| u.hangup | Hang up | 挂断 |
| u.report | Report | 举报 |
| u.block | Block | 屏蔽 |
| u.ban | Ban | 封禁 |
| u.kick | Kick | 踢出 |
| u.timeout10 | Mute 10 min | 禁言 10 分钟 |
| u.deleteAccount | Delete my account | 删除我的账号 |
| u.downloadData | Download my data (JSON) | 下载我的数据（JSON） |
| u.lfgTitle | Looking for group | 找队友 |
| u.reasons.minor_safety | Child safety | 儿童安全 |
| t.safetyNote | Accounts under 18: messages from strangers are always off | 未满 18 岁的账号：始终关闭陌生人私信 |
| u.teenLocked | Not available for accounts under 18 | 未满 18 岁的账号无法使用 |
| t.errors.under_minimum_age | You must be at least 13 years old | 你必须年满 13 岁 |
| t.consentWaitTitle | Waiting for parental consent | 等待家长同意 |
| t.deadlineNote | If consent isn't given by this date, the account and its data will be deleted. | 如果在此日期前未获得同意，该账号及其数据将被删除。 |
| t.suspendedBody | A parent withdrew consent. This account can't be used. | 家长已撤回同意。此账号无法使用。 |
| t.withdrawBtn | Withdraw consent and suspend account | 撤回同意并停用账号 |
| u.nsfwConfirmBody | …Confirm you are 18 or older to enter. | ……请确认你已年满 18 岁后进入。 |
| u.callErrors.relay_unavailable | This call includes a younger user… | 此通话中有年龄较小的用户，为了安全必须经由我们的服务器中转…… |
| t.legalFallbackNote | (only zh/ko/lo) | 此页面暂无中文版本，下方以英文显示；具有效力的是泰文或英文版本。 |

จุดที่ผู้แปลไม่แน่ใจ: suspended = 停用 (หรือ 封停 ถ้าให้ฟังเป็นบทลงโทษ) · t.deleted 消息已删除 (ระบบจริงคือ "ซ่อน") · block 屏蔽 / 拉黑 · markDismissed 驳回 / 忽略 · membersCount 名成员 (ตัวเลขนำหน้า) · description 简介 / 描述 · "younger user" 年龄较小的用户 vs 未达年龄标准的用户 (ตรงกับไทยมากกว่า) · คำว่า 国家/地区区域 / 泰国区 ควรตรวจความอ่อนไหวทางการเมือง

## 한국어 (ko)
| key | English | 한국어 |
|---|---|---|
| navServers | Servers | 서버 |
| navDm | Messages | 메시지 |
| navDiscover | Discover | 탐색 |
| navSettings | Settings | 설정 |
| navGames | Games | 게임 |
| channels | Channels | 채널 |
| send | Send | 보내기 |
| join / joinServer | Join / Join server | 참여 / 서버 참여 |
| callAudio / callVideo | Voice call / Video call | 음성 통화 / 영상 통화 |
| accept / decline / hangup | Accept / Decline / Hang up | 받기 / 거절 / 끊기 |
| lfgTitle / lfgNew | Looking for group / Post LFG | 파티 찾기 / 파티 모집 글쓰기 |
| report | Report | 신고 |
| reasons.minor_safety | Child safety | 아동 안전 |
| block / unblock | Block / Unblock | 차단 / 차단 해제 |
| ban / unban | Ban / Unban | 밴 / 밴 해제 |
| kick | Kick | 추방 |
| timeout10 | Mute 10 min | 10분 채팅 금지 |
| downloadData | Download my data (JSON) | 내 데이터 다운로드 (JSON) |
| deleteAccount | Delete my account | 내 계정 삭제 |
| deleteWarn | …Type DELETE to confirm. | …확인하려면 DELETE를 입력하세요. |
| safetyNote | Accounts under 18: messages from strangers are always off | 18세 미만 계정: 모르는 사람의 메시지는 항상 차단돼요 |
| teenLocked | Not available for accounts under 18 | 18세 미만 계정은 사용할 수 없어요 |
| consentWaitTitle | Waiting for parental consent | 보호자 동의 대기 중 |
| deadlineNote | If consent isn't given by this date, the account and its data will be deleted. | 이 날짜까지 동의하지 않으면 계정과 데이터가 삭제돼요. |
| withdrawBtn | Withdraw consent and suspend account | 동의 철회 및 계정 정지 |
| suspendedBody | A parent withdrew consent. This account can't be used. | 보호자가 동의를 철회했어요. 이 계정은 사용할 수 없어요. |
| errors.under_minimum_age | You must be at least 13 years old | 13세 이상이어야 해요 |
| callErrors.relay_unavailable | This call includes a younger user… | 이 통화에는 미성년 사용자가 있어 안전을 위해 반드시 우리 서버를 거쳐야 하지만… |
| nsfwConfirmBody | …Confirm you are 18 or older to enter. | …입장하려면 18세 이상임을 확인하세요. |
| legalFallbackNote | (only zh/ko/lo) | 이 페이지는 한국어로 제공되지 않아 아래에 영어로 표시돼요. 효력이 있는 버전은 태국어 또는 영어 버전이에요. |

จุดที่ผู้แปลไม่แน่ใจ: ban = 밴 (ภาษาพูด · ทางการใช้ 강퇴/영구 차단) แยกจาก block = 차단 · timeout = 채팅 금지 (ห้ามแชท ไม่ใช่ปิดไมค์) · invitedTo ลำดับคำ · countryZone 국가 지역 · Discover แปลเป็น 탐색 (ถ้าเป็นชื่อหน้าแบรนด์ควรคง Discover) · markDismissed 기각 (ไทยเดิม "ไม่ผิด") · relay_unavailable ใช้ 미성년 (ครอบคลุมไทย <20 ไม่ตรงนัก)

## ພາສາລາວ (lo)
| key | English | ລາວ |
|---|---|---|
| navServers | Servers | ເຊີບເວີ |
| navDm | Messages | ຂໍ້ຄວາມ |
| navDiscover | Discover | ສຳຫຼວດ |
| navGames | Games | ເກມ |
| navSettings | Settings | ຕັ້ງຄ່າ |
| t.login / t.logout | Log in / Log out | ເຂົ້າສູ່ລະບົບ / ອອກຈາກລະບົບ |
| t.send | Send | ສົ່ງ |
| t.join | Join | ເຂົ້າຮ່ວມ |
| callAudio / callVideo | Voice call / Video call | ໂທສຽງ / ໂທວິດີໂອ |
| accept / decline / hangup | Accept / Decline / Hang up | ຮັບສາຍ / ປະຕິເສດ / ວາງສາຍ |
| report | Report | ລາຍງານ |
| block / unblock | Block / Unblock | ບລັອກ / ປົດບລັອກ |
| ban / unban | Ban / Unban | ແບນ / ປົດແບນ |
| kick | Kick | ເຕະອອກ |
| timeout10 | Mute 10 min | ຫ້າມແຊັດ 10 ນາທີ |
| deleteAccount | Delete my account | ລຶບບັນຊີຂອງຂ້ອຍ |
| downloadData | Download my data (JSON) | ດາວໂຫຼດຂໍ້ມູນຂອງຂ້ອຍ (JSON) |
| deleteWarn | …Type DELETE to confirm. | …ພິມ DELETE ເພື່ອຢືນຢັນ. |
| consentWaitTitle | Waiting for parental consent | ກຳລັງລໍຖ້າການຍິນຍອມຈາກຜູ້ປົກຄອງ |
| consentWaitBody | Users in the Thailand zone aged 13–19 need a parent's consent first… | ຜູ້ໃຊ້ໃນໂຊນໄທທີ່ມີອາຍຸ 13–19 ປີ ຕ້ອງໄດ້ຮັບການຍິນຍອມຈາກຜູ້ປົກຄອງກ່ອນ… |
| deadlineNote | If consent isn't given by this date… | ຖ້າບໍ່ໄດ້ຮັບການຍິນຍອມພາຍໃນວັນທີນີ້, ບັນຊີ ແລະ ຂໍ້ມູນຂອງບັນຊີຈະຖືກລຶບ. |
| withdrawBtn | Withdraw consent and suspend account | ຖອນການຍິນຍອມ ແລະ ລະງັບບັນຊີ |
| suspendedBody | A parent withdrew consent… | ຜູ້ປົກຄອງໄດ້ຖອນການຍິນຍອມ. ບັນຊີນີ້ບໍ່ສາມາດໃຊ້ງານໄດ້. |
| safetyNote | Accounts under 18: messages from strangers are always off | ບັນຊີທີ່ອາຍຸຕ່ຳກວ່າ 18 ປີ: ປິດຮັບຂໍ້ຄວາມຈາກຄົນແປກໜ້າສະເໝີ |
| errors.under_minimum_age | You must be at least 13 years old | ເຈົ້າຕ້ອງມີອາຍຸຢ່າງໜ້ອຍ 13 ປີ |
| teenLocked | Not available for accounts under 18 | ບໍ່ສາມາດໃຊ້ໄດ້ສຳລັບບັນຊີທີ່ອາຍຸຕ່ຳກວ່າ 18 ປີ |
| nsfwConfirmBody | …Confirm you are 18 or older to enter. | …ຢືນຢັນວ່າເຈົ້າມີອາຍຸ 18 ປີຂຶ້ນໄປເພື່ອເຂົ້າ. |
| callErrors.relay_unavailable | This call includes a younger user… | ສາຍນີ້ມີຜູ້ໃຊ້ທີ່ອາຍຸນ້ອຍ ຈຶ່ງຕ້ອງຜ່ານເຊີບເວີຂອງພວກເຮົາເພື່ອຄວາມປອດໄພ… |
| reasons.minor_safety | Child safety | ຄວາມປອດໄພຂອງເດັກ |
| legalFallbackNote | (only zh/ko/lo) | ໜ້ານີ້ບໍ່ມີພາສາລາວ. ສະແດງເປັນພາສາອັງກິດຂ້າງລຸ່ມນີ້; ສະບັບທີ່ມີຜົນບັງຄັບໃຊ້ແມ່ນສະບັບພາສາໄທ ຫຼື ພາສາອັງກິດ. |

**ความมั่นใจภาษาลาวต่ำกว่าภาษาอื่น — ควรให้เจ้าของภาษาตรวจทั้งไฟล์** · จุดที่ไม่แน่ใจ: ตัวสะกดคำทับศัพท์ (ບລັອກ, ແບນ, ສະແປມ, ແຣງ, ໂປຣໄຟລ໌, ກິລດ໌, ເບຕ້າ) · timeout = ຫ້າມແຊັດ (ไม่ตรงกับ "ปิดเสียง" ในไทย) · Discover = ສຳຫຼວດ · ສະແປມ / ຂົ່ມເຫັງ / ລົບກວນ · ຂໍ້ມູນການຈະລາຈອນ (traffic data) · สรรพนาม ເຈົ້າ (ผู้ใช้) / ທ່ານ (ผู้ปกครอง) · markDismissed ປັດຕົກ / markDone ສຳເລັດແລ້ວ

## #ios-call-sound (issue #233) — คีย์ใหม่ (machine draft)
`u.iosSound.*` — ขอเจ้าของภาษาตรวจชื่อเมนูของ iPhone ใน `silent` และ `sounds` ให้ตรงกับเครื่องภาษานั้น

## Tiếng Việt (vi) — #arena-lang-vi (7 ธ.ค. 2569)
> machine draft ทั้งไฟล์ `src/i18n/locales/vi.ts` · คู่มือ `src/guide/text/vi.ts` · ข้อความผู้ช่วย AI (`services/support.ts`) · คำค้นสติกเกอร์ · หน้ากฎหมาย/ยินยอม/notice โอนข้อมูลต่างประเทศ = ไม่แปล (แสดงอังกฤษ + `legalFallbackNote`)

| key | English | Tiếng Việt |
|---|---|---|
| u.navServers | Servers | Máy chủ |
| u.navDm | Messages | Tin nhắn |
| u.navDiscover | Discover | Khám phá |
| u.navSettings | Settings | Cài đặt |
| u.navGames | Games | Game |
| u.channels | Channels | Kênh |
| t.send | Send | Gửi |
| t.join | Join | Tham gia |
| u.callAudio | Voice call | Gọi thoại |
| u.callVideo | Video call | Gọi video |
| u.hangup | Hang up | Kết thúc |
| u.report | Report | Báo cáo |
| u.block | Block | Chặn |
| u.ban | Ban | Cấm |
| u.kick | Kick | Đuổi |
| u.timeout10 | Mute 10 min | Cấm chat 10 phút |
| u.deleteAccount | Delete my account | Xóa tài khoản của tôi |
| u.downloadData | Download my data (JSON) | Tải dữ liệu của tôi (JSON) |
| u.teenLocked | Not available for accounts under 18 | Không khả dụng cho tài khoản dưới 18 tuổi |
| t.legalFallbackNote |  | Trang này chưa có tiếng Việt nên được hiển thị bằng tiếng Anh bên dưới. Bản có hiệu lực là |

จุดที่ไม่แน่ใจ: follow/unfollow = Ghim vào chat · timeout = Cấm chat (ไม่ใช่ "Tắt tiếng") · lastSeenAgo = "Hoạt động {t}" · ชื่อเมนูเบราว์เซอร์/iOS ใน installManual / installIosStep2 ("Thêm vào Màn hình chính") ควรเทียบกับเครื่องจริง · สายด่วนเด็กในข้อความผู้ช่วย AI = 111 (ฉุกเฉิน 113/115) · **ยังไม่มีรายการคำหยาบภาษาเวียดนาม** (safety_words CHECK lang ต้องสร้างตารางใหม่ + ต้องมีรายการคำจากผู้ตรวจ)

## #stt-spoken-lang (issue #232) — คีย์ใหม่ (zh-Hans / ko / lo / vi = machine draft)
`u.speechLang.*` (ภาษาที่พูดในข้อความเสียง + ถอดใหม่) — ขอเจ้าของภาษาตรวจ โดยเฉพาะ `help` และ `replace`

## #msg-reply + #msg-react (issue #207 PR 1) — คีย์ใหม่ (zh-Hans / ko / lo / vi = machine draft)
`u.msgReply.*` (ตอบกลับ) · `u.react.*` (อีโมจิ) · `pushN.reacted` / `pushN.reactedMany` (แจ้งเตือนเจ้าของข้อความ) — ขอเจ้าของภาษาตรวจ โดยเฉพาะ `u.react.count` (ตัวอ่านหน้าจอ) และ `pushN.reactedMany`

## #call-stay (issue #231 PR 2) — คีย์ใหม่ (zh-Hans / ko / lo / vi = machine draft)
`u.callStay.*` (กำลังโทรอยู่: โทร/อัดเสียง/เล่นเสียงไม่ได้) · `u.callUi.leaveAsk` (ออกจากแชท = วางสาย) · `in_call` ของคุยเสียงกับผู้ช่วย — ขอเจ้าของภาษาตรวจ

## #chat-search (issue #207 PR 2) — คีย์ใหม่ (zh-Hans / ko / lo / vi = machine draft)
`u.roomSearch.*` (แถบค้นหาในห้อง) — ขอเจ้าของภาษาตรวจ โดยเฉพาะ `count` ({i} จาก {n}) และ `limit`

## #photo-multi (issue #207 PR 3) — คีย์ใหม่ (zh-Hans / ko / lo / vi = machine draft)
`u.photoSend.*` · `u.safetyErrors.unsupported_type` · `u.safetyErrors.photo_expired` — ขอเจ้าของภาษาตรวจ โดยเฉพาะ `failedSome` และ `pos`

## #party-post (issue #226) — คีย์ใหม่ (zh-Hans / ko / lo / vi = machine draft)
`u.timeline.entry` · `u.timeline.emptyHint` (#timeline-open) — ขอเจ้าของภาษาตรวจ

`u.timeline.party.*` — ขอเจ้าของภาษาตรวจ โดยเฉพาะ `meetNote` (คำเตือนนัดเจอตัวจริง) และ `cant` (ต้องเป็นคำกลาง ๆ ไม่บอกเหตุผล)

## #calls-instant (issue #253) — คำถามยี่ห้อโทรศัพท์และคำว่า "ลิงก์ด้านล่าง" (zh-Hans / ko / lo / vi = machine draft)
`ASK` และ `BUTTON` ใน `src/server/ai/call-help.ts` — ขอเจ้าของภาษาตรวจ

## #stickers-3d (issue #254) — คำบนสติกเกอร์ ชื่อชุด และคำค้น (zh-Hans / ko / lo / vi = machine draft)
`src/stickers/stickers-3d.json` (คำ 76 ตัว + ชื่อ 9 ชุด รวมอิ๊กซี่ #mascot-guide) · `src/stickers/keywords-3d.ts` (คำค้น) — ขอเจ้าของภาษาตรวจ โดยเฉพาะลาว: `space-mind` `festival-lunar` `festival-xmas` `work-wait` · แก้คำแล้วทำตาม `design/stickers-3d/README.md`

## #theme-toggle · #glass-ui (issue #260, #252) — การ์ด "หน้าตาแอป" ในตั้งค่า (zh-Hans / ko / lo / vi = machine draft)
คีย์ `u.look` (ชื่อการ์ด · สี 3 แบบ · พื้นผิว 3 แบบ · บรรทัดแนะนำ) ต้องเป็นคำเดียวกับแอป (arena-superapp `src/i18n.ts` คีย์ `look*`) — แก้คำเมื่อไร แก้สองที่ · ขอเจ้าของภาษาตรวจ โดยเฉพาะลาว "ທຶບ" และเกาหลี "앱 모양"

## #ai-name (issue #262) — "คุยกับน้อง AaiixZ" (zh-Hans / ko / lo / vi = machine draft)
`u.sup.title` · `u.sup.entry` · `u.sup.pinned` · `u.settingsAssistant` · `u.asst.settings` · หัวข้อ assistant ใน `src/guide/text/*` · ชื่อเริ่มต้นใน `src/lib/assistant-name.ts` (th "น้อง AaiixZ" · lo "ນ້ອງ AaiixZ" · อื่น "AaiixZ") — ขอเจ้าของภาษาตรวจ

## #links-tap-outside (issue #268) — ถามก่อนเปิดลิงก์จากคนที่ยังไม่ใช่เพื่อน (zh-Hans / ko / lo / vi = machine draft)
`u.linkAsk` ("เปิด {host} ไหม") · `u.linkOpen` ("เปิด") · ข้อความเตือนใต้หัวข้อ = `u.leavingBody` เดิม

`u.callRec.*` (#call-record ขออนุญาตและบันทึกเสียงสาย 1:1) — zh/ko/lo/vi เป็นร่างจากเครื่อง ขอเจ้าของภาษาตรวจ โดยเฉพาะคำขออนุญาต `askTitle` `askNote`

`u.live.*` · `pushN.liveShare/liveArrived` · `msgReply.live/arrived` (#live-location แชร์ตำแหน่งสดและแจ้งว่าถึงแล้ว) — zh/ko/lo/vi เป็นร่างจากเครื่อง รอคนตรวจ

`u.vid.*` (#chat-video-p2p ส่งวิดีโอจากเครื่องถึงเครื่อง) — zh/ko/lo/vi เป็นร่างจากเครื่อง ขอเจ้าของภาษาตรวจ โดยเฉพาะ `direct` (อีกฝั่งอาจเห็น IP) และ `willVanish`

`u.pushN.p*` (#notify-look คำในแจ้งเตือนแทนอิโมจี เช่น "ข้อความเสียง 0:38") — zh/ko/lo/vi เป็นร่างจากเครื่อง ขอเจ้าของภาษาตรวจ
