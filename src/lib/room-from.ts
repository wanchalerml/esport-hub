/** #name-tap-dm: ?from=<ห้องกลุ่ม/ช่อง> — ใช้ทำปุ่มย้อนกลับไปห้องเดิม · รับเฉพาะรูปแบบห้องจริง (กัน open redirect) */
const ROOM_RE = /^(channel|dm):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function safeFromRoom(v: string | string[] | null | undefined): string | null {
  return typeof v === "string" && ROOM_RE.test(v) ? v : null;
}

export function roomPath(room: string): string {
  return `/c/${encodeURIComponent(room)}`;
}

/** ตำแหน่งเดิมในห้องกลุ่ม: เก็บ id ข้อความที่แตะ + ระยะจากขอบบนของรายการ → กลับมาเลื่อนไปที่เดิม */
export const anchorKey = (room: string) => `arena-room-anchor:${room}`;
