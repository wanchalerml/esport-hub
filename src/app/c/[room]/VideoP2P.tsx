"use client";
/**
 * #chat-video-p2p (issue #265): การ์ดเหนือช่องพิมพ์ — ส่งวิดีโอจากเครื่องถึงเครื่อง (ขอส่ง → อีกฝั่งกดรับ → ส่งตรง → ดู/บันทึก)
 * ไฟล์อยู่ในหน้านี้เท่านั้น: ออกจากห้อง/ปิดหน้า = หาย
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { ReportButton } from "@/components/ReportButton";
import { askAge } from "@/components/AgeGate";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { callBusy } from "@/lib/call-line";
import { isArenaApp } from "@/lib/arena-app";
import { VideoLink } from "@/lib/p2p-link";
import { sniffVideo, VIDEO_EXT } from "@/lib/p2p-video";
import { VID, type CallSignal, type ServerMsg, type VidWhy } from "@/realtime/protocol";
import { fmtSize } from "./Files";

type Vid = Extract<ServerMsg, { t: "vid" }>;
type Ui =
  | { s: "pick"; file: File; type: string; busy?: boolean }
  | { s: "asking"; id: string }
  | { s: "offer"; id: string; size: number; busy?: boolean }
  | { s: "age"; done?: boolean }
  | { s: "move"; id: string; out: boolean; size: number; n: number; linked: boolean }
  | { s: "got"; url: string; file: string; size: number; saved: boolean; unplayable?: boolean }
  | { s: "note"; text: string; ok?: boolean };

export interface VideoP2PHandle {
  pick: () => void;
  onMsg: (m: Vid) => void;
  /** ต่อห้องกลับมาแล้ว → ส่งคำที่ค้าง */
  flush: () => void;
  /** กำลังขอ/ส่ง/รับ = ห้ามปิด socket เพราะหน้าไปอยู่พื้นหลัง */
  busy: () => boolean;
}

export const VIDEO_ACCEPT = "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov";

interface Props {
  u: UI;
  room: string;
  peer: { id: string; name: string };
  /** id ข้อความบันทึกล่าสุดจากเพื่อน (ใช้ตอนแจ้งปัญหา) */
  lastLine?: string;
  send: (m: unknown) => boolean;
  onBlock: () => Promise<void>;
}

export const VideoP2P = forwardRef<VideoP2PHandle, Props>(function VideoP2P({ u, room, peer, lastLine, send, onBlock }, ref) {
  const t = u.vid;
  const say = (s: string) => s.replace("{name}", peer.name);
  const [ui, setUiState] = useState<Ui | null>(null);
  const cur = useRef<Ui | null>(null);
  const setUi = useCallback((x: Ui | null) => {
    cur.current = x;
    setUiState(x);
  }, []);
  const input = useRef<HTMLInputElement>(null);
  const file = useRef<File | null>(null);
  const link = useRef<VideoLink | null>(null);
  const early = useRef<CallSignal[]>([]);
  const queue = useRef<unknown[]>([]);
  const wake = useRef<WakeLockSentinel | null>(null);
  const tell = (m: object) => {
    if (!send({ t: "vid", ...m })) queue.current.push({ t: "vid", ...m });
  };
  const live = useRef({ tell, say, t });
  live.current = { tell, say, t };

  const stop = useCallback(() => {
    link.current?.close();
    link.current = null;
    early.current = [];
    file.current = null;
    void wake.current?.release().catch(() => {});
    wake.current = null;
  }, []);
  const note = useCallback((text: string, ok?: boolean) => setUi({ s: "note", text, ok }), [setUi]);
  const why = (w: VidWhy | undefined) => live.current.say(live.current.t.why[w ?? "lost"]);

  async function begin(id: string, out: boolean, size: number) {
    const f = file.current;
    setUi({ s: "move", id, out, size, n: 0, linked: false });
    early.current = [];
    void navigator.wakeLock?.request("screen").then(
      (w) => (mine(id) ? (wake.current = w) : void w.release()),
      () => {},
    );
    let ice: { iceServers: RTCIceServer[]; forceRelay?: boolean };
    try {
      ice = await api(`/chat/api/rooms/${encodeURIComponent(room)}/video/${id}/ice`);
    } catch {
      if (!mine(id)) return;
      tell({ id, op: "fail", why: "link" });
      stop();
      return note(why("link"));
    }
    if (!mine(id)) return;
    let shown = 0;
    const l = new VideoLink(ice, out ? { file: f! } : { size }, {
      signal: (data) => live.current.tell({ id, op: "signal", data }),
      open: () => mine(id) && setUi({ ...(cur.current as Extract<Ui, { s: "move" }>), linked: true }),
      progress: (n) => {
        if (!mine(id) || (n < size && Date.now() - shown < 200)) return;
        shown = Date.now();
        setUi({ ...(cur.current as Extract<Ui, { s: "move" }>), n });
      },
      stat: (relay, bytes) => live.current.tell({ id, op: "stat", relay, bytes }),
      file: (b) => {
        if (!mine(id)) return;
        live.current.tell({ id, op: "done" });
        stop();
        const d = new Date();
        const p = (n: number) => String(n).padStart(2, "0");
        setUi({ s: "got", url: URL.createObjectURL(b), file: `AaiixZ-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${VIDEO_EXT[b.type]}`, size: b.size, saved: false });
      },
      fail: (w) => {
        if (!mine(id)) return;
        live.current.tell({ id, op: "fail", why: w });
        stop();
        note(why(w));
      },
    });
    link.current = l;
    for (const s of early.current.splice(0)) l.signal(s);
  }
  const mine = (id: string) => cur.current?.s === "move" && cur.current.id === id;

  useImperativeHandle(ref, () => ({
    pick: () => {
      const x = cur.current;
      if (x && x.s !== "note" && x.s !== "pick" && x.s !== "age") return; // มีของค้างอยู่ การ์ดยังแสดง
      if (callBusy()) return note(t.err.call_busy);
      input.current?.click();
    },
    flush: () => {
      for (const m of queue.current.splice(0)) send(m);
    },
    busy: () => ["asking", "offer", "move"].includes(cur.current?.s ?? ""),
    onMsg: (m) => {
      const x = cur.current;
      if (m.op === "offer") {
        if (x?.s === "got" && !x.saved) return void tell({ id: m.id, op: "decline" }); // ยังไม่ได้บันทึกของเดิม ห้ามทับ
        if (x?.s === "offer" || x?.s === "move" || x?.s === "asking") return;
        if (x?.s === "got") URL.revokeObjectURL(x.url);
        return setUi({ s: "offer", id: m.id, size: m.size });
      }
      if (m.op === "age") return !x || x.s === "note" ? setUi({ s: "age" }) : undefined;
      if (m.op === "signal") {
        if (!mine(m.id)) return;
        if (link.current) link.current.signal(m.data);
        else early.current.push(m.data);
        return;
      }
      if (m.op === "go") {
        if (x?.s === "asking" && x.id === m.id && file.current) return void begin(m.id, true, file.current.size);
        if (x?.s === "offer" && x.id === m.id) return m.mine ? void begin(m.id, false, x.size) : setUi(null); // รับจากแท็บ/เครื่องอื่น
        return;
      }
      if (m.op === "end" && x && "id" in x && x.id === m.id) {
        const out = x.s === "asking" || (x.s === "move" && x.out);
        stop();
        if (m.ok) return out ? note(t.sent, true) : undefined;
        if (x.s === "offer" && (m.why === "timeout" || m.why === "cancelled")) return setUi(null);
        note(why(m.why));
      }
    },
  }));

  // ออกจากห้อง = ยกเลิกที่ค้าง · ปิดหน้า = ถามก่อนถ้ายังส่งอยู่หรือยังไม่ได้บันทึก
  useEffect(
    () => () => {
      const x = cur.current;
      if (x?.s === "asking" || x?.s === "move") live.current.tell({ id: x.id, op: "cancel" });
      if (x?.s === "got") URL.revokeObjectURL(x.url);
      cur.current = null;
      stop();
    },
    [stop],
  );
  const risky = ui?.s === "move" || (ui?.s === "got" && !ui.saved);
  useEffect(() => {
    if (!risky) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [risky]);
  useEffect(() => {
    if (ui?.s !== "note") return;
    const id = setTimeout(() => cur.current === ui && setUi(null), 12_000);
    return () => clearTimeout(id);
  }, [ui, setUi]);

  async function picked(f: File) {
    if (f.size > VID.MAX_BYTES) return note(t.err.vid_too_large);
    const type = await f.slice(0, 96).arrayBuffer().then((b) => sniffVideo(new Uint8Array(b)), () => null);
    if (!type) return note(t.err.vid_type);
    setUi({ s: "pick", file: f, type });
  }
  async function ask(x: Extract<Ui, { s: "pick" }>) {
    if (x.busy) return;
    setUi({ ...x, busy: true });
    const id = crypto.randomUUID();
    file.current = x.file;
    // ตั้งสถานะก่อนยิง: คำตอบ "รับ" อาจมาถึงทาง socket ก่อนคำตอบ HTTP
    const wait = { s: "asking", id } as const;
    try {
      const p = api(`/chat/api/rooms/${encodeURIComponent(room)}/video`, { method: "POST", body: JSON.stringify({ id, size: x.file.size, type: x.type }) });
      cur.current = wait;
      await p;
      if (cur.current === wait) setUi(wait);
    } catch (e) {
      if (cur.current !== wait) return;
      file.current = null;
      const code = e instanceof Error ? e.message : "";
      if (code === "age_required") return setUi({ s: "pick", file: x.file, type: x.type });
      note(say((t.err as Record<string, string>)[code] ?? t.err.vid_unavailable));
    }
  }
  function accept(x: Extract<Ui, { s: "offer" }>) {
    if (callBusy()) return void (tell({ id: x.id, op: "decline" }), note(t.err.call_busy)); // โทรอยู่ห้องอื่น
    setUi({ ...x, busy: true });
    tell({ id: x.id, op: "accept" });
  }
  const cancel = (id: string) => (tell({ id, op: "cancel" }), stop(), setUi(null));

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={VIDEO_ACCEPT}
        hidden
        data-testid="video-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void picked(f);
        }}
      />
      {ui && (
        <section className="vid-card" aria-label={t.row} data-testid="vid-card" data-state={ui.s}>
          {ui.s === "pick" && (
            <>
              <h3><Icon name="video" size={20} /><span>{say(t.askTitle)}</span></h3>
              <p className="vid-file"><b>{ui.file.name}</b> · {fmtSize(ui.file.size)}</p>
              <p>{t.keepOpen}</p>
              <p className="help">{say(t.direct)}</p>
              <div className="vid-btns">
                <button type="button" className="btn" onClick={() => setUi(null)}>{u.cancel}</button>
                <button type="button" className="btn btn-primary" data-testid="vid-ask" disabled={ui.busy} onClick={() => void ask(ui)}>{t.ask}</button>
              </div>
            </>
          )}
          {ui.s === "asking" && (
            <>
              <h3 role="status"><Icon name="video" size={20} /><span>{say(t.waiting)}</span></h3>
              <p>{t.keepOpen}</p>
              <div className="vid-btns"><button type="button" className="btn" onClick={() => cancel(ui.id)}>{u.cancel}</button></div>
            </>
          )}
          {ui.s === "offer" && (
            <>
              <h3 role="alert"><Icon name="video" size={20} /><span>{say(t.offer)} · {fmtSize(ui.size)}</span></h3>
              <p>{t.keepOpen}</p>
              <p className="help">{say(t.direct)}</p>
              <div className="vid-btns">
                <button type="button" className="btn" data-testid="vid-decline" onClick={() => (tell({ id: ui.id, op: "decline" }), setUi(null))}>{t.decline}</button>
                <button type="button" className="btn btn-primary" data-testid="vid-accept" disabled={ui.busy} onClick={() => accept(ui)}>{t.accept}</button>
              </div>
            </>
          )}
          {ui.s === "age" && (
            <>
              <h3 role="alert"><Icon name="video" size={20} /><span>{say(ui.done ? t.ageDone : t.age)}</span></h3>
              <div className="vid-btns">
                <button type="button" className="btn" onClick={() => setUi(null)}>{u.close}</button>
                {!ui.done && <button type="button" className="btn btn-primary" data-testid="vid-age" onClick={() => void askAge().then((ok) => ok && setUi({ s: "age", done: true }))}>{t.ageBtn}</button>}
              </div>
            </>
          )}
          {ui.s === "move" && (
            <>
              <h3 role="status"><Icon name="video" size={20} /><span>{ui.linked ? (ui.out ? t.sending : t.receiving) : t.linking}</span></h3>
              <div className="vid-bar">
                <progress max={ui.size} value={ui.n} aria-label={t.row} />
                <span data-testid="vid-pct">{Math.floor((ui.n / ui.size) * 100)}%</span>
              </div>
              <p>{t.keepOpen}</p>
              <div className="vid-btns"><button type="button" className="btn" data-testid="vid-cancel" onClick={() => cancel(ui.id)}>{u.cancel}</button></div>
            </>
          )}
          {ui.s === "got" && (
            <>
              <h3 role="status"><Icon name="video" size={20} /><span>{say(t.got)} · {fmtSize(ui.size)}</span></h3>
              {ui.unplayable ? <p>{t.cantPlay}</p> : <video src={ui.url} controls playsInline preload="metadata" data-testid="vid-play" onError={() => setUi({ ...ui, unplayable: true })} />}
              <p className="vid-warn">{isArenaApp(navigator.userAgent) ? t.appNoSave : t.willVanish}</p>
              <div className="vid-btns">
                <button type="button" className="btn" data-testid="vid-close" onClick={() => (ui.saved || confirm(t.closeAsk)) && (URL.revokeObjectURL(ui.url), setUi(null))}>{u.close}</button>
                {!isArenaApp(navigator.userAgent) && (
                  <a className="btn btn-primary" href={ui.url} download={ui.file} data-testid="vid-save" onClick={() => setTimeout(() => cur.current === ui && setUi({ ...ui, saved: true }))}>
                    <Icon name="download" size={18} /> {ui.saved ? t.saved : t.save}
                  </a>
                )}
              </div>
              <div className="vid-safe">
                {lastLine ? <ReportButton u={u} targetType="message" targetId={lastLine} room={room} /> : <ReportButton u={u} targetType="user" targetId={peer.id} />}
                <button type="button" className="btn-sm danger" data-testid="vid-block" onClick={() => void onBlock()}>{u.block}</button>
              </div>
            </>
          )}
          {ui.s === "note" && (
            <div className="vid-note" role="status" data-ok={ui.ok ? "1" : undefined}>
              <Icon name={ui.ok ? "check" : "circle-alert"} size={20} />
              <span className="grow">{ui.text}</span>
              <button type="button" className="btn-sm" onClick={() => setUi(null)}>{u.close}</button>
            </div>
          )}
        </section>
      )}
    </>
  );
});
