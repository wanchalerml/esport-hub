"use client";
/**
 * ห้องเสียง/วิดีโอกลุ่มใน channel ผ่าน Cloudflare Realtime SFU
 * - เสียงฟรีไม่จำกัด · วิดีโอฟรี 360p simulcast (h = 360p, l = 180p) ≤ 8 จอ · แชร์จอ 720p/15fps
 * - สถานะห้อง (ใครอยู่/track ไหน) มาทาง WebSocket ของห้องเดิม · คุยกับ SFU ผ่าน /api/calls/voice/* (secret อยู่ฝั่ง server)
 */
import { callBusy } from "@/lib/call-line";
import { ScreenViewer } from "@/components/ScreenViewer";
import { canShareScreen } from "@/lib/install";
import { audioConstraints, dataSaverOn, tuneSender } from "@/lib/call-quality";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, nameOf } from "@/components/Avatar";
import type { UI } from "@/i18n/ui";
import { csrfToken } from "@/lib/api";
import type { ServerMsg, VoiceState, VoiceTrack } from "@/realtime/protocol";
import type { CallConfig } from "@/server/calls/config";
import { Icon, IconButton } from "@/components/Icon";
import { SpeakerButton } from "@/components/SpeakerButton";
import { attachOutput, registerMic, startOutput } from "@/lib/audio-output";
import { VIDEO_ICON } from "@/lib/icon-style";
import { errorCode, reportClientError } from "@/lib/client-errors";
import { nativeCallState, onNativeHangup } from "@/lib/native-call";
import { useCallBackGuard } from "@/lib/use-call-back-guard";
import { markInCall } from "@/lib/back-layers";

const STATS_EVERY_MS = 5 * 60_000;

interface Props {
  u: UI;
  me: string;
  room: string;
  people: Map<string, { display_name: string | null; username: string | null; avatar_url?: string | null }>;
  sendWs: (m: unknown) => void;
  bus: EventTarget;
  /** เปิดมาแล้วเข้าห้องเลย (กดโทรกลุ่ม/รับสายกลุ่ม) */
  autoJoin?: boolean;
  /** #call-bg-keep: อยู่ในห้องเสียง = true (หน้าห้องไม่ปิด socket ตอนอยู่พื้นหลัง) */
  onBusy?: (busy: boolean) => void;
}

async function post<T>(path: string, body: unknown, keepalive = false): Promise<T> {
  const res = await fetch(`/chat/api/calls/voice/${path}`, {
    method: "POST",
    keepalive,
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "error");
  return data;
}

interface Tile {
  key: string;
  userId: string;
  kind: VoiceTrack["kind"];
  stream: MediaStream;
}

export function VoiceRoom({ u, me, room, people, sendWs, bus, autoJoin, onBusy }: Props) {
  const [joined, setJoined] = useState(false);
  useEffect(() => {
    onBusy?.(joined);
  }, [joined, onBusy]);
  useEffect(() => () => onBusy?.(false), [onBusy]);
  // #photo-viewer ข้อ 2: อยู่ในห้องเสียง = ปุ่มย้อนกลับของแอปพับไปพื้นหลัง ไม่ออกจากสาย
  useEffect(() => (joined ? markInCall() : undefined), [joined]);
  const autoDone = useRef(false);
  const [state, setState] = useState<VoiceState | null>(null);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [muted, setMuted] = useState(false);
  const [cam, setCam] = useState(false);
  const [screen, setScreen] = useState(false);
  /** tile ที่เปิดดูเต็มจอ + ซูม (#screen-share-desktop-only ③) */
  const [viewing, setViewing] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const session = useRef<string | null>(null);
  const cfg = useRef<CallConfig | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pulled = useRef(new Map<string, { mid?: string; userId: string; kind: VoiceTrack["kind"] }>());
  const unregMic = useRef<(() => void) | null>(null);
  const localTracks = useRef(new Map<string, { sender: RTCRtpTransceiver; track: MediaStreamTrack; kind: VoiceTrack["kind"] }>());
  const reported = useRef(0);
  const statsTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const showErr = (e: unknown) => {
    const c = e instanceof Error ? e.message : "error";
    reportClientError({ area: "call", code: `group:${errorCode(c, "error")}` });
    setErr(u.callErrors[c] ?? `${u.error} (${c})`);
  };
  /** ต่อคิว negotiation ทีละงาน (กัน SDP ชนกัน) */
  const serial = <T,>(fn: () => Promise<T>) => {
    const p = queue.current.then(fn, fn);
    queue.current = p.catch(() => {});
    return p;
  };

  const report = useCallback(async () => {
    if (!pc.current) return;
    let received = 0;
    (await pc.current.getStats()).forEach((s) => {
      if (s.type === "inbound-rtp") received += s.bytesReceived ?? 0;
    });
    const delta = received - reported.current;
    if (delta > 0) {
      sendWs({ t: "media_stats", kind: "sfu", bytes: delta });
      reported.current = received;
    }
  }, [sendWs]);

  /** ดึง track ของคนอื่นที่ยังไม่ได้ดึง (simulcast: จอเยอะ → ชั้นเล็ก) */
  const syncPulls = useCallback(
    (st: VoiceState) =>
      serial(async () => {
        const p = pc.current;
        if (!p || !session.current) return;
        const want = st.participants
          .filter((x) => x.user_id !== me)
          .flatMap((x) => x.tracks.map((t) => ({ sessionId: x.session_id, trackName: t.trackName, userId: x.user_id, kind: t.kind })));
        const fresh = want.filter((w) => !pulled.current.has(w.trackName));
        // คนที่ออก/ปิดกล้อง → เอา tile ออก
        const live = new Set(want.map((w) => w.trackName));
        for (const k of [...pulled.current.keys()]) if (!live.has(k)) pulled.current.delete(k);
        setTiles((ts) => ts.filter((t) => t.userId === me || live.has(t.key)));
        if (fresh.length === 0) return;
        // ชั้นที่พอดี (#esport-call-quality): จอเยอะ/ประหยัดเน็ต/ไม่ได้ดูอยู่ = ชั้นเล็ก · จอน้อย = ชั้นเต็ม (≤360p ง3)
        const rid = st.videoTiles > 4 || dataSaverOn() || document.visibilityState === "hidden" ? "l" : "h";
        const res = await post<{ requiresImmediateRenegotiation?: boolean; sessionDescription?: RTCSessionDescriptionInit; tracks?: { trackName: string; mid?: string }[] }>("pull", {
          room,
          sessionId: session.current,
          tracks: fresh.map((f) => ({ sessionId: f.sessionId, trackName: f.trackName, ...(f.kind === "video" ? { rid } : {}) })),
        });
        for (const f of fresh) {
          const mid = res.tracks?.find((t) => t.trackName === f.trackName)?.mid;
          pulled.current.set(f.trackName, { mid, userId: f.userId, kind: f.kind });
        }
        if (res.requiresImmediateRenegotiation && res.sessionDescription) {
          await p.setRemoteDescription(res.sessionDescription);
          const ans = await p.createAnswer();
          await p.setLocalDescription(ans);
          await post("renegotiate", { room, sessionId: session.current, answer: { type: "answer", sdp: ans.sdp } });
        }
      }),
    [me, room],
  );

  useEffect(() => {
    const h = (e: Event) => {
      const m = (e as CustomEvent<ServerMsg>).detail;
      if (m.t !== "voice") return;
      setState(m.state);
      if (joined) void syncPulls(m.state).catch(showErr);
      // ถูกเอาออกจากห้อง (เตะ/ถอนยินยอม/หลุด)
      if (joined && !m.state.participants.some((p) => p.user_id === me)) void leave(false);
    };
    bus.addEventListener("msg", h);
    return () => bus.removeEventListener("msg", h);
  });

  /** ส่ง track ขึ้น SFU (เสียง/กล้อง/จอ แยกคำขอ) — ถูกปฏิเสธ = ย้อน SDP + ปิด track */
  const publish = (track: MediaStreamTrack, kind: VoiceTrack["kind"], encodings?: RTCRtpEncodingParameters[]) =>
    serial(async () => {
      const p = pc.current!;
      const tr = p.addTransceiver(track, { direction: "sendonly", sendEncodings: encodings });
      // เสียง priority สูง · กล้องลดความละเอียดก่อนเฟรม · แชร์จอคงความคม (ไม่แตะ encodings simulcast)
      {
        const prm = tr.sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: string };
        if (kind !== "audio") {
          prm.degradationPreference = kind === "screen" ? "maintain-resolution" : "maintain-framerate";
          try {
            track.contentHint = kind === "screen" ? "detail" : "motion";
          } catch {
            // ไม่รองรับ
          }
          await tr.sender.setParameters(prm).catch(() => {});
        } else await tuneSender(tr.sender, { maxBitrate: encodings?.[0]?.maxBitrate });
      }
      const offer = await p.createOffer();
      await p.setLocalDescription(offer);
      const trackName = `${me}:${kind}:${crypto.randomUUID().slice(0, 8)}`;
      try {
        const res = await post<{ answer: RTCSessionDescriptionInit }>("publish", {
          room,
          sessionId: session.current,
          offer: { type: "offer", sdp: offer.sdp },
          tracks: [{ mid: tr.mid, trackName, kind }],
        });
        await p.setRemoteDescription(res.answer);
        localTracks.current.set(trackName, { sender: tr, track, kind });
        if (kind !== "audio") setTiles((ts) => [...ts, { key: trackName, userId: me, kind, stream: new MediaStream([track]) }]);
        return trackName;
      } catch (e) {
        await p.setLocalDescription({ type: "rollback" }).catch(() => {});
        tr.stop();
        track.stop();
        throw e;
      }
    });

  const unpublish = (kind: VoiceTrack["kind"]) =>
    serial(async () => {
      const entries = [...localTracks.current].filter(([, v]) => v.kind === kind);
      for (const [name, v] of entries) {
        v.track.stop();
        v.sender.stop();
        localTracks.current.delete(name);
      }
      setTiles((ts) => ts.filter((t) => !entries.some(([n]) => n === t.key)));
      if (entries.length) {
        await post("unpublish", { room, sessionId: session.current, mids: entries.map(([, v]) => v.sender.mid).filter(Boolean), trackNames: entries.map(([n]) => n) });
      }
    });

  async function join() {
    if (callBusy()) return setErr(u.callStay.busy);
    setErr(null);
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints() });
      let micTrack = mic.getAudioTracks()[0];
      // ไมค์เปลี่ยนได้ (Android: ไมค์ "อุปกรณ์สื่อสาร" = สลับเสียงออก · #call-audio-output)
      unregMic.current?.();
      unregMic.current = registerMic({
        track: () => [...localTracks.current.values()].find((v) => v.kind === "audio")?.track ?? micTrack,
        swap: async (t) => {
          const e = [...localTracks.current.values()].find((v) => v.kind === "audio");
          if (e) {
            await e.sender.sender.replaceTrack(t);
            e.track = t;
          } else micTrack = t;
        },
      });
      await startOutput(false).catch(() => {}); // ห้องเสียง/โทรกลุ่ม = เริ่มที่ลำโพงหู (เครื่องที่สลับได้) แตะลำโพงเพื่อเปิด
      const j = await post<{ sessionId: string; state: VoiceState; config: CallConfig & { videoCapped: boolean } }>("join", { room });
      session.current = j.sessionId;
      cfg.current = j.config;
      const p = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" });
      pc.current = p;
      p.ontrack = (e) => {
        const mid = e.transceiver.mid;
        const hit = [...pulled.current].find(([, v]) => v.mid === mid);
        if (!hit) return;
        const [key, v] = hit;
        if (v.kind === "audio") {
          const a = new Audio();
          a.srcObject = new MediaStream([e.track]);
          const off = attachOutput(a);
          e.track.addEventListener("ended", off);
          void a.play().catch(() => {});
        } else setTiles((ts) => [...ts.filter((t) => t.key !== key), { key, userId: v.userId, kind: v.kind, stream: new MediaStream([e.track]) }]);
      };
      setJoined(true);
      setState(j.state);
      await publish(micTrack, "audio", [{ maxBitrate: j.config.audioMaxBitrate }]);
      await syncPulls(j.state);
      statsTimer.current = setInterval(() => void report(), STATS_EVERY_MS);
    } catch (e) {
      showErr(e instanceof DOMException ? new Error("permission") : e);
      await leave(false);
    }
  }

  async function leave(notify = true) {
    if (statsTimer.current) clearInterval(statsTimer.current);
    statsTimer.current = null;
    await report().catch(() => {});
    if (notify && session.current) await post("leave", { room }).catch(() => {});
    unregMic.current?.();
    unregMic.current = null;
    for (const v of localTracks.current.values()) v.track.stop();
    localTracks.current.clear();
    pulled.current.clear();
    pc.current?.close();
    pc.current = null;
    session.current = null;
    reported.current = 0;
    setJoined(false);
    setTiles([]);
    setCam(false);
    setScreen(false);
  }

  useEffect(() => () => void leave(true), []); // eslint-disable-line react-hooks/exhaustive-deps
  // #call-native-state: อยู่ในห้องเสียง (ได้ไมค์แล้ว) = active · กล้องเปิด = video · ออก/ปิดหน้า = ended
  useEffect(() => {
    nativeCallState(joined ? "active" : "ended", joined && cam);
  }, [joined, cam]);
  useEffect(() => {
    const end = () => nativeCallState("ended");
    window.addEventListener("pagehide", end);
    return () => {
      window.removeEventListener("pagehide", end);
      end();
    };
  }, []);
  // แอปกดวางจากแจ้งเตือน = ออกจากห้องเสียง
  useEffect(() => onNativeHangup(() => void leave(true)), []); // eslint-disable-line react-hooks/exhaustive-deps
  // #call-bg-keep-fix2: ปิดหน้า (ไม่ใช่ bfcache) = ออกจากห้องทันที (keepalive ส่งได้แม้หน้ากำลังปิด) · ไม่ต้องรอช่วงรอ 30 วิ
  useEffect(() => {
    const hide = (e: PageTransitionEvent) => {
      if (!e.persisted && session.current) void post("leave", { room }, true).catch(() => {});
    };
    window.addEventListener("pagehide", hide);
    return () => window.removeEventListener("pagehide", hide);
  }, [room]);
  // กดย้อนกลับระหว่างอยู่ในห้องเสียง = อยู่หน้าเดิม + ข้อความสั้น
  const [backNote, setBackNote] = useState(false);
  useCallBackGuard(joined, () => {
    setBackNote(true);
    setTimeout(() => setBackNote(false), 3000);
  });

  async function toggleCam() {
    setErr(null);
    if (cam) return void (await unpublish("video"), setCam(false));
    const c = cfg.current!;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: c.camera.width }, height: { ideal: c.camera.height }, frameRate: { max: c.camera.frameRate } } });
      await publish(s.getVideoTracks()[0], "video", [
        { rid: "h", maxBitrate: dataSaverOn() ? Math.min(c.camera.maxBitrate, 300_000) : c.camera.maxBitrate },
        { rid: "l", scaleResolutionDownBy: 2, maxBitrate: c.simulcastLowBitrate },
      ]);
      setCam(true);
      void navigator.mediaDevices.enumerateDevices().then((d) => setMultiCam(d.filter((x) => x.kind === "videoinput").length > 1)).catch(() => {});
    } catch (e) {
      showErr(e instanceof DOMException ? new Error("permission") : e);
    }
  }

  // สลับกล้องหน้า/หลัง (#esport-call-cam-share): เปลี่ยน track ใน sender เดิม ไม่ต้อง publish ใหม่
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [multiCam, setMultiCam] = useState(false);
  async function flipCam() {
    const v = [...localTracks.current.values()].find((x) => x.kind === "video");
    if (!v) return;
    const f = facing === "user" ? "environment" : "user";
    const c = cfg.current!;
    try {
      const t = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: f, width: { ideal: c.camera.width }, height: { ideal: c.camera.height }, frameRate: { max: c.camera.frameRate } } })).getVideoTracks()[0];
      await v.sender.sender.replaceTrack(t);
      v.track.stop();
      v.track = t;
      setFacing(f);
    } catch (e) {
      showErr(e instanceof DOMException ? new Error("permission") : e);
    }
  }

  async function toggleScreen() {
    setErr(null);
    if (screen) return void (await unpublish("screen"), setScreen(false));
    const c = cfg.current!;
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { width: { max: c.screen.width }, height: { max: c.screen.height }, frameRate: { max: c.screen.frameRate } }, audio: false });
      const t = s.getVideoTracks()[0];
      t.onended = () => void unpublish("screen").then(() => setScreen(false));
      await publish(t, "screen", [{ maxBitrate: c.screen.maxBitrate }]);
      setScreen(true);
    } catch (e) {
      showErr(e instanceof DOMException ? new Error("permission") : e);
    }
  }

  const count = state?.participants.length ?? 0;
  useEffect(() => {
    if (!autoJoin || autoDone.current) return;
    autoDone.current = true;
    void join();
  }, [autoJoin]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="voice">
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <strong className="ilabel"><Icon name="volume-2" size={18} /> {u.voiceRoom} ({count})</strong>
        {state && <span className="badge ilabel"><Icon name={VIDEO_ICON} size={14} /> {state.videoTiles}/{state.maxVideoTiles}</span>}
      </div>
      {state && count > 0 && (
        <div className="inline" style={{ marginTop: 6 }}>
          {state.participants.map((p) => (
            <span key={p.user_id} className="inline" style={{ gap: 4 }}>
              <Avatar name={nameOf(people.get(p.user_id), "?")} src={people.get(p.user_id)?.avatar_url} size={22} />
              <span className="help">{p.user_id === me ? u.you : nameOf(people.get(p.user_id), "?")}</span>
              {p.away && p.user_id !== me && (
                <span className="help" data-testid="voice-away" role="status">
                  · {u.callPeerReconnecting}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
      {(() => {
        const v = tiles.find((t) => t.key === viewing);
        return v ? <ScreenViewer stream={v.stream} title={u.viewerTitle} labels={{ close: u.viewerClose, hint: u.viewerZoomHint }} onClose={() => setViewing(null)} /> : null;
      })()}
      {tiles.length > 0 && (
        <div className="tiles">
          {tiles.map((t) => (
            <video
              key={t.key}
              autoPlay
              playsInline
              muted
              data-testid="call-tile"
              onClick={() => setViewing(t.key)}
              ref={(el) => {
                if (el && el.srcObject !== t.stream) el.srcObject = t.stream;
              }}
              title={t.userId === me ? u.you : nameOf(people.get(t.userId), "?")}
            />
          ))}
        </div>
      )}
      <div className="inline" style={{ marginTop: 8 }}>
        {!joined ? (
          <button className="btn-sm primary ilabel" onClick={() => void join()}><Icon name="volume-2" size={18} />{u.joinVoice}</button>
        ) : (
          <>
            <SpeakerButton u={u} variant="icon" />
            <IconButton
              name={muted ? "mic-off" : "mic"}
              label={muted ? u.micState.off : u.micState.on}
              className={muted ? "call-off" : undefined}
              aria-pressed={muted}
              onClick={() => {
                for (const v of localTracks.current.values()) if (v.kind === "audio") v.track.enabled = muted;
                setMuted(!muted);
              }}
            />
            <IconButton name={cam ? VIDEO_ICON : "video-off"} label={cam ? u.camState.on : u.camState.off} className={cam ? "call-live" : undefined} aria-pressed={cam} data-testid="call-cam" onClick={() => void toggleCam()} />
            {cam && multiCam && <IconButton name="camera" label={u.camFlip} data-testid="call-flip" onClick={() => void flipCam()} />}
            {/* มือถือ: ปุ่มจาง (ไม่เรียก getDisplayMedia) กดแล้วบอกว่าแชร์จากคอมพิวเตอร์ได้ (#screen-share-desktop-only) */}
            <IconButton
              name="monitor-up"
              label={screen ? u.stopShare : u.shareScreen}
              aria-pressed={screen}
              data-testid="call-share"
              data-support={canShareScreen() ? "1" : "0"}
              onClick={() => (canShareScreen() ? void toggleScreen() : setErr(u.shareUnsupported))}
            />
            <IconButton name="phone-off" label={u.leaveVoice} variant="danger" onClick={() => void leave(true)} />
          </>
        )}
      </div>
      {backNote && (
        <p className="help" data-testid="voice-back-note" role="status" style={{ margin: "6px 0 0" }}>
          {u.callBackBlocked}
        </p>
      )}
      {err && <p className="err" style={{ margin: "6px 0 0" }}>{err}</p>}
    </section>
  );
}
