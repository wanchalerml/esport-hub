"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { hideArenaNav } from "@/lib/arena-nav-hide";
import { TWO_PANE } from "@/lib/layout";
import { roomPath } from "@/lib/room-from";
import { Avatar } from "@/components/Avatar";
import { BackLink } from "@/components/BackLink";
import { IconButton } from "@/components/Icon";
import { SEND_ICON } from "@/lib/icon-style";

/**
 * #name-tap-dm: แชทส่วนตัวที่ยังไม่มีห้อง — หน้าตาเหมือนห้อง แต่ยังไม่สร้างอะไรใน D1
 * ส่งข้อความแรก = สร้างห้อง (POST /api/dms ตรวจสิทธิ์ซ้ำฝั่ง server) → ส่งข้อความ → แทนที่ URL ด้วยห้องจริง (ย้อนกลับ = ห้องกลุ่มเดิม)
 */
export function DmDraft({ u, userId, name, avatar, back, from }: { u: UI; userId: string; name: string; avatar: string | null; back: string; from: string | null }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // เหมือนห้องแชท: มือถือซ่อนแถบล่าง+หัวของ Super Apps · สองช่องคงไว้
  useEffect(() => {
    const mq = window.matchMedia(TWO_PANE);
    let undo: (() => void) | null = null;
    const apply = () => {
      if (mq.matches) {
        undo?.();
        undo = null;
      } else if (!undo) undo = hideArenaNav();
    };
    apply();
    mq.addEventListener("change", apply);
    return () => {
      mq.removeEventListener("change", apply);
      undo?.();
    };
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ id: string }>("/chat/api/dms", { method: "POST", body: JSON.stringify({ user_id: userId }) });
      const room = `dm:${r.id}`;
      await api(`/chat/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", body: JSON.stringify({ content, nonce: crypto.randomUUID() }) });
      router.replace(`${roomPath(room)}${from ? `?from=${encodeURIComponent(from)}` : ""}`);
    } catch (x) {
      setErr(x instanceof Error && x.message === "dm_not_allowed" ? u.dmNotAllowed : u.error);
      setBusy(false);
    }
  }

  return (
    <div className="chat" data-testid="dm-draft">
      <header className="app-top">
        <BackLink href={back} label={u.back} />
        <Avatar name={name} src={avatar} />
        <h1 className="app-title">{name}</h1>
      </header>
      <div className="msgs">
        <p className="help dm-draft-hint">{u.nameTap.draftHint.replace("{name}", name)}</p>
      </div>
      <div className="composer">
        {err && <p className="err" role="alert">{err}</p>}
        <form className="dm-draft-form" onSubmit={send}>
          <textarea
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={u.nameTap.openDm.replace("{name}", name)}
            aria-label={u.nameTap.openDm.replace("{name}", name)}
            maxLength={4000}
            rows={1}
            autoFocus
          />
          <IconButton name={SEND_ICON} label={u.sendDm} variant="accent" type="submit" disabled={!text.trim() || busy} className="dm-draft-send" data-testid="send-btn" />
        </form>
      </div>
    </div>
  );
}
