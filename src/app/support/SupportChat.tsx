"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { useHub } from "@/lib/use-hub";
import { emotionGesture, eyeFor, type Emotion, type Gesture } from "@/components/RobotAvatar";
import { RobotFace } from "@/components/RobotFace";
import { Icon } from "@/components/Icon";
import { SEND_ICON } from "@/lib/icon-style";
import { useVoiceChat } from "./useVoiceChat";
import { ackMediaNotice, kindOf, shrinkImage, uploadMedia, type Uploaded } from "./media";
import { CALL_EVENT } from "./AssistantHeader";
import { AssistantCall } from "./AssistantCall";
import { hideArenaNav } from "@/lib/arena-nav-hide";

type Attachment = { id: string; kind: "image" | "frame" | "pdf" | "text"; name: string; pages: number | null; url: string | null };
type Msg = { id: string; role: "user" | "ai" | "admin" | "system"; content: string; emotion: Emotion | null; source: string | null; attachment?: Attachment | null; rating: number | null; created_at: number };
export type MediaState = { notice: boolean; cameraToAi: boolean; left: { image: number; pdf: number; text: number; frame: number }; callSecondsLeft: number };
type Data = { status: "ai" | "new" | "open" | "closed"; notice: boolean; ai: boolean; messages: Msg[]; unread: number };
type Ev = { t: "mode"; mode: string } | { t: "searching" } | { t: "emotion"; emotion: Emotion } | { t: "delta"; text: string } | { t: "done"; message: Msg | null; status: Data["status"]; handoff: string | null } | { t: "error"; code: string } | { t: "stopped" };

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
  /** สถานะคุยเสียงล่าสุด (ซิงก์จาก useVoiceChat ด้านล่าง) — ใช้ค้างสีหน้าระหว่างพูด */
  const [voicePhase, setVoicePhase] = useState<string>("off");
  const [searching, setSearching] = useState(false);
  const [gesture, setGesture] = useState<Gesture>("wave");
  const list = useRef<HTMLDivElement | null>(null);
  // ไฟล์แนบ (#esport-ai-media)
  const [media, setMedia] = useState<MediaState>(media0);
  const [pending, setPending] = useState<(Uploaded & { preview?: string }) | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaErr, setMediaErr] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [askNotice, setAskNotice] = useState<null | ((ok: boolean) => void)>(null);
  const [call, setCall] = useState(false);
  const pick = useRef<Record<"camera" | "photo" | "file", HTMLInputElement | null>>({ camera: null, photo: null, file: null });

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
    if (!lastEmotion || state !== "idle" || voicePhase === "speaking") return;
    const t = setTimeout(() => setLastEmotion(null), 3000);
    return () => clearTimeout(t);
  }, [lastEmotion, state, voicePhase]);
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
    setMenu(false);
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
  async function askText(q: string, att?: Uploaded | null, signal?: AbortSignal): Promise<string | null> {
    let answer: string | null = null;
    setBusy(true);
    setState("waiting");
    setGesture("tilt");
    const mine: Msg = { id: `tmp-${Date.now()}`, role: "user", content: q, emotion: null, source: null, attachment: att ?? null, rating: null, created_at: Date.now() };
    setData((d) => ({ ...d, messages: [...d.messages, mine] }));
    try {
      const res = await fetch("/chat/api/support/ask", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ text: q, lang: locale, media: att?.id ?? null }), signal });
      if (!res.ok || !res.body) throw new Error("http");
      let emotion: Emotion | null = null;
      for await (const ev of readEvents(res)) {
        if (ev.t === "searching") setSearching(true);
        else if (ev.t === "emotion") {
          emotion = ev.emotion;
          setStream((s) => ({ text: s?.text ?? "", emotion }));
          setState("streaming");
        } else if (ev.t === "delta") {
          setState("streaming");
          setStream((s) => ({ text: (s?.text ?? "") + ev.text, emotion: s?.emotion ?? emotion }));
        } else if (ev.t === "stopped") {
          setStream(null);
          setSearching(false);
          setState("idle");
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
    } catch {
      // กด "หยุดตอบ" (#kool-stop-answer) = ยกเลิกเอง ไม่ใช่ข้อผิดพลาด · คำตอบครึ่งเดียวไม่บันทึก
      setState(signal?.aborted ? "idle" : "error");
      setSearching(false);
      setStream(null);
      await reload();
    } finally {
      setBusy(false);
      setTimeout(() => setGesture("breathe"), 2200);
    }
    return answer;
  }

  const [voiceErr, setVoiceErr] = useState<string | null>(null);
  const voice = useVoiceChat({ lang: locale, ask: (q, signal) => askText(q, null, signal), onError: (c) => setVoiceErr(c) });
  useEffect(() => setVoicePhase(voice.phase), [voice.phase]);

  async function human() {
    await api("/chat/api/support/human", { method: "POST", body: JSON.stringify({ lang: locale }) }).catch(() => {});
    setGesture("nod");
    await reload();
  }
  async function rate(id: string, rating: number) {
    await api(`/chat/api/support/messages/${id}/rating`, { method: "PUT", body: JSON.stringify({ rating }) }).catch(() => {});
    setData((d) => ({ ...d, messages: d.messages.map((m) => (m.id === id ? { ...m, rating } : m)) }));
  }

  // ตาตามสถานะเสียง: ฟัง = listen · ถอด/คิด = think · พูด = talk (ขยับตามเสียงจริง)
  // พูด: แท็ก happy/heart = ตาตามอารมณ์ค้างไว้ตลอดประโยค · neutral = talk ขยับตามเสียงจริง
  const speakingEye = lastEmotion === "happy" || lastEmotion === "heart" ? lastEmotion : "talk";
  const voiceEye = voice.phase === "listening" ? "listen" : voice.phase === "transcribing" || (voice.phase === "thinking" && state !== "streaming") ? "think" : voice.phase === "speaking" ? speakingEye : null;
  const eye = voiceEye ?? eyeFor(state === "idle" && text ? "typing" : state, state === "streaming" ? stream?.emotion : lastEmotion);
  if (!data.notice) {
    return (
      <section className="stack" data-testid="support-notice">
        <div className="support-hero">
          <RobotFace mode="happy" gesture="wave" height={150} label={u.sup.title} />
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
      {/* หัวหุ่นติดด้านบนตลอด (อยู่นอกส่วนที่เลื่อน) · แชทพิมพ์เล็กกว่า คุยสดใหญ่ขึ้น */}
      <div className="support-face" data-testid="support-face" data-voice={voice.active || undefined}>
        <RobotFace mode={eye} gesture={gesture} height={240} label={u.sup.title} level={voice.phase === "speaking" ? voice.level : undefined} />
        <p className="support-face-line">
          {voice.active && <span className="badge" data-testid="voice-phase" data-phase={voice.phase}>{u.sup.voice[voice.phase as Exclude<typeof voice.phase, "off">]}</span>}
          {(voice.phase === "thinking" || voice.phase === "speaking") && (
            <button type="button" className="asst-call-stop asst-call-stop-sm" data-testid="voice-stop-answer" onClick={voice.interrupt}>
              <span aria-hidden="true" className="asst-call-stop-ico" />
              {u.sup.voice.stopAnswer}
            </button>
          )}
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
        {data.messages.map((m) => (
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
                </>
              )}
              {m.role === "admin" && <span className="ai-label">{u.sup.admin}</span>}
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
        {voiceErr && <p className="err" data-testid="voice-error">{u.sup.voice.errors[voiceErr as keyof typeof u.sup.voice.errors] ?? u.sup.voice.errors.voice_failed}</p>}
        {voice.engine === "none" && <p className="help">{u.sup.voice.noVoice}</p>}
        {mediaErr && <p className="err" data-testid="media-error" role="alert">{u.sup.media.errors[mediaErr as keyof typeof u.sup.media.errors] ?? u.sup.media.errors.media_failed}</p>}
      </div>
      <div className="composer">
        {(pending || mediaBusy) && (
          <div className="asst-pending" data-testid="media-pending">
            {mediaBusy ? <span className="help">{u.sup.media.uploading}</span> : pending && <AttachmentView a={pending} u={u} />}
            {pending && (
              <button type="button" className="ibtn" aria-label={u.sup.media.remove} title={u.sup.media.remove} onClick={() => setPending(null)}>
                <Icon name="x" />
              </button>
            )}
          </div>
        )}
        {menu && (
          <div className="asst-attach-menu" role="menu" data-testid="attach-menu">
            <button type="button" role="menuitem" onClick={() => pick.current.camera?.click()}><Icon name="camera" /> {u.sup.media.camera}</button>
            <button type="button" role="menuitem" onClick={() => pick.current.photo?.click()}><Icon name="image-plus" /> {u.sup.media.photo}</button>
            <button type="button" role="menuitem" onClick={() => pick.current.file?.click()}><Icon name="file-text" /> {u.sup.media.file}</button>
            <p className="help" data-testid="media-left">{u.sup.media.left.replace("{i}", String(media.left.image)).replace("{p}", String(media.left.pdf)).replace("{t}", String(media.left.text))}</p>
          </div>
        )}
        <input hidden type="file" accept="image/*" capture="environment" ref={(e) => void (pick.current.camera = e)} data-testid="pick-camera" onChange={(e) => (void attach(e.target.files?.[0]), (e.target.value = ""))} />
        <input hidden type="file" accept="image/jpeg,image/png,image/webp" ref={(e) => void (pick.current.photo = e)} data-testid="pick-photo" onChange={(e) => (void attach(e.target.files?.[0]), (e.target.value = ""))} />
        <input hidden type="file" ref={(e) => void (pick.current.file = e)} data-testid="pick-file" onChange={(e) => (void attach(e.target.files?.[0]), (e.target.value = ""))} />
        <form onSubmit={send}>
          <button type="button" className="ibtn voice-btn" aria-label={u.sup.media.attach} title={u.sup.media.attach} aria-expanded={menu} data-testid="attach-toggle" onClick={() => setMenu((x) => !x)} disabled={mediaBusy}>
            <Icon name="paperclip" />
          </button>
          <button
            type="button"
            className={voice.active ? "ibtn ibtn-accent voice-btn voice-live" : "ibtn voice-btn"}
            aria-pressed={voice.active}
            aria-label={voice.active ? u.sup.voice.stop : u.sup.voice.start}
            title={voice.active ? u.sup.voice.stop : u.sup.voice.start}
            data-testid="voice-toggle"
            onClick={() => {
              setVoiceErr(null);
              if (voice.active) voice.stop();
              else void voice.start();
            }}
          >
            <Icon name={voice.active ? "square" : "mic"} />
          </button>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={u.sup.placeholder} aria-label={u.sup.placeholder} rows={1} maxLength={1000} />
          <button className="ibtn ibtn-accent" type="submit" disabled={busy || mediaBusy || (!text.trim() && !pending)} aria-label={sendLabel}>
            <Icon name={SEND_ICON} />
          </button>
        </form>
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
          beforeStart={() => voice.stop()}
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
