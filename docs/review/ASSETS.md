# รูปใน docs/review → GitHub Release `review-assets`

#tuneup-review-assets (#platform-tuneup Wave 1 · Kelvin ac5 21 ธ.ค.): รูปภาพหน้าจอสำหรับรีวิว (585 ไฟล์ · 34 MB) ออกจาก tree ของ repo แล้ว — **ประวัติ git เก็บไว้ ไม่เขียนใหม่** (ดูไฟล์เดิมได้ที่ commit `9731cd28`)

- ทุกไฟล์เป็น asset ของ release [review-assets](https://github.com/wanchalerml/esport-hub/releases/tag/review-assets) ชื่อ = path ใต้ `docs/review` โดยเปลี่ยน `/` เป็น `--`
  - เช่น `docs/review/admin-users/users-1280.png` → [https://github.com/wanchalerml/esport-hub/releases/download/review-assets/admin-users--users-1280.png](https://github.com/wanchalerml/esport-hub/releases/download/review-assets/admin-users--users-1280.png)
- อัปโหลดโดย `.github/workflows/review-assets.yml` ครั้งเดียวเมื่อ merge (หรือกดเองพร้อม ref ของ commit อื่น)
- e2e ยังถ่ายรูปลง `docs/review/` ตามเดิม แต่ `.gitignore` ไม่ track รูปในนี้แล้ว (json/md ยังอยู่ใน repo) · รูปรีวิวใหม่ → แนบใน PR หรืออัปโหลดเข้า release นี้

| โฟลเดอร์ | ไฟล์ | MB |
|---|---|---|
| (ราก) | 6 | 0.4 |
| add-friend | 16 | 0.8 |
| admin-reports | 8 | 0.7 |
| admin-users | 2 | 0.5 |
| ai-admin | 24 | 1.4 |
| ai-assistant | 8 | 0.5 |
| ai-composer-same | 5 | 0.4 |
| ai-media | 13 | 1.5 |
| ai-voice | 21 | 4.1 |
| arena-logo-v3 | 8 | 0.4 |
| arena-nav | 65 | 3.5 |
| brain-tags | 9 | 0.2 |
| call-offline | 11 | 0.4 |
| call-quality | 11 | 0.6 |
| call-speaker | 25 | 0.6 |
| call-ui-polish | 2 | 0.0 |
| chat-pin | 4 | 0.2 |
| client-errors | 1 | 0.0 |
| composer-plus | 5 | 0.1 |
| files | 15 | 1.5 |
| games-picker | 3 | 0.3 |
| google-button | 14 | 0.5 |
| invite | 5 | 0.2 |
| invite-superapp | 4 | 0.3 |
| lang-vi | 3 | 0.2 |
| lao-record-verify | 7 | 0.5 |
| logo-banner | 2 | 0.2 |
| no-age | 8 | 0.4 |
| notify-contract-v2 | 1 | 0.1 |
| plus-menu | 2 | 0.1 |
| realtime | 5 | 0.2 |
| report-problem | 2 | 0.1 |
| responsive | 8 | 0.1 |
| responsive-chat/after | 71 | 2.5 |
| responsive-chat/before | 50 | 1.0 |
| robot-face | 16 | 0.7 |
| robot-image | 8 | 0.3 |
| share | 2 | 0.1 |
| share-screenshot | 3 | 0.1 |
| sheet-safe-area | 2 | 0.1 |
| stickers | 2 | 0.5 |
| stt-correct | 9 | 0.6 |
| stt-correct-alert | 2 | 0.1 |
| stt-correct-rate | 2 | 0.1 |
| test-call | 9 | 0.2 |
| theme | 22 | 1.9 |
| tokens-css | 41 | 2.5 |
| translate | 1 | 0.0 |
| typing-status | 2 | 0.1 |
| ui-icons | 10 | 0.2 |
| voice | 5 | 0.3 |
| wa-mode | 5 | 0.3 |
