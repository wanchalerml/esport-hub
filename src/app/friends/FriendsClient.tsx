"use client";
import { chatGo } from "@/lib/chat-go";
import { friendLinkUrl } from "@/lib/friend-link";
import { useEffect, useRef, useState } from "react";
import { useHub } from "@/lib/use-hub";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { QrCode } from "@/components/QrCode";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { Pic3d } from "@/components/Pic3d";
import { decodeFile, inviteToken, makeDecoder } from "@/lib/qr-scan";

type Person = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };
type Req = Person & { request_id: string; created_at: number };
type Initial = { friends: Person[]; requests: { incoming: Req[]; outgoing: Req[] }; link: { token: string; enabled: boolean } };
type Found = Person & { relation: string };

const name = (p: Person) => p.display_name ?? p.username ?? "?";
const chatUrl = (thread: string) => `/c/${encodeURIComponent(`dm:${thread}`)}`;

/**
 * เพื่อน (#esport-add-friend · Kelvin 3 ธ.ค. 2569): mode "list" = /friends (ปุ่ม + เพิ่มเพื่อน ด้านบน · คำขอ · เพื่อนของฉัน)
 * mode "add" = /friends/add (QR/ลิงก์ของฉัน · แชร์/คัดลอก · สร้างใหม่/ปิด · สแกน QR · ค้น @username)
 */
export function FriendsClient({ u, origin, initial, teen, mode = "list" }: { u: UI; origin: string; initial: Initial; teen: boolean; mode?: "list" | "add" }) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const url = friendLinkUrl(origin, data.link.token); // #invite-to-superapp: origin = FRIEND_LINK_ORIGIN (Super Apps)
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
      if (r.threadId) return void (chatGo(chatUrl(r.threadId)));
      setMsg(u.requestSent);
      await reload();
      if (q) setFound(await api<Found[]>(`/chat/api/friends/search?q=${encodeURIComponent(q.trim())}`).catch(() => []));
    } catch (e) {
      setMsg(errText(e));
    }
  };

  // สแกน QR ในแอป (#qr-scan-ios): BarcodeDetector ถ้ามี · ไม่งั้น jsQR (iPhone/Safari) · รับเฉพาะลิงก์เชิญของเรา → เข้า /f/<token> (#69 เพิ่มเพื่อนอัตโนมัติ)
  const stopScan = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setScanning(false);
  };
  const handleCodes = (codes: string[]): boolean => {
    if (!codes.length) return false;
    const token = codes.map((c) => inviteToken(c, location.origin)).find(Boolean);
    if (!token) {
      setScanNote(u.scanNotInvite);
      return false;
    }
    stopScan();
    chatGo(`/f/${token}`);
    return true;
  };
  const startScan = async () => {
    setScanNote(null);
    if (!navigator.mediaDevices?.getUserMedia) return setScanNote(u.scanHint);
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    } catch (e) {
      const n = e instanceof DOMException ? e.name : "";
      return setScanNote(n === "NotFoundError" || n === "OverconstrainedError" ? u.scanNoCamera : n === "NotAllowedError" || n === "SecurityError" ? u.scanBlocked : u.scanHint);
    }
    stream.current = s;
    setScanning(true);
    const decode = await makeDecoder().catch(() => null);
    if (!decode) {
      stopScan();
      return setScanNote(u.scanHint);
    }
    let last = "";
    const loop = async () => {
      const v = video.current;
      if (stream.current !== s) return; // หยุดแล้ว/เริ่มใหม่
      if (!v) return void requestAnimationFrame(loop);
      if (v.srcObject !== s) {
        v.srcObject = s;
        await v.play().catch(() => {});
      }
      if (v.readyState >= 2) {
        const codes = await decode(v).catch(() => [] as string[]);
        // QR เดิมที่ไม่ใช่ลิงก์เชิญ = ไม่ต้องเตือนซ้ำทุกเฟรม
        if (codes.length && codes.join() !== last) {
          last = codes.join();
          if (handleCodes(codes)) return;
        }
      }
      setTimeout(() => requestAnimationFrame(loop), 120);
    };
    requestAnimationFrame(loop);
  };
  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    stopScan();
    setScanNote(null);
    const codes = await decodeFile(file).catch(() => [] as string[]);
    if (!codes.length) return setScanNote(u.scanNoQr);
    handleCodes(codes);
  };
  // เปิดกล้องแล้วเลื่อนให้เห็นกรอบสแกน (อยู่ใต้ QR ของฉัน)
  useEffect(() => {
    if (scanning) video.current?.closest(".scanbox")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [scanning]);
    // ออกจากหน้า/ซ่อนแอป = ปิดกล้องเสมอ
  useEffect(() => {
    const off = () => {
      if (document.visibilityState === "hidden") stopScan();
    };
    document.addEventListener("visibilitychange", off);
    window.addEventListener("pagehide", stopScan);
    return () => {
      document.removeEventListener("visibilitychange", off);
      window.removeEventListener("pagehide", stopScan);
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, []);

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
      {mode === "list" && data.friends.length > 0 && (
        <L href="/friends/add" className="btn btn-primary btn-hero" data-testid="add-friend-btn">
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
            <div className="btn-pair">
              <button
                className="btn btn-primary btn-hero"
                onClick={async () => {
                  const nav = navigator as Navigator & { share?: (d: { url: string; title?: string }) => Promise<void> };
                  if (nav.share) await nav.share({ url, title: "AaiixZ Chat" }).catch(() => {});
                  else {
                    await navigator.clipboard?.writeText(url).catch(() => {});
                    setMsg(u.copied);
                  }
                }}
              >
                <Icon name="share" size={20} /> {u.shareLink}
              </button>
              <button
                className="btn"
                onClick={async () => {
                  await navigator.clipboard?.writeText(url).catch(() => {});
                  setMsg(u.copied);
                }}
              >
                <Icon name="link" size={20} /> {u.copyLink}
              </button>
            </div>
            <code className="help link-chip">{url}</code>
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
        {/* #chat-pr-sweep-decision: "เลือกรูป QR" เด่นกว่ากล้องสด (ใช้ได้ทุกเครื่อง ไม่ต้องให้สิทธิ์กล้อง · กล้องสดบน iPhone ไม่ค่อยเสถียร) */}
        <button className="btn btn-primary" onClick={() => picker.current?.click()} data-testid="scan-pick">
          <Icon name="image-plus" size={20} /> {u.scanPick}
        </button>
        {scanning ? (
          <div className="scanbox stack" data-testid="scanbox">
            <video ref={video} playsInline muted autoPlay data-testid="scan-video" />
            <p className="help" style={{ margin: 0 }}>{u.scanAim}</p>
            <button className="btn" onClick={stopScan} data-testid="scan-stop">{u.stopScan}</button>
          </div>
        ) : (
          <button className="btn" onClick={startScan} data-testid="scan-btn"><Icon name="scan-qr-code" size={20} /> {u.scanQr}</button>
        )}
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          data-testid="scan-file"
          onChange={(e) => {
            void pickImage(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {scanNote && <p className="help" style={{ margin: 0 }} role="status" data-testid="scan-note">{scanNote}</p>}
        <input ref={searchBox} className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={u.searchUsername} aria-label={u.searchUsername} autoCapitalize="none" />
        {teen && <p className="help" style={{ margin: 0 }}>{u.teenFriendNote}</p>}
        {found && found.length === 0 && <p className="help" style={{ margin: 0 }}>{u.noMatches}</p>}
        {found?.map((p) => (
          <div key={p.id} className="person">
            <Avatar name={name(p)} src={p.avatar_url} />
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
              <Avatar name={name(r)} src={r.avatar_url} />
              <span className="grow">
                <strong>{name(r)}</strong> <span className="help">@{r.username}</span>
              </span>
              <button
                className="btn-sm primary"
                onClick={async () => {
                  try {
                    const { threadId } = await api<{ threadId: string }>(`/chat/api/friends/requests/${r.request_id}/accept`, { method: "POST" });
                    chatGo(chatUrl(threadId));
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
              <Avatar name={name(r)} src={r.avatar_url} />
              <span className="grow">{name(r)}</span>
              <button className="btn-sm" onClick={async () => (await api(`/chat/api/friends/requests/${r.request_id}/cancel`, { method: "POST" }), reload())}>{u.friendCancel}</button>
            </div>
          ))}
        </section>
      )}

      {/* เพื่อน */}
      <section className={data.friends.length ? "card stack" : "card stack empty"}>
        <strong>{u.friendsList}</strong>
        {data.friends.length === 0 && (
          <>
            <Pic3d name="empty-friends" width={126} />
            <p className="help" style={{ margin: 0 }}>{u.noFriends}</p>
            {/* ปุ่มเดียวกับด้านบนของหน้า ย้ายมาอยู่ใต้ภาพ = ปุ่มหลักปุ่มเดียว */}
            <L href="/friends/add" className="btn btn-primary btn-hero" data-testid="add-friend-btn"><Icon name="user-plus" size={20} /> {u.addFriend}</L>
            <L href="/help#friends" className="help ilabel"><Icon name="book-open" size={16} /> {u.guideLink}</L>
          </>
        )}
        {data.friends.map((p) => (
          <div key={p.id} className="person">
            <Avatar name={name(p)} src={p.avatar_url} />
            <L href={`/u/${p.id}`} className="grow" style={{ color: "inherit" }}>{name(p)}</L>
            <button
              className="btn-sm soft"
              onClick={async () => {
                const r = await api<{ id: string }>("/chat/api/dms", { method: "POST", body: JSON.stringify({ user_id: p.id }) });
                chatGo(chatUrl(r.id));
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
