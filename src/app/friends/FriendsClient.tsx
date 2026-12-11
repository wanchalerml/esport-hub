"use client";
import { useEffect, useRef, useState } from "react";
import { useHub } from "@/lib/use-hub";
import { Avatar } from "@/components/Avatar";
import { isOnline } from "@/lib/presence";
import { useNow } from "@/lib/use-now";
import { L } from "@/components/L";
import { QrCode } from "@/components/QrCode";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { withBase } from "@/lib/base-path";

type Person = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };
type Req = Person & { request_id: string; created_at: number };
type Initial = { friends: (Person & { seen_at?: number | null })[]; requests: { incoming: Req[]; outgoing: Req[] }; link: { token: string; enabled: boolean } };
type Found = Person & { relation: string };

const name = (p: Person) => p.display_name ?? p.username ?? "?";
const chatUrl = (thread: string) => `/c/${encodeURIComponent(`dm:${thread}`)}`;

/**
 * เพื่อน (#esport-add-friend · Kelvin 3 ธ.ค. 2569): mode "list" = /friends (ปุ่ม + เพิ่มเพื่อน ด้านบน · คำขอ · เพื่อนของฉัน)
 * mode "add" = /friends/add (QR/ลิงก์ของฉัน · แชร์/คัดลอก · สร้างใหม่/ปิด · สแกน QR · ค้น @username)
 */
export function FriendsClient({ u, origin, initial, teen, mode = "list" }: { u: UI; origin: string; initial: Initial; teen: boolean; mode?: "list" | "add" }) {
  const [data, setData] = useState(initial);
  const now = useNow(); // #presence-status: จุดเขียวหายเองเมื่อเกิน 2 นาที
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const url = `${origin}/chat/f/${data.link.token}`;
  const errText = (e: unknown) => {
    const c = e instanceof Error ? e.message : "";
    return u.friendErrors[c] ?? u.error;
  };
  const reload = async () => setData(await api<Initial & { policy: string }>("/chat/api/friends"));
  // คำขอเพื่อนเข้า/ถูกตอบรับ ขึ้นทันที (#esport-realtime)
  useHub((ev) => {
    if (ev.t === "friends" || ev.t === "resync") void reload().catch(() => {});
  });

  // ค้นหาแบบพิมพ์แล้วรอ 300ms
  useEffect(() => {
    const term = q.trim();
    if (term.replace(/^@/, "").length < 2) return setFound(null);
    const t = setTimeout(async () => setFound(await api<Found[]>(`/chat/api/friends/search?q=${encodeURIComponent(term)}`).catch(() => [])), 300);
    return () => clearTimeout(t);
  }, [q]);

  const request = async (body: { user_id?: string; token?: string }) => {
    setMsg(null);
    try {
      const r = await api<{ status: string; threadId?: string }>("/chat/api/friends/requests", { method: "POST", body: JSON.stringify(body) });
      if (r.threadId) return void (window.location.href = withBase(chatUrl(r.threadId)));
      setMsg(u.requestSent);
      await reload();
      if (q) setFound(await api<Found[]>(`/chat/api/friends/search?q=${encodeURIComponent(q.trim())}`).catch(() => []));
    } catch (e) {
      setMsg(errText(e));
    }
  };

  // สแกน QR ในเว็บ (BarcodeDetector) · ไม่รองรับ = ใช้แอปกล้อง (QR เป็นลิงก์ปกติ)
  const startScan = async () => {
    setScanNote(null);
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (!BD || !navigator.mediaDevices?.getUserMedia) return setScanNote(u.scanHint);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      setScanning(true);
      const det = new BD({ formats: ["qr_code"] });
      requestAnimationFrame(async function loop() {
        const v = video.current;
        if (!v) return stream.getTracks().forEach((t) => t.stop());
        if (!v.srcObject) {
          v.srcObject = stream;
          await v.play().catch(() => {});
        }
        const codes = await det.detect(v).catch(() => []);
        const hit = codes.map((c) => c.rawValue).find((x) => /\/f\/[A-Za-z0-9_-]{16,64}$/.test(x));
        if (hit) {
          stream.getTracks().forEach((t) => t.stop());
          setScanning(false);
          window.location.href = withBase(new URL(hit).pathname);
          return;
        }
        if (video.current) requestAnimationFrame(loop);
        else stream.getTracks().forEach((t) => t.stop());
      });
    } catch {
      setScanNote(u.scanHint);
    }
  };

  // จากปุ่มแชทใหม่โหมด Super Apps: ?do=scan เปิดกล้องสแกน · ?do=search โฟกัสช่องค้น
  useEffect(() => {
    if (mode !== "add") return;
    const d = new URLSearchParams(location.search).get("do");
    if (d === "scan") void startScan();
    else if (d === "search") searchBox.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="stack">
      {mode === "list" && (
        <L href="/friends/add" className="btn btn-primary" data-testid="add-friend-btn">
          <Icon name="user-plus" size={20} /> {u.addFriend}
        </L>
      )}
      {mode === "add" && (
      <>
      {/* QR + ลิงก์ของฉัน */}
      <section className="card stack" style={{ textAlign: "center" }}>
        <strong>{u.myQr}</strong>
        {data.link.enabled ? (
          <>
            <QrCode value={url} label={u.myQr} />
            <p className="help" style={{ margin: 0 }}>{u.myQrHint}</p>
            <div className="inline" style={{ justifyContent: "center", flexWrap: "wrap", gap: 8 }}>
              <button
                className="btn-sm primary"
                onClick={async () => {
                  const nav = navigator as Navigator & { share?: (d: { url: string; title?: string }) => Promise<void> };
                  if (nav.share) await nav.share({ url, title: "AaiixZ Arena" }).catch(() => {});
                  else {
                    await navigator.clipboard?.writeText(url).catch(() => {});
                    setMsg(u.copied);
                  }
                }}
              >
                {u.shareLink}
              </button>
              <button
                className="btn-sm"
                onClick={async () => {
                  await navigator.clipboard?.writeText(url).catch(() => {});
                  setMsg(u.copied);
                }}
              >
                {u.copyLink}
              </button>
            </div>
            <code className="help" style={{ wordBreak: "break-all" }}>{url}</code>
          </>
        ) : (
          <p className="help">{u.linkIsOff}</p>
        )}
        <div className="inline" style={{ justifyContent: "center", flexWrap: "wrap", gap: 8 }}>
          <button className="btn-sm" onClick={async () => (await api("/chat/api/friends/link/rotate", { method: "POST" }), reload())}>{u.rotateLink}</button>
          <button className="btn-sm" onClick={async () => (await api("/chat/api/friends/link", { method: "PUT", body: JSON.stringify({ enabled: !data.link.enabled }) }), reload())}>
            {data.link.enabled ? u.linkOff : u.linkOn}
          </button>
        </div>
      </section>

      {/* สแกน + ค้นหา */}
      <section className="card stack">
        {scanning ? (
          <div className="scanbox stack">
            <video ref={video} playsInline muted />
            <button className="btn" onClick={() => setScanning(false)}>{u.stopScan}</button>
          </div>
        ) : (
          <button className="btn" onClick={startScan}><Icon name="scan-qr-code" size={20} /> {u.scanQr}</button>
        )}
        {scanNote && <p className="help" style={{ margin: 0 }}>{scanNote}</p>}
        <input ref={searchBox} className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={u.searchUsername} aria-label={u.searchUsername} autoCapitalize="none" />
        {teen && <p className="help" style={{ margin: 0 }}>{u.teenFriendNote}</p>}
        {found && found.length === 0 && <p className="help" style={{ margin: 0 }}>{u.noMatches}</p>}
        {found?.map((p) => (
          <div key={p.id} className="person">
            <Avatar name={name(p)} src={p.avatar_url} seed={p.id} />
            <span className="grow">
              <strong>{name(p)}</strong> <span className="help">@{p.username}</span>
            </span>
            {p.relation === "can_request" && <button className="btn-sm primary" onClick={() => request({ user_id: p.id })}>{u.addFriend}</button>}
            {p.relation === "pending_out" && <span className="help">{u.requestSent}</span>}
            {p.relation === "pending_in" && <button className="btn-sm primary" onClick={() => request({ user_id: p.id })}>{u.friendAccept}</button>}
            {p.relation === "friends" && <span className="help">{u.isFriend}</span>}
          </div>
        ))}
        {msg && <p role="status" className="help" style={{ margin: 0 }}>{msg}</p>}
      </section>

      </>
      )}

      {mode === "list" && (
      <>
      {/* คำขอ */}
      {data.requests.incoming.length > 0 && (
        <section className="card stack">
          <strong>{u.requestsIncoming} ({data.requests.incoming.length})</strong>
          {data.requests.incoming.map((r) => (
            <div key={r.request_id} className="person">
              <Avatar name={name(r)} src={r.avatar_url} seed={r.id} />
              <span className="grow">
                <strong>{name(r)}</strong> <span className="help">@{r.username}</span>
              </span>
              <button
                className="btn-sm primary"
                onClick={async () => {
                  try {
                    const { threadId } = await api<{ threadId: string }>(`/chat/api/friends/requests/${r.request_id}/accept`, { method: "POST" });
                    window.location.href = withBase(chatUrl(threadId));
                  } catch (e) {
                    setMsg(errText(e));
                  }
                }}
              >
                {u.friendAccept}
              </button>
              <button className="btn-sm" onClick={async () => (await api(`/chat/api/friends/requests/${r.request_id}/decline`, { method: "POST" }), reload())}>{u.friendDecline}</button>
            </div>
          ))}
        </section>
      )}
      {data.requests.outgoing.length > 0 && (
        <section className="card stack">
          <strong>{u.requestsOutgoing}</strong>
          {data.requests.outgoing.map((r) => (
            <div key={r.request_id} className="person">
              <Avatar name={name(r)} src={r.avatar_url} seed={r.id} />
              <span className="grow">{name(r)}</span>
              <button className="btn-sm" onClick={async () => (await api(`/chat/api/friends/requests/${r.request_id}/cancel`, { method: "POST" }), reload())}>{u.friendCancel}</button>
            </div>
          ))}
        </section>
      )}

      {/* เพื่อน */}
      <section className="card stack">
        <strong>{u.friendsList}</strong>
        {data.friends.length === 0 && (
          <p className="help" style={{ margin: 0 }}>
            {u.noFriends} · <L href="/friends/add">{u.addFriend}</L> · <L href="/help#friends" className="ilabel"><Icon name="book-open" size={16} /> {u.guideLink}</L>
          </p>
        )}
        {data.friends.map((p) => (
          <div key={p.id} className="person">
            <Avatar name={name(p)} src={p.avatar_url} seed={p.id} online={isOnline(p.seen_at, now)} onlineLabel={u.presenceDot.replace("{name}", name(p))} />
            <L href={`/u/${p.id}`} className="grow" style={{ color: "inherit" }}>{name(p)}</L>
            <button
              className="btn-sm primary"
              onClick={async () => {
                const r = await api<{ id: string }>("/chat/api/dms", { method: "POST", body: JSON.stringify({ user_id: p.id }) });
                window.location.href = withBase(chatUrl(r.id));
              }}
            >
              {u.openChat}
            </button>
          </div>
        ))}
      </section>
      </>
      )}
    </div>
  );
}
