/**
 * #link-preview-yt (issue #273): ลิงก์ YouTube → รหัสคลิป 11 ตัวที่ตรวจแล้วเท่านั้น (ห้ามส่ง URL ของผู้ใช้ต่อไปที่อื่น)
 * มี user:pass@ หรือพอร์ตแปลก = ไม่ใช่การ์ด (แสดงเป็นลิงก์ธรรมดาที่ถามก่อนเปิด)
 */
export const YT_ID = /^[\w-]{11}$/;
const WATCH_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);

export function youtubeId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.port) return null;
  const path = u.pathname.split("/").filter(Boolean);
  let id: string | null | undefined = null;
  if (u.hostname === "youtu.be") id = path.length === 1 ? path[0] : null;
  else if (WATCH_HOSTS.has(u.hostname)) id = path[0] === "watch" && path.length === 1 ? u.searchParams.get("v") : (path[0] === "shorts" || path[0] === "live") && path.length === 2 ? path[1] : null;
  return id && YT_ID.test(id) ? id : null;
}
