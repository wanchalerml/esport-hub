"use client";
/**
 * โทร 1:1 ใน DM: WebRTC P2P ตรง · signaling ผ่าน WebSocket ของห้อง DM (ไม่มี polling)
 * ICE = STUN ของ Cloudflare + TURN (credential อายุสั้น) — ICE เลือก relay เฉพาะเมื่อต่อตรงไม่ได้
 */
import { canShareScreen } from "@/lib/install";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { startRingback, startRinging, stopRinging } from "@/lib/ring";
import { Avatar } from "@/components/Avatar";
import type { UI } from "@/i18n/ui";
import type { CallSignal, ServerMsg } from "@/realtime/protocol";
import { Icon } from "@/components/Icon";
import { PHONE_ICON } from "@/lib/icon-style";

const STATS_EVERY_MS = 5 * 60_000;

type Phase = "idle" | "outgoing" | "incoming" | "connecting" | "active";
export interface DirectCallHandle {
  start(video: boolean): void;
}

interface Props {
  u: UI;
  room: string;
  peerName: string;
  sendWs: (m: unknown) => void;
  bus: EventTarget;
}

/** ไบต์ที่รับ + ต่อผ่าน TURN หรือไม่ (จาก candidate pair ที่ใช้อยู่) */
export async function readStats(pc: RTCPeerConnection): Promise<{ received: number; sent: number; relay: boolean }> {
  const stats = await pc.getStats();
  let received = 0;
  let sent = 0;
  let relay = false;
  let pairId: string | undefined;
  stats.forEach((s) => {
    if (s.type === "transport" && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId;
  });
  stats.forEach((s) => {
    if (s.type === "inbound-rtp") received += s.bytesReceived ?? 0;
    if (s.type === "outbound-rtp") sent += s.bytesSent ?? 0;
    if (s.type === "candidate-pair" && (s.id === pairId || (!pairId && s.nominated && s.state === "succeeded"))) {
      const local = stats.get(s.localCandidateId);
      const remote = stats.get(s.remoteCandidateId);
      relay = local?.candidateType === "relay" || remote?.candidateType === "relay";
    }
  });
  return { received, sent, relay };
}

/** ฝั่งโทรรอสายนานเท่านี้ก่อนวางเอง (server ตัดที่ 45 วิ) */
export const RING_MS = 30_000;

export const DirectCall = forwardRef<DirectCallHandle, Props>(function DirectCall({ u, room, peerName, sendWs, bus }, ref) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [video, setVideo] = useState(false);
  const [muted, setMuted] = useState(false);
  const [relay, setRelay] = useState<boolean | null>(null);
  const [usedMb, setUsedMb] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const callId = useRef<string | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const pending = useRef<RTCIceCandidateInit[]>([]);
  const reported = useRef(0);
  const remoteVideo = useRef<HTMLVideoElement | null>(null);
  const localVideo = useRef<HTMLVideoElement | null>(null);
  const statsTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  // แชร์จอ (#esport-screenshare): 720p/15fps + เสียงจากแท็บ/จอถ้าเบราว์เซอร์ให้ · มือถือส่วนใหญ่ไม่มี getDisplayMedia
  const [sharing, setSharing] = useState(false);
  const [remoteVideoOn, setRemoteVideoOn] = useState(false);
  const shareTracks = useRef<MediaStreamTrack[]>([]);
  const camBefore = useRef<MediaStreamTrack | null>(null);
  const uiTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** รอสาย ~30 วิ แล้ววางเอง = การ์ด "ไม่มีผู้รับสาย" (#esport-call-offline) */
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ringNote, setRingNote] = useState<string | null>(null);

  const report = useCallback(async (send = true) => {
    if (!pc.current) return;
    const s = await readStats(pc.current).catch(() => null);
    if (!s) return;
    setRelay(s.relay);
    setUsedMb(Math.round(((s.received + s.sent) / 1e6) * 10) / 10);
    if (!send) return; // อัปเดตตัวเลขบนจออย่างเดียว (getStats ในเครื่อง ไม่มีคำขอ)
    const delta = s.received - reported.current;
    if (delta > 0) {
      sendWs({ t: "media_stats", kind: s.relay ? "turn" : "p2p", bytes: delta });
      reported.current = s.received;
    }
  }, [sendWs]);

  const cleanup = useCallback(
    async (msg?: string) => {
      stopRinging();
      if (ringTimer.current) clearTimeout(ringTimer.current);
      ringTimer.current = null;
      setRingNote(null);
      if (statsTimer.current) clearInterval(statsTimer.current);
      if (uiTimer.current) clearInterval(uiTimer.current);
      for (const t of shareTracks.current) t.stop();
      shareTracks.current = [];
      setSharing(false);
      setRemoteVideoOn(false);
      statsTimer.current = null;
      uiTimer.current = null;
      await report();
      pc.current?.close();
      pc.current = null;
      local.current?.getTracks().forEach((t) => t.stop());
      local.current = null;
      callId.current = null;
      pending.current = [];
      reported.current = 0;
      setPhase("idle");
      setRelay(null);
      if (msg) setNote(msg);
    },
    [report],
  );

  const getMedia = async (withVideo: boolean) => {
    const cfg = withVideo ? { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } } : false;
    local.current = await navigator.mediaDevices.getUserMedia({ audio: true, video: cfg });
    if (localVideo.current) localVideo.current.srcObject = local.current;
  };

  const makePc = async () => {
    const res = await fetch(`/api/calls/ice?room=${encodeURIComponent(room)}`);
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "not_allowed");
    const { iceServers, forceRelay } = (await res.json()) as { iceServers: RTCIceServer[]; forceRelay?: boolean };
    const p = new RTCPeerConnection({ iceServers, iceTransportPolicy: forceRelay ? "relay" : "all" });
    pc.current = p;
    for (const t of local.current?.getTracks() ?? []) {
      const sender = p.addTrack(t, local.current!);
      if (t.kind === "video") {
        const params = sender.getParameters();
        params.encodings = [{ maxBitrate: 500_000 }]; // 360p ฟรี
        void sender.setParameters(params).catch(() => {});
      }
    }
    p.onicecandidate = (e) => sendWs({ t: "call", action: "signal", callId: callId.current, data: { candidate: e.candidate?.toJSON() ?? null } });
    p.ontrack = (e) => {
      if (e.track.kind === "video") {
        setRemoteVideoOn(true);
        e.track.onended = () => setRemoteVideoOn(false);
      }
      if (remoteVideo.current) remoteVideo.current.srcObject = e.streams[0] ?? new MediaStream([e.track]);
    };
    p.onconnectionstatechange = () => {
      if (p.connectionState === "connected") {
        setPhase("active");
        void report();
        if (!statsTimer.current) statsTimer.current = setInterval(() => void report(), STATS_EVERY_MS);
        if (!uiTimer.current) uiTimer.current = setInterval(() => void report(false), 5000);
      }
      if (p.connectionState === "failed") void cleanup(u.callEnded);
    };
    return p;
  };

  const onSignal = useCallback(async (data: CallSignal) => {
    const p = pc.current;
    if (!p) return;
    if (data.sdp) {
      await p.setRemoteDescription(data.sdp);
      for (const c of pending.current) await p.addIceCandidate(c).catch(() => {});
      pending.current = [];
      if (data.sdp.type === "offer") {
        const ans = await p.createAnswer();
        await p.setLocalDescription(ans);
        sendWs({ t: "call", action: "signal", callId: callId.current, data: { sdp: { type: "answer", sdp: ans.sdp } } });
      }
    } else if (data.candidate) {
      if (p.remoteDescription) await p.addIceCandidate(data.candidate).catch(() => {});
      else pending.current.push(data.candidate);
    }
  }, [sendWs]);

  useEffect(() => {
    const h = (e: Event) => {
      const m = (e as CustomEvent<ServerMsg>).detail;
      if (m.t === "error" && callId.current && phase === "outgoing") {
        void cleanup(u.callErrors[m.code] ?? m.code);
        return;
      }
      if (m.t !== "call") return;
      if (m.action === "invite") {
        if (callId.current) return; // ติดสายอยู่
        callId.current = m.callId;
        setVideo(m.video);
        setNote(null);
        setPhase("incoming");
        // กดรับจากจอสายเข้าหน้าอื่นมาแล้ว (?answer=) = รับเลย ไม่ต้องกดซ้ำ
        const want = new URLSearchParams(location.search).get("answer");
        if (want && want === m.callId) {
          history.replaceState(null, "", location.pathname);
          setTimeout(() => void acceptRef.current?.(), 0);
        } else startRinging();
        return;
      }
      if (m.callId !== callId.current) return;
      if (m.action === "ringing") {
        // อีกฝ่ายไม่ได้เปิดห้องนี้: บอกชัดว่าส่งแจ้งเตือนแล้วหรือยังไม่เปิดแจ้งเตือน · เปิดแอปมาแล้ว (here) = ล้างข้อความ
        setRingNote(m.here ? null : m.push ? u.calleeNotOpenPushed : u.calleeNotOpenNoPush);
        return;
      }
      if (m.action === "limits") {
        // สายที่มีผู้เยาว์ผ่านเซิร์ฟเวอร์เสมอ · ถึงเพดานข้อมูล = เหลือเสียง
        if (m.relay) setNote(u.callRelayNote);
        if (!m.video) {
          setVideo(false);
          for (const t of local.current?.getVideoTracks() ?? []) {
            t.stop();
            local.current?.removeTrack(t);
          }
          if (m.relay) setNote(`${u.callRelayNote} · ${u.callErrors.video_capped}`);
        }
        return;
      }
      if (m.action === "accept") {
        stopRinging();
        if (ringTimer.current) clearTimeout(ringTimer.current);
        ringTimer.current = null;
        setRingNote(null);
        void (async () => {
          setPhase("connecting");
          const p = await makePc().catch(async (e: Error) => {
            await cleanup(u.callErrors[e.message] ?? u.callErrors.not_allowed);
            sendWs({ t: "call", action: "hangup", callId: m.callId });
            return null;
          });
          if (!p) return;
          const offer = await p.createOffer();
          await p.setLocalDescription(offer);
          sendWs({ t: "call", action: "signal", callId: callId.current, data: { sdp: { type: "offer", sdp: offer.sdp } } });
        })();
      } else if (m.action === "signal") void onSignal(m.data);
      else if (m.action === "decline" || m.action === "hangup") void cleanup(u.callEnded);
      else if (m.action === "end") void cleanup(u.callErrors[m.reason] ?? u.callEnded);
    };
    bus.addEventListener("msg", h);
    return () => bus.removeEventListener("msg", h);
  });

  useImperativeHandle(ref, () => ({
    start: (withVideo: boolean) => {
      if (callId.current) return;
      void (async () => {
        try {
          setNote(null);
          setVideo(withVideo);
          await getMedia(withVideo);
          callId.current = crypto.randomUUID();
          setPhase("outgoing");
          startRingback(); // เสียงรอสาย
          sendWs({ t: "call", action: "invite", callId: callId.current, video: withVideo });
          const id = callId.current;
          ringTimer.current = setTimeout(() => {
            if (callId.current !== id) return;
            sendWs({ t: "call", action: "hangup", callId: id, reason: "no_answer" });
            void cleanup(u.noAnswer);
          }, RING_MS);
        } catch {
          await cleanup(u.callErrors.permission);
        }
      })();
    },
  }));

  const renegotiate = async (p: RTCPeerConnection) => {
    const offer = await p.createOffer();
    await p.setLocalDescription(offer);
    sendWs({ t: "call", action: "signal", callId: callId.current, data: { sdp: { type: "offer", sdp: offer.sdp } } });
  };

  const stopShare = async () => {
    const p = pc.current;
    for (const t of shareTracks.current) t.stop();
    if (p) {
      const vs = p.getSenders().find((x) => x.track && shareTracks.current.includes(x.track));
      if (camBefore.current && vs) await vs.replaceTrack(camBefore.current).catch(() => {});
      else {
        for (const x of p.getSenders()) if (x.track && shareTracks.current.includes(x.track)) p.removeTrack(x);
        await renegotiate(p).catch(() => {});
      }
      // เสียงจากจอที่เพิ่มเป็น track แยก → เอาออก
      for (const x of p.getSenders()) if (x.track && x.track.kind === "audio" && shareTracks.current.includes(x.track)) p.removeTrack(x);
    }
    shareTracks.current = [];
    camBefore.current = null;
    setSharing(false);
  };

  const startShare = async () => {
    const p = pc.current;
    if (!p) return;
    const cfgRes = await fetch("/api/calls/config").then((r) => r.json()).catch(() => ({}));
    if ((cfgRes as { screenCapped?: boolean }).screenCapped) return setNote(u.callErrors.screen_capped);
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 15 } }, audio: true });
      const v = s.getVideoTracks()[0];
      const a = s.getAudioTracks()[0];
      shareTracks.current = [v, ...(a ? [a] : [])];
      v.onended = () => void stopShare();
      const camSender = p.getSenders().find((x) => x.track?.kind === "video");
      let needNego = false;
      if (camSender) {
        camBefore.current = camSender.track;
        await camSender.replaceTrack(v);
      } else {
        const sender = p.addTrack(v, s);
        const params = sender.getParameters();
        params.encodings = [{ maxBitrate: 1_200_000 }];
        void sender.setParameters(params).catch(() => {});
        needNego = true;
      }
      if (a) {
        p.addTrack(a, s);
        needNego = true;
      }
      if (needNego) await renegotiate(p);
      setSharing(true);
    } catch {
      setSharing(false);
    }
  };

  const accept = async () => {
    stopRinging();
    try {
      await getMedia(video);
      setPhase("connecting");
      await makePc();
      sendWs({ t: "call", action: "accept", callId: callId.current });
    } catch (e) {
      sendWs({ t: "call", action: "decline", callId: callId.current });
      await cleanup(u.callErrors[e instanceof Error ? e.message : ""] ?? u.callErrors.permission);
    }
  };

  const acceptRef = useRef<(() => Promise<void>) | null>(null);
  acceptRef.current = accept;

  if (phase === "idle") return note ? <p className="help" style={{ margin: "4px 16px" }} onClick={() => setNote(null)}>{note}</p> : null;

  return (
    <div className="call-overlay" role="dialog" aria-label={u.callVideo}>
      <video
        ref={remoteVideo}
        className="call-remote"
        autoPlay
        playsInline
        title={u.fullscreen}
        onClick={(e) => void e.currentTarget.requestFullscreen?.().catch(() => {})}
        style={{ display: (video || remoteVideoOn) && phase === "active" ? "block" : "none" }}
      />
      {!((video || remoteVideoOn) && phase === "active") && (
        <div className="call-center">
          <Avatar name={peerName} size={96} />
          <h2>{peerName}</h2>
        </div>
      )}
      {video && <video ref={localVideo} className="call-local" autoPlay playsInline muted />}
      <p className="call-status">
        {phase === "incoming" ? (video ? u.incomingVideo : u.incomingCall) : phase === "outgoing" ? u.calling : phase === "connecting" ? "…" : u.connected}
        {phase === "active" && relay !== null && ` · ${relay ? u.viaTurn : u.direct} · ${u.dataUsed} ${usedMb} MB`}
        {sharing && ` · ${u.sharingScreen}`}
        {phase === "outgoing" && ringNote && <span className="call-ring-note">{ringNote}</span>}
        {phase === "active" && !canShareScreen() && <span className="help"> · {u.screenDesktopOnly}</span>}
      </p>
      <div className="call-actions">
        {phase === "incoming" ? (
          <>
            <button className="call-btn ok" onClick={() => void accept()}><Icon name={PHONE_ICON} />{u.accept}</button>
            <button
              className="call-btn end"
              onClick={() => {
                sendWs({ t: "call", action: "decline", callId: callId.current });
                void cleanup();
              }}
            >
              <Icon name="phone-off" />
              {u.decline}
            </button>
          </>
        ) : (
          <>
            <button
              className="call-btn"
              onClick={() => {
                const a = local.current?.getAudioTracks()[0];
                if (a) a.enabled = muted;
                setMuted(!muted);
              }}
            >
              <Icon name={muted ? "mic-off" : "mic"} />
              {muted ? u.unmute : u.mute}
            </button>
            {phase === "active" &&
              (canShareScreen() ? (
                <button className="call-btn" aria-pressed={sharing} onClick={() => void (sharing ? stopShare() : startShare())}>
                  <Icon name="monitor-up" />
                  {sharing ? u.stopShare : u.shareScreen}
                </button>
              ) : null)}
            <button
              className="call-btn end"
              onClick={() => {
                sendWs({ t: "call", action: "hangup", callId: callId.current });
                void cleanup(u.callEnded);
              }}
            >
              <Icon name="phone-off" />
              {u.hangup}
            </button>
          </>
        )}
      </div>
    </div>
  );
});
