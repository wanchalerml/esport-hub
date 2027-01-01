"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { ExtLink } from "@/components/ExtLink";
import { extLink } from "@/lib/ext-link";

type Clip = { title: string; channel: string };
/** จำผลไว้ในหน้าที่เปิดอยู่ (ข้อความวาดใหม่บ่อย) · ดึงพลาดชั่วคราว = ไม่จำ */
const seen = new Map<string, Promise<Clip | null>>();
const load = (room: string, id: string) => {
  const key = `${room} ${id}`;
  let p = seen.get(key);
  if (!p) {
    p = fetch(`/chat/api/rooms/${encodeURIComponent(room)}/yt/${id}`, { signal: AbortSignal.timeout?.(8000) })
      .then((r) => (r.ok ? (r.json() as Promise<Clip>) : null))
      .catch(() => null);
    seen.set(key, p);
    void p.then((c) => c || seen.delete(key));
  }
  return p;
};

/**
 * #link-preview-yt: การ์ดคลิป YouTube — ความสูงเท่ากันทุกสถานะ (กำลังโหลด/ได้/ไม่ได้) ห้องจึงไม่กระโดด
 * cover=false (คนส่งยังไม่ใช่เพื่อน) = ไม่โหลดภาพปก · กดเล่น = หน้าใหม่ตามกติกา ExtLink · ไม่ฝัง iframe
 */
export function ClipCard({ u, room, id, raw, cover, onAsk }: { u: UI; room: string; id: string; raw: string; cover: boolean; onAsk?: (raw: string) => void }) {
  const [clip, setClip] = useState<Clip | null | undefined>(undefined);
  const [noCover, setNoCover] = useState(false);
  useEffect(() => {
    let on = true;
    void load(room, id).then((c) => on && setClip(c));
    return () => void (on = false);
  }, [room, id]);
  const l = extLink(raw);
  const path = l ? new URL(l.href).pathname : "";
  const short = l ? `${l.host.replace(/^www\./, "")}${path}${path === "/watch" ? `?v=${id}` : ""}` : raw;
  if (clip === null)
    return (
      <span className="clip" data-testid="clip-plain">
        <ExtLink raw={raw} onAsk={onAsk} />
      </span>
    );
  return (
    <span className="clip" data-testid="clip" aria-busy={!clip}>
      <ExtLink className="clip-card" raw={raw} onAsk={onAsk} title={clip?.title} aria-label={clip ? `${u.clipPlay}: ${clip.title} · ${clip.channel}` : u.clipPlay} data-testid="clip-card">
        <span className="clip-cover">
          {cover && clip && !noCover && <img src={`/chat/api/rooms/${encodeURIComponent(room)}/yt/${id}/cover`} alt="" width={320} height={180} decoding="async" onError={() => setNoCover(true)} />}
          <svg className="clip-play" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="19" />
            <path d="M16 12.6v14.8a1.4 1.4 0 0 0 2.1 1.2l12-7.4a1.4 1.4 0 0 0 0-2.4l-12-7.4a1.4 1.4 0 0 0-2.1 1.2Z" />
          </svg>
        </span>
        <span className="clip-body">
          <strong>{clip?.title ?? "YouTube"}</strong>
          <span className="clip-by">{clip?.channel ?? "…"}</span>
        </span>
      </ExtLink>
      <ExtLink className="clip-link" raw={raw} onAsk={onAsk} data-testid="clip-link">
        {short}
      </ExtLink>
    </span>
  );
}
