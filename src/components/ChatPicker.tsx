"use client";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/Avatar";
import type { ChatRow } from "@/server/services/chats";

export type PickChat = Pick<ChatRow, "room" | "kind" | "title" | "subtitle" | "avatar_url">;

/**
 * เลือกห้อง/เพื่อนจากรายการแชท + ค้นหา (ใช้ร่วม /share กับ ส่งต่อข้อความ #msg-forward)
 * max = 1 → ปุ่มเลือกเดียว (radio) · max > 1 → ติ๊กได้หลายห้อง ครบแล้วห้องที่เหลือกดไม่ได้
 */
export function ChatPicker({
  chats,
  value,
  onChange,
  max = 1,
  label,
  searchLabel,
  name = "share-room",
}: {
  chats: PickChat[];
  value: string[];
  onChange: (rooms: string[]) => void;
  max?: number;
  label: string;
  searchLabel: string;
  name?: string;
}) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return k ? chats.filter((c) => `${c.title} ${c.subtitle ?? ""}`.toLowerCase().includes(k)) : chats;
  }, [q, chats]);
  const one = max <= 1;
  const full = !one && value.length >= max;
  return (
    <>
      <input type="search" className="search" placeholder={searchLabel} aria-label={searchLabel} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="list share-list" role={one ? "radiogroup" : "group"} aria-label={label}>
        {list.map((c) => {
          const on = value.includes(c.room);
          return (
            <label key={c.room} className="row share-row" data-room={c.room} aria-disabled={full && !on ? true : undefined}>
              <input
                type={one ? "radio" : "checkbox"}
                name={name}
                value={c.room}
                checked={on}
                disabled={full && !on}
                onChange={(e) => onChange(one ? [c.room] : e.target.checked ? [...value, c.room] : value.filter((r) => r !== c.room))}
              />
              <Avatar name={c.title} src={c.avatar_url} size={36} />
              <span className="grow">
                {c.title}
                {c.subtitle && <span className="help"> · {c.subtitle}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </>
  );
}
