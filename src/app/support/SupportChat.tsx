"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { useHub } from "@/lib/use-hub";
import { emotionGesture, eyeFor, type Emotion, type Gesture } from "@/components/RobotAvatar";
import { IxzyFace } from "@/components/IxzyFace";
import { Icon } from "@/components/Icon";
import { ReportOutcome, type ReportLink } from "./ReportOutcome";
import { canGrabScreen, grabScreen } from "@/lib/screen-grab";
import { ComposerBar, enterToSend, useComposerCan, type PlusKey, type PlusRow } from "@/components/ComposerBar";
import { VoiceRecorder, type VoiceClip } from "@/app/c/[room]/Voice";
import { ackMediaNotice, kindOf, shrinkImage, uploadMedia, type AskVoice, type Uploaded } from "./media";
import { CALL_EVENT } from "./AssistantHeader";
import { AssistantCall } from "./AssistantCall";
import { hideArenaNav } from "@/lib/arena-nav-hide";
import { ATTACH_ICON } from "@/lib/icon-style";

/** เพดานเสียงที่ส่งให้ผู้ช่วย = เพดานถอดเสียงของเซิร์ฟเวอร์ (VOICE_MAX_SECONDS / VOICE_MAX_BYTES ใน support-voice.ts) */
const AI_VOICE_MAX_MS = 30_000;
const AI_VOICE_MAX_BYTES = 1_500_000;
const DOC_ACCEPT = ".pdf,application/pdf,.txt,.csv,.md,.json,text/plain,text/csv,text/markdown,application/json";
const AUDIO_ACCEPT = ".mp3,.m4a,.ogg,.webm,audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/webm";

/** ความยาวไฟล์เสียงจาก metadata ของเบราว์เซอร์ (อ่านไม่ได้ = null) */
function audioDurationMs(f: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(f);
    const a = new Audio();
    const done = (v: number | null) => (URL.revokeObjectURL(url), resolve(v));
    a.preload = "metadata";
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : null);
    a.onerror = () => done(null);
    setTimeout(() => done(null), 5000);
    a.src = url;
  });
}

type Attachment = { id: string; kind: "image" | "frame" | "pdf" | "text"; name: string; pages: number | null; url: string | null };
type Msg = { id: string; role: "user" | "ai" | "admin" | "system"; content: string; emotion: Emotion | null; source: string | null; attachment?: Attachment | null; rating: number | null; created_at: number; report?: ReportLink; choices?: string[] };
export type MediaState = { notice: boolean; cameraToAi: boolean; left: { image: number; pdf: number; text: number; frame: number }; callSecondsLeft: number };
type Data = { status: "ai" | "new" | "open" | "closed"; notice: boolean; ai: boolean; messages: Msg[]; unread: number };
type Ev = { t: "mode"; mode: string } | { t: "searching" } | { t: "emotion"; emotion: Emotion } | { t: "say"; text: string } | { t: "cutoff"; note: string } | { t: "delta"; text: string } | { t: "done"; message: Msg | null; status: Data["status"]; handoff: string | null } | { t: "error"; code: string };

/** อ่าน SSE จาก /api/support/ask ทีละ event */
async function* readEvents(res: Response): AsyncGenerator<Ev> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buf += value;
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (line.startsWith("data: ")) yield JSON.parse(line.slice(6)) as Ev;
    }
  }
}

export function SupportChat({ u, locale, initial, sendLabel, media: media0, assistantName }: { u: UI; locale: string; initial: Data; sendLabel: string; media: MediaState; assistantName: string }) {
  const [data, setData] = useState<Data>(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState<{ text: string; emotion: Emotion | null } | null>(null);
  const [state, setState] = useState<"idle" | "typing" | "waiting" | "streaming" | "error">("idle");
  const [lastEmotion, setLastEmotion] = useState<Emotion | null>(null);
  const [searching, setSearching] = useState(false);
  const [gesture, setGesture] = useState<Gesture>("wave");
  const list = useRef<HTMLDivElement | null>(null);
  // ไฟล์แนบ (#esport-ai-media)
  const [media, setMedia] = useState<MediaState>(media0);
  const [pending, setPending] = useState<(Uploaded & { preview?: string }) | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaErr, setMediaErr] = useState<string | null>(null);
  const can = useComposerCan();
  const [recErr, setRecErr] = useState<string | null>(null);
  const [busyVoice, setBusyVoice] = useState(false);
  const [askNotice, setAskNotice] = useState<null | ((ok: boolean) => void)>(null);
  const [call, setCall] = useState(false);
  const pick = useRef<Record<"camera" | "photo" | "file" | "audio", HTMLInputElement | null>>({ camera: null, photo: null, file: null, audio: null });

  const reload = useCallback(async () => {
    const d = await api<Data>("/chat/api/support").catch(() => null);
    if (d) setData(d);
  }, []);
  useHub((ev) => {
    if (ev.t === "support" || ev.t === "resync") void reload();
  });
  // #arena-nav-chat: ห้องคุยกับผู้ช่วย = ห้องแชท → ซ่อนแถบล่าง Super Apps (ช่องพิมพ์ล่างสุด)
  useEffect(() => hideArenaNav(), []);
  useEffect(() => {
    void api("/chat/api/support/read", { method: "POST" }).catch(() => {});
  }, [data.messages.length]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [data.messages.length, stream?.text]);
  // แท็กอารมณ์ค้าง 3 วิแล้วกลับตามสถานะ (เหมือนหุ่น emotion_hold_s)
  useEffect(() => {
    // สีหน้าจากแท็กค้างไว้ระหว่างพูด แล้วค่อยกลับ (#esport-ai-robot-face)
    if (!lastEmotion || state !== "idle") return;
    const t = setTimeout(() => setLastEmotion(null), 3000);
    return () => clearTimeout(t);
  }, [lastEmotion, state]);
  useEffect(() => {
    const t = setTimeout(() => setGesture("breathe"), 2600);
    return () => clearTimeout(t);
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const q = text.trim();
    if ((!q && !pending) || busy || mediaBusy) return;
    setText("");
    const att = pending;
    setPending(null);
    await askText(q, att);
  }

  /** แจ้งก่อนส่งรูป/ไฟล์/ภาพกล้องไป Anthropic ครั้งแรก — คืน true เมื่อรับทราบแล้ว */
  const ensureNotice = useCallback(async (): Promise<boolean> => {
    if (media.notice) return true;
    const ok = await new Promise<boolean>((resolve) => setAskNotice(() => resolve));
    setAskNotice(null);
    if (!ok || !(await ackMediaNotice())) return false;
    setMedia((m) => ({ ...m, notice: true }));
    return true;
  }, [media.notice]);

  async function attach(f: File | undefined) {
    setMediaErr(null);
    if (!f) return;
    const kind = kindOf(f);
    if (!kind) return setMediaErr("file_unreadable"); // ไฟล์อื่น = ยังอ่านไม่ได้
    if (kind === "pdf" && f.size > 5 * 1024 * 1024) return setMediaErr("file_too_large");
    if (kind === "text" && f.size > 100 * 1024) return setMediaErr("file_too_large");
    if (!(await ensureNotice())) return;
    setMediaBusy(true);
    try {
      const body = kind === "image" ? await shrinkImage(f) : f;
      const up = await uploadMedia(kind, kind === "image" ? f.name.replace(/\.[^.]+$/, "") + ".jpg" : f.name, body);
      setPending({ ...up, preview: up.url ?? undefined });
      setMedia((m) => ({ ...m, left: { ...m.left, [kind]: Math.max(0, m.left[kind as "image" | "pdf" | "text"] - 1) } }));
    } catch (x) {
      setMediaErr(x instanceof Error ? x.message : "media_failed");
    } finally {
      setMediaBusy(false);
    }
  }
  useEffect(() => {
    const open = () => setCall(true); // ก่อนรับทราบแชท = แสดงหน้าแจ้งก่อน (ไม่เปิดสาย)
    window.addEventListener(CALL_EVENT, open);
    return () => window.removeEventListener(CALL_EVENT, open);
  }, []);

  /** ถาม AI แล้วคืนข้อความคำตอบ (ใช้ทั้งพิมพ์ เสียง และวิดีโอคอล) · att = ไฟล์ที่อัปโหลดแล้ว */
  async function askText(q: string, att?: Uploaded | null, voice?: AskVoice, spoken = false): Promise<string | null> {
    let answer: string | null = null;
    setBusy(true);
    setState("waiting");
    setGesture("tilt");
    const mine: Msg = { id: `tmp-${Date.now()}`, role: "user", content: q, emotion: null, source: null, attachment: att ?? null, rating: null, created_at: Date.now() };
    setData((d) => ({ ...d, messages: [...d.messages, mine] }));
    try {
      const res = await fetch("/chat/api/support/ask", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ text: q, lang: locale, media: att?.id ?? null, ...(voice ? { voice: true } : {}), ...(spoken ? { spoken: true } : {}) }), signal: voice?.signal });
      if (!res.ok || !res.body) throw new Error("http");
      let emotion: Emotion | null = null;
      let full = "";
      for await (const ev of readEvents(res)) {
        if (ev.t === "searching") {
          setSearching(true);
          voice?.onSearching?.();
        }
        else if (ev.t === "emotion") {
          emotion = ev.emotion;
          voice?.onEmotion?.(ev.emotion);
          setStream((s) => ({ text: s?.text ?? "", emotion }));
          setState("streaming");
        } else if (ev.t === "cutoff") {
          voice?.onCutoff?.(ev.note);
        } else if (ev.t === "say") {
          voice?.onSay(ev.text); // #kool-voice-short: ใจความสั้นมาก่อนคำตอบเต็ม → โหมดเสียงเริ่มพูดทันที (หน้าจอแสดงคำตอบเต็มอย่างเดียว)
        } else if (ev.t === "delta") {
          setState("streaming");
          setStream((s) => ({ text: (s?.text ?? "") + ev.text, emotion: s?.emotion ?? emotion }));
          full += ev.text;
          voice?.onFull?.(full);
        } else if (ev.t === "error") {
          setState("error");
        } else if (ev.t === "done") {
          answer = ev.message?.role === "ai" ? ev.message.content : null;
          setStream(null);
          setSearching(false);
          setLastEmotion(ev.message?.emotion ?? null);
          setGesture(ev.handoff && (ev.message?.emotion ?? "neutral") === "neutral" ? "shake" : emotionGesture(ev.message?.emotion));
          setState("idle");
          await reload();
        }
      }
      // ผู้ใช้พูดแทรก: สตรีมถูกตัดกลางคัน (ไม่มี done) → ทิ้งคำตอบที่ค้างอยู่ ไม่แสดง
      if (voice?.signal?.aborted && !answer) {
        setStream(null);
        setSearching(false);
        setState("idle");
        await reload();
      }
    } catch {
      // ผู้ใช้พูดแทรก (abort) = ทิ้งคำตอบที่ค้าง ไม่ใช่ข้อผิดพลาด (#kool-voice-short F) · คำถามเดิมอยู่ในแชท
      setState(voice?.signal?.aborted ? "idle" : "error");
      setSearching(false);
      setStream(null);
      await reload();
    } finally {
      setBusy(false);
      setTimeout(() => setGesture("breathe"), 2200);
    }
    return answer;
  }

  /**
   * #ai-composer-same: ไมค์แบบเดียวกับแชทปกติ (กดค้าง/ล็อก/ฟังก่อนส่ง) และไฟล์เสียงจากแผ่น +
   * → ถอดเป็นข้อความ (Workers AI · ทิ้งเสียงทันทีเหมือนโหมดคุยด้วยเสียง) แล้วถาม AI ตามปกติ
   * ความยาว ≤ VOICE_MAX_SECONDS ของเซิร์ฟเวอร์ (30 วิ) · ขนาด ≤ 1.5 MB
   */
  async function askVoice(blob: Blob, durMs: number) {
    setMediaErr(null);
    setRecErr(null);
    if (durMs > AI_VOICE_MAX_MS || blob.size > AI_VOICE_MAX_BYTES) return setMediaErr("audio_too_long");
    if (busy || mediaBusy) return;
    setMediaBusy(true);
    setBusyVoice(true);
    try {
      const res = await fetch(`/chat/api/support/voice/transcribe?dur=${Math.round(durMs)}&lang=${encodeURIComponent(locale)}`, { method: "POST", headers: { "Content-Type": blob.type || "application/octet-stream", "x-csrf-token": csrfToken() }, body: blob }).catch(() => null);
      if (!res?.ok) {
        const code = ((await res?.json().catch(() => ({}))) as { error?: string })?.error ?? "voice_failed";
        return setMediaErr(code === "unsupported_file" ? "file_unreadable" : code);
      }
      const { text: heard } = (await res.json()) as { text: string };
      if (!heard.trim()) return setMediaErr("voice_empty");
      setMediaBusy(false);
      setBusyVoice(false);
      await askText(heard.trim(), null, undefined, true);
    } finally {
      setMediaBusy(false);
      setBusyVoice(false);
    }
  }
  async function askAudioFile(f: File | undefined) {
    if (!f) return;
    setMediaErr(null);
    if (f.size > AI_VOICE_MAX_BYTES) return setMediaErr("audio_too_long");
    const ms = await audioDurationMs(f);
    if (ms === null) return setMediaErr("file_unreadable");
    await askVoice(f, ms);
  }
  /** #ai-ask-screenshot: คอม = เลือกจอแล้วจับ 1 เฟรม · มือถือ = เลือกภาพหน้าจอจากคลังรูป → แนบด้วยระบบรูปเดิม + ใส่คำถามตั้งต้น */
  const [shotHint, setShotHint] = useState(false);
  async function askScreenshot() {
    setMediaErr(null);
    if (!text.trim()) setText(u.sup.shot.ask);
    if (!canGrabScreen()) {
      setShotHint(true);
      pick.current.photo?.click();
      return;
    }
    let f: File;
    try {
      f = await grabScreen();
    } catch {
      return; // ผู้ใช้ยกเลิกหน้าต่างเลือกจอ = ไม่ทำอะไร
    }
    await attach(f);
  }
  function onRow(key: PlusKey) {
    if (key !== "screenshot") setShotHint(false);
    if (key === "screenshot") void askScreenshot();
    else if (key === "camera") pick.current.camera?.click();
    else if (key === "library") pick.current.photo?.click();
    else if (key === "file") pick.current.file?.click();
    else if (key === "audio") pick.current.audio?.click();
  }
  const plusRows: PlusRow[] = [
    { key: "file", icon: "file-text", label: u.plusRows.file, disabled: mediaBusy },
    { key: "library", icon: "image-plus", label: u.plusRows.photos, disabled: mediaBusy },
    { key: "camera", icon: ATTACH_ICON, label: u.plusRows.camera, disabled: mediaBusy, hidden: !can.camera },
    { key: "audio", icon: "file-audio", label: u.plusRows.audio, disabled: mediaBusy || busy },
    { key: "screenshot", icon: "monitor-up", label: u.sup.shot.row, disabled: mediaBusy },
  ];

  async function human() {
    await api("/chat/api/support/human", { method: "POST", body: JSON.stringify({ lang: locale }) }).catch(() => {});
    setGesture("nod");
    await reload();
  }
  async function rate(id: string, rating: number) {
    await api(`/chat/api/support/messages/${id}/rating`, { method: "PUT", body: JSON.stringify({ rating }) }).catch(() => {});
    setData((d) => ({ ...d, messages: d.messages.map((m) => (m.id === id ? { ...m, rating } : m)) }));
  }

  const eye = eyeFor(state === "idle" && text ? "typing" : state, state === "streaming" ? stream?.emotion : lastEmotion);
  if (!data.notice) {
    return (
      <section className="stack" data-testid="support-notice">
        <div className="support-hero">
          <IxzyFace mode="happy" gesture="wave" height={150} label={u.sup.title} />
          <strong>{u.sup.title}</strong>
          <p className="help" style={{ margin: 0 }}>{u.sup.sub}</p>
        </div>
        <div className="support-notice">
          <strong>{u.sup.noticeTitle}</strong>
          <p style={{ margin: 0 }}>{u.sup.notice}</p>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await api("/chat/api/support/notice", { method: "POST" });
              setData((d) => ({ ...d, notice: true }));
            }}
          >
            {u.sup.accept}
          </button>
        </div>
      </section>
    );
  }
  return (
    <div className="room support-room">
      {/* อิ๊กซี่ติดด้านบนตลอด (อยู่นอกส่วนที่เลื่อน) · แชทพิมพ์เล็กกว่า คุยสดใหญ่ขึ้น */}
      <div className="support-face" data-testid="support-face">
        <IxzyFace mode={eye} gesture={gesture} height={240} label={u.sup.title} />
        <p className="support-face-line">
          <span className="badge" data-status={data.status}>{u.sup.status[data.status]}</span>
          <span className="help">{u.sup.mayBeWrong}</span>
        </p>
      </div>
      <div className="msgs" ref={list}>
        {(data.messages.length === 0 || !data.ai) && (
          <div className="support-hello">
            {data.messages.length === 0 && <p className="help" style={{ margin: 0 }}>{u.sup.hello}</p>}
            {!data.ai && <p className="help" style={{ margin: 0 }}>{u.sup.aiOff}</p>}
          </div>
        )}
        {data.messages.map((m, i) => (
          <div key={m.id} className={`support-msg ${m.role === "user" ? "mine" : m.role}`} data-role={m.role} data-source={m.source ?? undefined}>
            <div>
              {m.attachment && <AttachmentView a={m.attachment} u={u} />}
              <div className="bubble">{m.content}</div>
              {m.role === "ai" && (
                <>
                  <span className="ai-label"><span className="ai-chip">AI</span>{u.sup.byAi}</span>
                  <div className="support-actions">
                    <button type="button" aria-pressed={m.rating === 1} onClick={() => void rate(m.id, 1)}>👍 {u.sup.up}</button>
                    <button type="button" aria-pressed={m.rating === -1} onClick={() => void rate(m.id, -1)}>👎 {u.sup.down}</button>
                    <button type="button" className="talk-human" onClick={() => void human()}>{u.sup.human}</button>
                  </div>
                  {/* #calls-instant: ระบบถามยี่ห้อ → กดเลือก = ส่งเป็นข้อความ */}
                  {m.choices && i === data.messages.length - 1 && !stream && data.status === "ai" && (
                    <div className="support-choices" data-testid="support-choices">
                      {m.choices.map((c) => (
                        <button key={c} type="button" className="btn btn-sm" disabled={busy} onClick={() => void askText(c)}>{c}</button>
                      ))}
                    </div>
                  )}
                  {/* #ai-retry-speak (Kelvin 22:55 10 ธ.ค.): AI ไม่เข้าใจ (แท็ก <confused> · เช่นถอดเสียงผิดภาษา) → พูดใหม่ = เปิดคุยด้วยเสียง (ผ่านหน้าแจ้งเดิม) · เฉพาะคำตอบล่าสุด */}
                  {m.emotion === "confused" && i === data.messages.length - 1 && !stream && (
                    <button type="button" className="btn btn-sm ai-retry-speak" data-testid="ai-retry-speak" onClick={() => window.dispatchEvent(new Event(CALL_EVENT))}>
                      <Icon name="mic" size={18} /> {u.sup.voice.retry}
                    </button>
                  )}
                </>
              )}
              {m.role === "admin" && <span className="ai-label">{m.report ? u.reportReply.team : u.sup.admin}</span>}
              {m.report && <ReportOutcome u={u} r={m.report} onDone={() => void reload()} />}
            </div>
          </div>
        ))}
        {stream && (
          <div className="support-msg ai streaming" data-role="ai">
            <div className="bubble">{stream.text || "…"}</div>
          </div>
        )}
        {state === "waiting" && !stream && (
          <div className="support-msg ai" aria-live="polite" data-searching={searching || undefined}>
            <div className="bubble">{searching ? u.sup.searching : "…"}</div>
          </div>
        )}
        {state === "error" && <p className="err">{u.sup.error}</p>}
        {mediaErr && (
          <p className="err" data-testid="media-error" role="alert">
            {u.sup.media.errors[mediaErr as keyof typeof u.sup.media.errors] ?? u.sup.voice.errors[mediaErr as keyof typeof u.sup.voice.errors] ?? u.sup.media.errors.media_failed}
          </p>
        )}
        {recErr && <p className="err" data-testid="voice-error" role="alert">{recErr}</p>}
        {shotHint && !pending && <p className="help" data-testid="shot-hint">{u.sup.shot.pickHint}</p>}
      </div>
      <div className="composer">
        {(pending || mediaBusy) && (
          <div className="asst-pending" data-testid="media-pending">
            {mediaBusy ? <span className="help">{busyVoice ? u.sup.voice.transcribing : u.sup.media.uploading}</span> : pending && <AttachmentView a={pending} u={u} />}
            {pending && (
              <button type="button" className="ibtn" aria-label={u.sup.media.remove} title={u.sup.media.remove} onClick={() => setPending(null)}>
                <Icon name="x" />
              </button>
            )}
          </div>
        )}
        <input hidden type="file" accept="image/*" capture="environment" ref={(e) => void (pick.current.camera = e)} data-testid="pick-camera" onChange={(e) => (void attach(e.target.files?.[0]), (e.target.value = ""))} />
        <input hidden type="file" accept="image/jpeg,image/png,image/webp" ref={(e) => void (pick.current.photo = e)} data-testid="pick-photo" onChange={(e) => (void attach(e.target.files?.[0]), (e.target.value = ""))} />
        <input hidden type="file" accept={DOC_ACCEPT} ref={(e) => void (pick.current.file = e)} data-testid="pick-file" onChange={(e) => (void attach(e.target.files?.[0]), (e.target.value = ""))} />
        <input hidden type="file" accept={AUDIO_ACCEPT} ref={(e) => void (pick.current.audio = e)} data-testid="pick-audio" onChange={(e) => (void askAudioFile(e.target.files?.[0]), (e.target.value = ""))} />
        {/* #ai-composer-same: ช่องพิมพ์ชุดเดียวกับแชทปกติ (+ · ไมค์ · ส่ง) · แผ่น + เฉพาะ เอกสาร/รูป/กล้อง/ไฟล์เสียง */}
        <ComposerBar
          plusLabel={u.sup.plusMenu}
          plusTitle={u.plusTitle}
          rows={plusRows}
          onRow={onRow}
          menuFooter={
            <p className="help asst-media-left" data-testid="media-left">
              {u.sup.media.left.replace("{i}", String(media.left.image)).replace("{p}", String(media.left.pdf)).replace("{t}", String(media.left.text))}
            </p>
          }
          text={text}
          onText={setText}
          onKeyDown={enterToSend}
          placeholder={u.sup.placeholder}
          maxLength={1000}
          sendLabel={sendLabel}
          canSend={!!text.trim() || !!pending}
          sendDisabled={busy || mediaBusy}
          onSubmit={send}
          mic={<VoiceRecorder u={u} maxMs={AI_VOICE_MAX_MS} disabled={busy || mediaBusy} onClip={(c: VoiceClip) => void askVoice(c.blob, c.dur)} onError={(m) => setRecErr(m)} />}
        />
      </div>
      {askNotice && (
        <div className="asst-modal" role="dialog" aria-modal="true" aria-labelledby="media-notice-title" data-testid="media-notice">
          <div className="card stack sheet-panel">
            <strong id="media-notice-title">{u.sup.media.noticeTitle}</strong>
            <p style={{ margin: 0 }}>{u.sup.media.notice}</p>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={() => askNotice(false)}>{u.sup.media.cancel}</button>
              <button type="button" className="btn btn-primary" onClick={() => askNotice(true)}>{u.sup.media.accept}</button>
            </div>
          </div>
        </div>
      )}
      {call && data.notice && (
        <AssistantCall
          u={u}
          locale={locale}
          name={assistantName}
          cameraToAi={media.cameraToAi}
          ensureNotice={ensureNotice}
          ask={askText}
          onEnd={() => setCall(false)}
          state={state}
          emotion={state === "streaming" ? stream?.emotion ?? null : lastEmotion}
        />
      )}
    </div>
  );
}

/** ไฟล์แนบในฟองข้อความ: รูป = รูปย่อ · PDF/ข้อความ = ชื่อ + จำนวนหน้า · ภาพกล้อง = ป้าย (ลบภาพแล้ว) */
function AttachmentView({ a, u }: { a: Attachment & { preview?: string }; u: UI }) {
  if (a.kind === "image" && (a.preview ?? a.url)) return <img className="asst-att-img" src={a.preview ?? a.url!} alt={a.name} loading="lazy" data-testid="att-image" />;
  return (
    <span className="asst-att-file" data-testid={`att-${a.kind}`}>
      <Icon name={a.kind === "frame" ? "camera" : "file-text"} size={16} /> {a.kind === "frame" ? u.sup.media.frame : a.name}
      {a.pages ? ` · ${u.sup.media.pages.replace("{n}", String(a.pages))}` : ""}
    </span>
  );
}
