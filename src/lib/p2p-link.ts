/** #chat-video-p2p: เส้นทาง WebRTC ของการส่งวิดีโอ 1 ครั้ง (data channel อย่างเดียว ไม่มีไมค์/กล้อง) */
import type { CallSignal } from "@/realtime/protocol";
import { pumpVideo, VideoReceiver } from "./p2p-video";

const LOW = 256 * 1024;
const LINK_MS = 30_000;
/** ไม่มีข้อมูลใหม่นานเท่านี้ = ถือว่าหลุด */
const STALL_MS = 30_000;
const STAT_MS = 10_000;
/** เส้นทางปิดไปแล้ว: รอผลจริงจากห้องก่อน (อีกฝั่งรับครบ/กดยกเลิก) จึงค่อยบอกว่าหลุด */
const GRACE_MS = 4_000;

async function viaRelay(pc: RTCPeerConnection): Promise<boolean> {
  const st = await pc.getStats();
  let pair: { localCandidateId?: string; remoteCandidateId?: string } | undefined;
  st.forEach((r) => {
    if (r.type === "transport" && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId) as typeof pair;
    else if (!pair && r.type === "candidate-pair" && r.state === "succeeded" && r.nominated) pair = r;
  });
  return [pair?.localCandidateId, pair?.remoteCandidateId].some((id) => id && (st.get(id) as { candidateType?: string } | undefined)?.candidateType === "relay");
}

export interface LinkEvents {
  signal: (d: CallSignal) => void;
  open: () => void;
  progress: (bytes: number) => void;
  /** ผู้รับเท่านั้น: ครบ ตรวจแล้ว */
  file?: (b: Blob) => void;
  stat: (relay: boolean, bytes: number) => void;
  fail: (why: "link" | "lost" | "bad_file") => void;
}

/** 1 การส่ง = 1 RTCPeerConnection ที่มี data channel อย่างเดียว · สร้างหลังผู้รับกดรับแล้วเท่านั้น */
export class VideoLink {
  private pc: RTCPeerConnection;
  private stopped = false;
  private opened = false;
  private bytes = 0;
  private last = Date.now();
  private ice: RTCIceCandidateInit[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private q: Promise<void> = Promise.resolve();

  constructor(
    ice: { iceServers: RTCIceServer[]; forceRelay?: boolean },
    private role: { file: Blob } | { size: number },
    private ev: LinkEvents,
  ) {
    this.pc = new RTCPeerConnection({ iceServers: ice.iceServers, iceTransportPolicy: ice.forceRelay ? "relay" : "all" });
    this.pc.onicecandidate = (e) => e.candidate && ev.signal({ candidate: e.candidate.toJSON() as CallSignal["candidate"] });
    this.pc.onconnectionstatechange = () => this.pc.connectionState === "failed" && this.dropped();
    this.timers.push(
      setInterval(() => {
        const quiet = Date.now() - this.last;
        if (!this.opened ? quiet > LINK_MS : quiet > STALL_MS) this.fail();
      }, 1000),
      setInterval(() => void this.stat(), STAT_MS),
    );
    if ("file" in role) this.wire(this.pc.createDataChannel("v", { ordered: true }));
    else this.pc.ondatachannel = (e) => this.wire(e.channel);
    if ("file" in role)
      this.step(async () => {
        await this.pc.setLocalDescription(await this.pc.createOffer());
        ev.signal({ sdp: { type: "offer", sdp: this.pc.localDescription!.sdp } });
      });
  }
  private step(f: () => Promise<void>) {
    this.q = this.q.then(() => (this.stopped ? undefined : f())).catch(() => this.fail());
  }
  private fail(why?: "bad_file") {
    if (this.stopped) return;
    const w = why ?? (this.opened ? "lost" : "link");
    this.close();
    this.ev.fail(w);
  }
  private gone = false;
  private dropped() {
    if (this.gone || this.stopped) return;
    this.gone = true;
    this.timers.push(setInterval(() => this.fail(), GRACE_MS));
  }
  private async stat() {
    if (this.opened && !this.stopped) this.ev.stat(await viaRelay(this.pc).catch(() => false), this.bytes);
  }
  private moved(n: number) {
    if (n > this.bytes) this.last = Date.now();
    this.bytes = Math.max(this.bytes, n);
    this.ev.progress(this.bytes);
  }

  signal(d: CallSignal) {
    this.step(async () => {
      if (d.sdp) {
        await this.pc.setRemoteDescription(d.sdp);
        for (const c of this.ice.splice(0)) await this.pc.addIceCandidate(c).catch(() => {});
        if (d.sdp.type === "offer") {
          await this.pc.setLocalDescription(await this.pc.createAnswer());
          this.ev.signal({ sdp: { type: "answer", sdp: this.pc.localDescription!.sdp } });
        }
      } else if (d.candidate) {
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(d.candidate).catch(() => {});
        else this.ice.push(d.candidate);
      }
    });
  }

  private wire(ch: RTCDataChannel) {
    ch.binaryType = "arraybuffer";
    ch.bufferedAmountLowThreshold = LOW;
    const role = this.role;
    ch.onclose = () => this.dropped();
    const start = () => {
      if (this.opened || this.stopped) return;
      this.opened = true;
      this.last = Date.now();
      this.ev.open();
      if (!("file" in role)) return;
      const drained = () =>
        new Promise<void>((ok) => {
          const t = setTimeout(ok, 250);
          ch.onbufferedamountlow = () => (clearTimeout(t), ok());
        });
      pumpVideo(role.file, ch, { drained, stopped: () => this.stopped || ch.readyState !== "open", progress: (n) => this.moved(n) }).then(
        (ok) => {
          if (!ok) return this.dropped();
          this.last = Date.now(); // รอผู้รับตรวจแล้วบอกว่าครบ (ผ่านห้อง)
        },
        () => this.fail(), // อ่านไฟล์ไม่ได้ (ถูกลบ/ย้ายระหว่างส่ง)
      );
    };
    if (!("file" in role)) {
      const rx = new VideoReceiver(
        role.size,
        (b) =>
          void this.stat().then(() => {
            if (this.stopped) return;
            this.close();
            this.ev.file?.(b);
          }),
        () => this.fail("bad_file"),
      );
      ch.onmessage = (e: MessageEvent<ArrayBuffer | string>) => {
        rx.push(e.data);
        this.moved(rx.got);
      };
    }
    ch.onopen = start;
    if (ch.readyState === "open") start();
  }

  close() {
    if (this.stopped) return;
    this.stopped = true;
    for (const t of this.timers) clearInterval(t);
    this.pc.close();
  }
}
