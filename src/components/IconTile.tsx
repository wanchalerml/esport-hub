import { Icon, type IconName } from "./Icon";

export type Tone = "blue" | "teal" | "green" | "yellow" | "orange" | "pink" | "violet";

/** ไอคอนบนแผ่นมนสีอ่อนของหมวด (#ui-refresh-chat ขั้น 2) · สีเดิมกับหมวดเดิมทุกหน้า · เป็นของตกแต่ง (มีชื่อกำกับข้าง ๆ เสมอ) */
export function IconTile({ name, tone, size = 36 }: { name: IconName; tone: Tone; size?: number }) {
  return (
    <span className="ic-tile" data-tone={tone} style={{ width: size, height: size }} aria-hidden>
      <Icon name={name} size={Math.round(size * 0.56)} />
    </span>
  );
}
