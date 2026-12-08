"use client";
import { useCallback, useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import type { ChatRow } from "@/server/services/chats";
import { ListSkeleton } from "@/components/Skeleton";
import { ChatList } from "../../home/ChatList";

const WIDE = "(min-width: 768px)";

/**
 * รายการแชทข้างห้องแชท (#esport-responsive · แท็บเล็ต/คอม ≥768) — โหลดเฉพาะจอกว้าง
 * มือถือไม่ยิงคำขอเพิ่ม (ประหยัดโควตา Worker) · ระหว่างโหลดแสดง skeleton
 */
export function ChatPane({ u, active }: { u: UI; active: string }) {
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [wide, setWide] = useState(false);
  const load = useCallback(() => {
    fetch("/chat/api/chats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d)) setChats(d as ChatRow[]);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    if (wide && chats === null) load();
  }, [wide, chats, load]);
  if (!wide) return null;
  if (chats === null) return <ListSkeleton />;
  return <ChatList u={u} chats={chats} active={active} refresh={load} fab={false} />;
}
