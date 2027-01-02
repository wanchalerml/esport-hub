# #call-audio-output — เลือกลำโพง / หูฟังโทรศัพท์ / บลูทูธ / หูฟังมีสาย ในสาย (เว็บเท่านั้น ฟรี)

Kelvin 02:49 (Samsung Android, วิดีโอคอล): กด อุปกรณ์เสียง → แผ่น "เบราว์เซอร์นี้สลับเสียงออกจากในเว็บไม่ได้" = ทางตัน

## หลักฐาน (ตรวจก่อนแก้)
| เรื่อง | ที่มา |
| --- | --- |
| `HTMLMediaElement.setSinkId`: Chrome 49 · Edge 17 · Firefox 116 · Safari 18.4 · **Chrome Android = ไม่มี** ("Not available due to a limitation in Android", crbug 41276355) · Firefox Android ไม่มี · Samsung Internet/WebView ตาม Chrome Android | MDN browser-compat-data `api/HTMLMediaElement.json` |
| `selectAudioOutput`: Firefox 116 เท่านั้น | BCD `api/MediaDevices.json` |
| `navigator.audioSession`: Safari / iOS 16.4+ | BCD `api/AudioSession.json` |
| Chrome Android: รายการเสียงออกมีแค่ "default" — "relying on output device selection being controlled by input device selection" | chromium `media/audio/android/audio_manager_android.cc` |
| ไมค์ที่ Chrome Android แจ้ง = "อุปกรณ์สื่อสาร": Speakerphone · Wired headset · Headset earpiece · Bluetooth headset · USB audio | chromium `media/base/android/.../CommunicationDeviceSelector.java` (DEVICE_NAMES) |
| เปิดไมค์ตัวไหน = "switches the device used for all input and output streams with communication usage set" (SetCommunicationDevice) | `audio_manager_android.cc` MakeLowLatencyInputStream |
| ค่าเริ่มของ Chrome Android = หูฟังมีสาย > USB > บลูทูธ > **ลำโพง** (ไม่เคยเริ่มที่หูฟังโทรศัพท์) · Android 12+ ยังแจ้ง earpiece (TYPE_BUILTIN_EARPIECE) | `CommunicationDeviceSelector*.java` selectDefaultDevice / PostS |

## ทำอย่างไร (`src/lib/audio-output.ts`)
1. **sink** — มี setSinkId + อุปกรณ์เสียงออก ≥ 2 → setSinkId ทุก `<audio>/<video>` ของสาย (รวมเสียงสายเข้า) + `AudioContext.setSinkId` (ผู้ช่วย AI)
2. **route** — Android (Chrome/Samsung Internet): เลือกไมค์สื่อสารตามที่ต้องการ (getUserMedia deviceId exact) → `replaceTrack` ในสาย → เสียงออกย้ายตาม · ปิดไมค์อยู่ยังปิดต่อ
3. **iPhone/iPad** — เปิดไมค์อยู่ = Safari ใช้ `PlayAndRecord` + `DefaultToSpeaker` → ออกลำโพงเองหรือหูฟังที่ต่ออยู่ (WebKit `AudioSessionIOS.mm`) · **ห้าม**ตั้ง `audioSession.type = "playback"` ระหว่างสาย (หมวดที่ไม่มีไมค์ = ไมค์ดับ) · ปุ่มสลับขึ้นเฉพาะรุ่นที่มี setSinkId + แจ้ง ≥ 2 อุปกรณ์ (ทาง sink)
4. **pick** — Firefox: แตะ = ตัวเลือกของเบราว์เซอร์
5. ไม่มีทางไหนเลย = **ไม่มีปุ่ม** (ไม่มีแผ่นทางตัน)

UX: แตะ 🔊 = สลับ ลำโพง ↔ ส่วนตัว (บลูทูธ > หูฟังมีสาย > หูฟังโทรศัพท์) ทันที · มี > 2 อุปกรณ์ = ลูกศรมุมปุ่ม / กดค้าง / คลิกขวา / ↑ = รายการ ·
ค่าเริ่มทุกสาย (เสียง วิดีโอ กลุ่ม · โทรออกและรับ) = **ลำโพง** (#call-out-default · Kelvin เลือก ข 2 ม.ค. 2570) · หูฟังต่ออยู่ = หูฟัง · เลือกบนจอสายเข้า = ตามที่เลือก เฉพาะสายนั้น · แนบหูที่เคยเลือกไม่ติดไปสายใหม่ ·
ต่อ/ถอดหูฟังระหว่างสาย (devicechange) = ย้ายไปหูฟังใหม่ / กลับค่าเริ่มเมื่อตัวที่ใช้หายไป

## ตารางความสามารถ
✅ = ทำได้ (ทดสอบอัตโนมัติด้วยอุปกรณ์จำลอง) · 🧪 = ตามซอร์ส/สเปก รอยืนยันมือถือจริง · ⚙️ = ระบบสลับเองเมื่อต่อ/ถอด · ❌ = เว็บทำไม่ได้ (ปุ่มซ่อน)

| เบราว์เซอร์ | ทาง | ลำโพง | หูฟังโทรศัพท์ | บลูทูธ | หูฟังมีสาย |
| --- | --- | --- | --- | --- | --- |
| Android Chrome | route | 🧪 | 🧪 | 🧪 | 🧪 (Wired headset/USB) |
| Samsung Internet | route (Chromium เดียวกัน) | 🧪 | 🧪 | 🧪 | 🧪 |
| เบราว์เซอร์ในแอป Android (WebView: LINE/FB) | route ถ้าแจ้งไมค์สื่อสาร · ไม่งั้นซ่อน | 🧪 | 🧪 | ⚙️ | ⚙️ |
| iPhone/iPad Safari ที่แจ้งเสียงออก ≥ 2 | sink | 🧪 | 🧪 | 🧪 | 🧪 |
| iPhone/iPad รุ่นอื่น / ในแอป iOS | ระบบ | ⚙️ ค่าเริ่ม | ❌ ปุ่มซ่อน | ⚙️ | ⚙️ |
| คอม Chrome / Edge | sink | ✅ | — (ไม่มีในคอม) | ✅ | ✅ |
| คอม Firefox 116+ | sink + pick | ✅ | — | ✅ | ✅ |
| คอม Safari 18.4+ | sink (ถ้าแจ้ง ≥ 2) | 🧪 | — | 🧪 | 🧪 |

## ทดสอบมือถือจริง (Kelvin)
เปิด preview บนมือถือ → ล็อกอิน 2 บัญชี (มือถือ + คอม/มือถืออีกเครื่อง) → แชท 1:1
1. **Samsung Android (Chrome และ Samsung Internet)**: โทร *เสียง* → ต้องได้ยินจาก **หูฟังโทรศัพท์** (แนบหู) · ปุ่ม ลำโพง แสดง "หูฟังโทรศัพท์" → แตะ → ได้ยินจาก **ลำโพง** + ปุ่มขึ้น "ลำโพง" → แตะอีกครั้งกลับหูฟังโทรศัพท์ · ตรวจอีกฝั่งยังได้ยินเราทุกครั้ง
2. โทร *วิดีโอ* → เริ่มที่ **ลำโพง** · แตะ = หูฟังโทรศัพท์
3. ต่อหูฟังบลูทูธระหว่างสาย → ย้ายไปบลูทูธเอง · ลูกศรเล็กมุมปุ่ม (หรือกดค้าง) → รายการ ลำโพง/หูฟังโทรศัพท์/บลูทูธ → เลือกได้ทุกตัว · เสียบหูฟังมีสาย (ถ้ามี) เหมือนกัน
4. กด ปิดไมค์ แล้วสลับลำโพง → อีกฝั่งต้องยังไม่ได้ยินเรา · เปิดไมค์ → ได้ยิน
5. วางสาย → โทรใหม่ → เริ่มที่ค่าที่เลือกล่าสุด
6. **iPhone Safari**: โทรเสียง → แตะ ลำโพง → เสียงย้ายไปลำโพง **และอีกฝั่งยังได้ยินเรา** (ถ้าไมค์ดับ ปุ่มจะหายเองในเครื่องนั้น — แจ้งผลกลับ)
7. คอม Chrome: เสียบหูฟัง USB/บลูทูธ → แตะ ลำโพง ↔ หูฟัง · มี > 2 ตัว = ลูกศร/คลิกขวา = รายการ
แจ้งผลแต่ละข้อ (ผ่าน/ไม่ผ่าน + รุ่นเครื่อง/เบราว์เซอร์) → ปรับตาราง 🧪 เป็น ✅/❌
