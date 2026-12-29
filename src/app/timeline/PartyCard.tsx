"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import type { Party } from "@/server/services/party";

/** #party-post: การ์ดชวนเข้าตี้ในฟีด · สถานะจริงตรวจที่ server ตอนกด */
export function PartyCard({ u, locale, id, mine, first }: { u: UI; locale: string; id: string; mine: boolean; first: Party }) {
  const t = u.timeline.party;
  const router = useRouter();
  const [p, setP] = useState(first);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const join = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { room } = await api<{ room: string }>(`/chat/api/posts/${id}/join`, { method: "POST" });
      setP((x) => ({ ...x, state: "in", room, joined: Math.min(x.slots, x.joined + 1) }));
      router.push(`/c/${encodeURIComponent(room)}`);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      const now = code.match(/^party_(full|closed|over|left)$/)?.[1] as Party["state"] | undefined;
      if (now) setP((x) => ({ ...x, state: now, joined: now === "full" ? x.slots : x.joined }));
      else setErr(code === "party_unavailable" ? t.cant : code === "not_found" ? t.gone : u.timeline.failed);
    }
    setBusy(false);
  };
  const close = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/chat/api/posts/${id}/close`, { method: "POST" });
      setP((x) => ({ ...x, closed: true, state: x.state === "in" ? "in" : "closed" }));
    } catch {
      setErr(u.timeline.failed);
    }
    setBusy(false);
  };
  const at = new Date(p.starts_at);
  const stop = p.state === "in" ? (p.closed ? "closed" : null) : p.state === "open" ? null : p.state;
  return (
    <section className="tl-party" data-testid="party" data-state={p.state}>
      <div className="tl-party-top">
        <Icon name={p.kind === "game" ? "gamepad-2" : "map-pin"} size={26} />
        <div className="grow">
          <strong dir="auto">{p.topic}</strong>
          <p>
            <time dateTime={at.toISOString()}>{at.toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
            {" · "}
            <span data-testid="party-count">{t.people.replace("{n}", String(p.joined)).replace("{m}", String(p.slots))}</span>
          </p>
        </div>
      </div>
      {stop && <p className="tl-party-stop" role="status">{t[stop]}{stop === "left" ? ` · ${t.leftHelp}` : ""}</p>}
      {mine && p.state === "open" && <p className="help">{t.wait}</p>}
      {p.room && <L href={`/c/${encodeURIComponent(p.room)}`} className="btn btn-primary" data-testid="party-open">{t.open}</L>}
      {!mine && p.state === "open" && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void join()} data-testid="party-join">{busy ? t.joining : t.join}</button>}
      {mine && !p.closed && p.state !== "closed" && p.state !== "over" && <button type="button" className="btn" disabled={busy} onClick={() => void close()} data-testid="party-close">{t.close}</button>}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}
