"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { useHub } from "@/lib/use-hub";
import { eyeFor, RobotFull, RobotHead, type Gesture } from "@/components/RobotAvatar";
import { Icon } from "@/components/Icon";
import { SEND_ICON } from "@/lib/icon-style";
import { useVoiceChat } from "./useVoiceChat";

type Emotion = "happy" | "heart" | "neutral";
type Msg = { id: string; role: "user" | "ai" | "admin" | "system"; content: string; emotion: Emotion | null; source: string | null; rating: number | null; created_at: number };
type Data = { status: "ai" | "new" | "open" | "closed"; notice: boolean; ai: boolean; messages: Msg[]; unread: number };
type Ev = { t: "mode"; mode: string } | { t: "searching" } | { t: "emotion"; emotion: Emotion } | { t: "delta"; text: string } | { t: "done"; message: Msg | null; status: Data["status"]; handoff: string | null } | { t: "error"; code: string };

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

export function SupportChat({ u, locale, initial, sendLabel }: { u: UI; locale: string; initial: Data; sendLabel: string }) {
  const [data, setData] = useState<Data>(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState<{ text: string; emotion: Emotion | null } | null>(null);
  const [state, setState] = useState<"idle" | "typing" | "waiting" | "streaming" | "error">("idle");
  const [lastEmotion, setLastEmotion] = useState<Emotion | null>(null);
  const [searching, setSearching] = useState(false);
  const [gesture, setGesture] = useState<Gesture>("wave");
  const list = useRef<HTMLDivElement | null>(null);

  const reload = useCallback(async () => {
    const d = await api<Data>("/api/support").catch(() => null);
    if (d) setData(d);
  }, []);
  useHub((ev) => {
    if (ev.t === "support" || ev.t === "resync") void reload();
  });
  useEffect(() => {
    void api("/api/support/read", { method: "POST" }).catch(() => {});
  }, [data.messages.length]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [data.messages.length, stream?.text]);
  // แท็กอารมณ์ค้าง 3 วิแล้วกลับตามสถานะ (เหมือนหุ่น emotion_hold_s)
  useEffect(() => {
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
    if (!q || busy) return;
    setText("");
    await askText(q);
  }

  /** ถาม AI แล้วคืนข้อความคำตอบ (ใช้ทั้งพิมพ์และเสียง) */
  async function askText(q: string): Promise<string | null> {
    let answer: string | null = null;
    setBusy(true);
    setState("waiting");
    setGesture("tilt");
    const mine: Msg = { id: `tmp-${Date.now()}`, role: "user", content: q, emotion: null, source: null, rating: null, created_at: Date.now() };
    setData((d) => ({ ...d, messages: [...d.messages, mine] }));
    try {
      const res = await fetch("/api/support/ask", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ text: q, lang: locale }) });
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
        } else if (ev.t === "error") {
          setState("error");
        } else if (ev.t === "done") {
          answer = ev.message?.role === "ai" ? ev.message.content : null;
          setStream(null);
          setSearching(false);
          setLastEmotion(ev.message?.emotion ?? null);
          setGesture(ev.handoff ? "shake" : ev.message?.emotion === "happy" || ev.message?.emotion === "heart" ? "wave" : "nod");
          setState("idle");
          await reload();
        }
      }
    } catch {
      setState("error");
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
  const voice = useVoiceChat({ lang: locale, ask: askText, onError: (c) => setVoiceErr(c) });

  async function human() {
    await api("/api/support/human", { method: "POST", body: JSON.stringify({ lang: locale }) }).catch(() => {});
    setGesture("nod");
    await reload();
  }
  async function rate(id: string, rating: number) {
    await api(`/api/support/messages/${id}/rating`, { method: "PUT", body: JSON.stringify({ rating }) }).catch(() => {});
    setData((d) => ({ ...d, messages: d.messages.map((m) => (m.id === id ? { ...m, rating } : m)) }));
  }

  // ตาตามสถานะเสียง: ฟัง = listen · ถอด/คิด = think · พูด = talk (ขยับตามเสียงจริง)
  const voiceEye = voice.phase === "listening" ? "listen" : voice.phase === "transcribing" || (voice.phase === "thinking" && state !== "streaming") ? "think" : voice.phase === "speaking" ? "talk" : null;
  const eye = voiceEye ?? eyeFor(state === "idle" && text ? "typing" : state, state === "streaming" ? stream?.emotion : lastEmotion);
  if (!data.notice) {
    return (
      <section className="stack" data-testid="support-notice">
        <div className="support-hero">
          <RobotFull mode="happy" gesture="wave" size={120} label={u.sup.title} />
          <strong>{u.sup.title}</strong>
          <p className="help" style={{ margin: 0 }}>{u.sup.sub}</p>
        </div>
        <div className="support-notice">
          <strong>{u.sup.noticeTitle}</strong>
          <p style={{ margin: 0 }}>{u.sup.notice}</p>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await api("/api/support/notice", { method: "POST" });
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
      <div className="msgs" ref={list}>
        <div className="support-hero">
          <RobotFull mode={eye} gesture={gesture} size={data.messages.length && !voice.active ? 84 : 130} label={u.sup.title} level={voice.phase === "speaking" ? voice.level : undefined} />
          {voice.active && <span className="badge" data-testid="voice-phase" data-phase={voice.phase}>{u.sup.voice[voice.phase as Exclude<typeof voice.phase, "off">]}</span>}
          <span className="badge" data-status={data.status}>{u.sup.status[data.status]}</span>
          {data.messages.length === 0 && <p className="help" style={{ margin: 0 }}>{u.sup.hello}</p>}
          {!data.ai && <p className="help" style={{ margin: 0 }}>{u.sup.aiOff}</p>}
          <p className="help" style={{ margin: 0 }}>{u.sup.mayBeWrong}</p>
        </div>
        {data.messages.map((m) => (
          <div key={m.id} className={`support-msg ${m.role === "user" ? "mine" : m.role}`} data-role={m.role} data-source={m.source ?? undefined}>
            {m.role === "ai" && <RobotHead size={32} mode={m.emotion === "happy" || m.emotion === "heart" ? m.emotion : "blink"} />}
            <div>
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
            <RobotHead size={32} mode={eye} />
            <div className="bubble">{stream.text || "…"}</div>
          </div>
        )}
        {state === "waiting" && !stream && (
          <div className="support-msg ai" aria-live="polite" data-searching={searching || undefined}>
            <RobotHead size={32} mode="think" />
            <div className="bubble">{searching ? u.sup.searching : "…"}</div>
          </div>
        )}
        {state === "error" && <p className="err">{u.sup.error}</p>}
        {voiceErr && <p className="err" data-testid="voice-error">{u.sup.voice.errors[voiceErr as keyof typeof u.sup.voice.errors] ?? u.sup.voice.errors.voice_failed}</p>}
        {voice.engine === "none" && <p className="help">{u.sup.voice.noVoice}</p>}
      </div>
      <div className="composer">
        <form onSubmit={send}>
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
          <button className="ibtn ibtn-accent" type="submit" disabled={busy || !text.trim()} aria-label={sendLabel}>
            <Icon name={SEND_ICON} />
          </button>
        </form>
      </div>
    </div>
  );
}
