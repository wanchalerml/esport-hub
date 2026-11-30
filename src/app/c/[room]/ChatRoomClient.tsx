"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Dict } from "@/i18n/dict";
import type { Message, ServerMsg } from "@/realtime/protocol";

/** ห้องแชทขั้นต่ำ (ทดสอบ DO บน preview) — UI เต็มทำในเฟส 1 */
export function ChatRoomClient({ t, room, me, canPost }: { t: Dict; room: string; me: string; canPost: boolean }) {
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [online, setOnline] = useState<string[]>([]);
  const [typing, setTyping] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState("…");
  const ws = useRef<WebSocket | null>(null);
  const lastTyping = useRef(0);

  useEffect(() => {
    let stop = false;
    let retry: ReturnType<typeof setTimeout>;
    const open = () => {
      const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rt/${encodeURIComponent(room)}`);
      ws.current = s;
      s.onopen = () => setStatus("");
      s.onclose = (e) => {
        setStatus(e.code === 4003 ? "access revoked" : "reconnecting…");
        if (!stop && e.code !== 4003) retry = setTimeout(open, 2000);
      };
      s.onmessage = (e) => {
        const m = JSON.parse(e.data) as ServerMsg;
        if (m.t === "hello") {
          setMsgs(m.history);
          setOnline(m.online);
          s.send(JSON.stringify({ t: "read" }));
        } else if (m.t === "message") {
          setMsgs((x) => [...x, m.message]);
          s.send(JSON.stringify({ t: "read" }));
        } else if (m.t === "update") setMsgs((x) => x.map((y) => (y.id === m.message.id ? m.message : y)));
        else if (m.t === "presence") setOnline(m.online);
        else if (m.t === "typing") {
          setTyping(m.user_id);
          setTimeout(() => setTyping(null), 3000);
        } else if (m.t === "error") setStatus(m.code);
      };
    };
    open();
    return () => {
      stop = true;
      clearTimeout(retry);
      ws.current?.close();
    };
  }, [room]);

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || ws.current?.readyState !== WebSocket.OPEN) return;
    ws.current.send(JSON.stringify({ t: "send", nonce: crypto.randomUUID(), content: text }));
    setText("");
  }
  function onType(v: string) {
    setText(v);
    if (Date.now() - lastTyping.current > 2000 && ws.current?.readyState === WebSocket.OPEN) {
      lastTyping.current = Date.now();
      ws.current.send(JSON.stringify({ t: "typing" }));
    }
  }

  return (
    <main className="wrap" style={{ display: "flex", flexDirection: "column", minHeight: "100dvh" }}>
      <div className="top">
        <Link href="/home">← {t.back}</Link>
        <span className="pill">{online.length} {t.online}</span>
      </div>
      <div className="card stack" style={{ flex: 1, overflowY: "auto" }}>
        {msgs.map((m) => (
          <div key={m.id} style={{ opacity: m.deleted_at ? 0.5 : 1 }}>
            <span className="help">{m.author_id === me ? "me" : m.author_id.slice(0, 6)} · {new Date(m.created_at).toLocaleTimeString()}</span>
            <div>
              {m.deleted_at ? <em>{t.deleted}</em> : m.content}
              {m.edited_at && !m.deleted_at && <span className="help"> (edited)</span>}
              {m.author_id === me && !m.deleted_at && (
                <button className="pill" style={{ marginLeft: 8, cursor: "pointer" }} onClick={() => ws.current?.send(JSON.stringify({ t: "delete", id: m.id }))}>
                  ✕
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="help" style={{ minHeight: 18 }}>{typing && typing !== me ? `${typing.slice(0, 6)} ${t.typing}` : status}</p>
      {canPost && (
        <form onSubmit={send} style={{ display: "flex", gap: 8 }}>
          <input value={text} onChange={(e) => onType(e.target.value)} placeholder={t.messagePlaceholder} maxLength={4000} style={{ marginTop: 0 }} />
          <button className="btn btn-primary" style={{ width: "auto", padding: "0 16px" }}>{t.send}</button>
        </form>
      )}
    </main>
  );
}
