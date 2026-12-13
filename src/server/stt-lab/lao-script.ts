/**
 * #lao-record-verify (superapp-100): สคริปต์อ่านเสียงลาว 40 ประโยค — สำเนาจาก eval/voice-ai/lao-script.json (branch claude/voice-eval · DEV ร่าง 8 ธ.ค.)
 * สถานะ: ร่างโดยเครื่อง รอคนลาวตรวจตัวสะกด (review: pending-native-lao) · ข้อความสาธารณะ ไม่มีข้อมูลส่วนตัว
 * แก้ที่นี่ = แก้ไฟล์ eval ให้ตรงกันด้วย
 */
export type LaoLine = { id: string; cat: string; ref: string };
export const LAO_SCRIPT_REVIEW = "pending-native-lao";
export const LAO_SCRIPT: readonly LaoLine[] = [
 {
  "id": "lo-script-01",
  "cat": "daily",
  "ref": "ສະບາຍດີ ມື້ນີ້ເຈົ້າເປັນແນວໃດແດ່"
 },
 {
  "id": "lo-script-02",
  "cat": "daily",
  "ref": "ຂ້ອຍຢາກກິນເຂົ້າປຽກເສັ້ນຕອນເຊົ້າ"
 },
 {
  "id": "lo-script-03",
  "cat": "daily",
  "ref": "ມື້ອື່ນຝົນຈະຕົກບໍ່"
 },
 {
  "id": "lo-script-04",
  "cat": "daily",
  "ref": "ຂໍໂທດ ຂ້ອຍມາຊ້າສິບນາທີ"
 },
 {
  "id": "lo-script-05",
  "cat": "daily",
  "ref": "ເຈົ້າຢູ່ໃສ ຂ້ອຍລໍຖ້າຢູ່ໜ້າຮ້ານກາເຟແລ້ວ"
 },
 {
  "id": "lo-script-06",
  "cat": "daily",
  "ref": "ຊ່ວຍໂທຫາຂ້ອຍແດ່ ຕອນສາມໂມງແລງ"
 },
 {
  "id": "lo-script-07",
  "cat": "daily",
  "ref": "ຂອບໃຈຫຼາຍໆ ໄວ້ພົບກັນໃໝ່"
 },
 {
  "id": "lo-script-08",
  "cat": "daily",
  "ref": "ຄືນນີ້ໄປເຕະບານນຳກັນບໍ່"
 },
 {
  "id": "lo-script-09",
  "cat": "ride",
  "ref": "ຂ້ອຍຢາກເອີ້ນລົດໄປສະໜາມບິນວັດໄຕ"
 },
 {
  "id": "lo-script-10",
  "cat": "ride",
  "ref": "ລົດຈະມາຮອດຈັກນາທີ"
 },
 {
  "id": "lo-script-11",
  "cat": "ride",
  "ref": "ໄປຕະຫຼາດເຊົ້າ ລາຄາເທົ່າໃດ"
 },
 {
  "id": "lo-script-12",
  "cat": "ride",
  "ref": "ກະລຸນາຈອດຢູ່ໜ້າປະຕູໄຊ"
 },
 {
  "id": "lo-script-13",
  "cat": "ride",
  "ref": "ຂ້ອຍຢູ່ໃກ້ສວນເຈົ້າອະນຸວົງ ລິມແມ່ນ້ຳຂອງ"
 },
 {
  "id": "lo-script-14",
  "cat": "ride",
  "ref": "ຍົກເລີກການຈອງລົດ ຂ້ອຍບໍ່ໄປແລ້ວ"
 },
 {
  "id": "lo-script-15",
  "cat": "delivery",
  "ref": "ສົ່ງເຄື່ອງໄປບ້ານໂພນສະອາດ ເມືອງສີສັດຕະນາກ"
 },
 {
  "id": "lo-script-16",
  "cat": "delivery",
  "ref": "ພັດສະດຸຂອງຂ້ອຍຮອດໃສແລ້ວ"
 },
 {
  "id": "lo-script-17",
  "cat": "delivery",
  "ref": "ສັ່ງເຝີສອງຖ້ວຍ ບໍ່ໃສ່ຜັກບົ່ວ"
 },
 {
  "id": "lo-script-18",
  "cat": "delivery",
  "ref": "ຄ່າສົ່ງເທົ່າໃດ ຖ້າສົ່ງຮອດທາດຫຼວງ"
 },
 {
  "id": "lo-script-19",
  "cat": "delivery",
  "ref": "ຝາກເຄື່ອງໄວ້ກັບຍາມໜ້າຕຶກໄດ້ເລີຍ"
 },
 {
  "id": "lo-script-20",
  "cat": "delivery",
  "ref": "ເຄື່ອງແຕກ ຂ້ອຍຢາກຂໍຄືນເງິນ"
 },
 {
  "id": "lo-script-21",
  "cat": "border",
  "ref": "ດ່ານມິດຕະພາບລາວໄທ ເປີດຈັກໂມງ"
 },
 {
  "id": "lo-script-22",
  "cat": "border",
  "ref": "ຂ້າມຂົວໄປໜອງຄາຍຕ້ອງໃຊ້ເອກະສານຫຍັງແດ່"
 },
 {
  "id": "lo-script-23",
  "cat": "border",
  "ref": "ມື້ນີ້ຄົນຢູ່ດ່ານຫຼາຍບໍ່"
 },
 {
  "id": "lo-script-24",
  "cat": "border",
  "ref": "ບັດຜ່ານແດນຂອງຂ້ອຍໝົດອາຍຸແລ້ວ"
 },
 {
  "id": "lo-script-25",
  "cat": "money",
  "ref": "ໜຶ່ງພັນບາດ ແລກໄດ້ຈັກກີບ"
 },
 {
  "id": "lo-script-26",
  "cat": "money",
  "ref": "ລາຄາຫ້າສິບພັນກີບ ຈ່າຍເປັນບາດໄດ້ບໍ່"
 },
 {
  "id": "lo-script-27",
  "cat": "money",
  "ref": "ໂອນເງິນໃຫ້ຂ້ອຍສອງແສນກີບແດ່"
 },
 {
  "id": "lo-script-28",
  "cat": "money",
  "ref": "ທອນເງິນໃຫ້ຂ້ອຍສິບພັນກີບ"
 },
 {
  "id": "lo-script-29",
  "cat": "money",
  "ref": "ຈ່າຍຜ່ານ QR ໄດ້ບໍ່"
 },
 {
  "id": "lo-script-30",
  "cat": "numbers",
  "ref": "ເບີໂທຂອງຂ້ອຍແມ່ນ ສູນສອງເກົ້າ ຫ້າຫົກເຈັດແປດ"
 },
 {
  "id": "lo-script-31",
  "cat": "numbers",
  "ref": "ຫ້ອງເລກທີ ສາມຮ້ອຍສິບສອງ ຊັ້ນສາມ"
 },
 {
  "id": "lo-script-32",
  "cat": "numbers",
  "ref": "ນັດກັນວັນທີຊາວເອັດ ເດືອນທັນວາ"
 },
 {
  "id": "lo-script-33",
  "cat": "numbers",
  "ref": "ລົດເມສາຍເບີແປດ ອອກທຸກສິບຫ້ານາທີ"
 },
 {
  "id": "lo-script-34",
  "cat": "numbers",
  "ref": "ລາຄາລວມ ໜຶ່ງລ້ານສອງແສນຫ້າສິບພັນກີບ"
 },
 {
  "id": "lo-script-35",
  "cat": "places",
  "ref": "ໄປພະທາດຫຼວງ ຕ້ອງໄປທາງໃດ"
 },
 {
  "id": "lo-script-36",
  "cat": "places",
  "ref": "ຕະຫຼາດກົວດິນ ຢູ່ໃກ້ສະຖານີລົດເມ"
 },
 {
  "id": "lo-script-37",
  "cat": "places",
  "ref": "ພົບກັນຢູ່ວັດສີສະເກດ ຕອນສິບໂມງ"
 },
 {
  "id": "lo-script-38",
  "cat": "places",
  "ref": "ຈາກສະຖານີລົດໄຟວຽງຈັນ ໄປໃຈກາງເມືອງໄກບໍ່"
 },
 {
  "id": "lo-script-39",
  "cat": "places",
  "ref": "ຂ້ອຍພັກຢູ່ໂຮງແຮມໃກ້ຖະໜົນເສດຖາທິລາດ"
 },
 {
  "id": "lo-script-40",
  "cat": "places",
  "ref": "ຕະຫຼາດກາງຄືນລິມຂອງ ເປີດຈັກໂມງ"
 }
];
