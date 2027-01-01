"use client";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { UI } from "@/i18n/ui";
import { callDur } from "@/lib/call-dur";
import { dropRec, getRecs, markSaved, subscribeRecs, type Recording } from "@/lib/call-record";
import { isIos } from "@/lib/audio-output";
import { setTray } from "@/lib/rec-tray";
import { useBackLayer } from "@/lib/use-back-layer";
import type { useCallRecord } from "@/lib/use-call-record";
import { Icon } from "./Icon";

type Rec = ReturnType<typeof useCallRecord>;
/** ชั้นบนสุดที่วาดทับได้ (มีอะไรเต็มจออยู่ = ต้องอยู่ข้างใน) */
const top = () => document.fullscreenElement ?? document.body;

/**
 * ป้าย "กำลังบันทึก" + เวลา + ปุ่มหยุด — ขึ้นทั้งสองฝั่ง ปิดไม่ได้
 * อยู่ในจอโทร/แถบย่อ · ถูกอะไรบังอยู่ (ดูรูป ดูจอที่แชร์ แผ่นทับ เลื่อนพ้นจอ) = ลอยไว้บนสุดของจอแทน
 */
export function RecBar({ u, rec, name }: { u: UI; rec: Rec; name: string }) {
  const { ui, note } = rec;
  useEffect(() => setTray(() => <RecTray u={u} />), [u]);
  if (ui.s === "on") return <OnBar u={u} at={ui.at} ending={ui.ending} stop={rec.stop} />;
  if (ui.s === "asking")
    return (
      <span className="rec-bar wait" role="status" data-testid="rec-wait">
        <span>{u.callRec.waiting.replace("{name}", name)}</span>
        <button type="button" onClick={rec.stop}>{u.callRec.cancel}</button>
      </span>
    );
  return note ? (
    <span className="call-ring-note" role="status" data-testid="rec-note" onClick={rec.clearNote}>
      {note}
    </span>
  ) : null;
}

function OnBar({ u, at, ending, stop }: { u: UI; at: number; ending: boolean; stop: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const home = useRef<HTMLSpanElement | null>(null);
  const [out, setOut] = useState<Element | null>(null);
  const look = () => {
    const fs = document.fullscreenElement;
    // รูป/วิดีโอเต็มจอของเบราว์เซอร์วาดป้ายทับไม่ได้ → ออกจากเต็มจอ (ป้ายต้องเห็นตลอดที่บันทึก)
    if (fs && /^(IMG|VIDEO|IFRAME)$/.test(fs.tagName)) void document.exitFullscreen?.().catch(() => {});
    const el = home.current;
    const r = el?.getBoundingClientRect();
    const hit = r && r.width ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    setOut(hit && el!.contains(hit) ? null : top());
  };
  useLayoutEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      look();
    }, 500);
    document.addEventListener("fullscreenchange", look);
    return () => {
      clearInterval(t);
      document.removeEventListener("fullscreenchange", look);
    };
  }, []);
  const body = (
    <>
      <i className="rec-dot" aria-hidden />
      <span>
        {u.callRec.on} <b className="call-timer">{callDur(Math.max(0, Math.floor((now - at) / 1000)))}</b>
      </span>
      <button type="button" disabled={ending} data-testid="rec-stop" onClick={stop}>
        {ending ? u.callRec.ending : u.callRec.stopShort}
      </button>
    </>
  );
  return (
    <>
      <span ref={home} className="rec-bar" data-testid="rec-on" data-covered={out ? "1" : undefined}>
        {body}
      </span>
      <span className="sr-only" role="status">{u.callRec.on}</span>
      {out &&
        createPortal(
          <span className="rec-bar rec-float" data-testid="rec-float">
            {body}
          </span>,
          out,
        )}
    </>
  );
}

/** อีกฝั่งขอบันทึก · ย้อนกลับ/Esc = ไม่อนุญาต · แตะนอกแผ่นไม่ถือเป็นคำตอบ */
export function RecAsk({ u, name, onAnswer }: { u: UI; name: string; onAnswer: (yes: boolean) => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const no = useRef(onAnswer);
  no.current = onAnswer;
  useBackLayer(true, () => no.current(false));
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      no.current(false);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, []);
  return createPortal(
    <div className="rec-ask" data-testid="rec-ask">
      <div ref={box} className="rec-card" role="alertdialog" aria-modal="true" aria-labelledby="rec-ask-t" aria-describedby="rec-ask-d" tabIndex={-1}>
        <span className="rec-ic"><Icon name="mic" size={28} /></span>
        <h2 id="rec-ask-t">{u.callRec.askTitle.replace("{name}", name)}</h2>
        <p id="rec-ask-d">{u.callRec.askNote}</p>
        <div className="rec-btns">
          <button type="button" className="btn" data-testid="rec-deny" onClick={() => onAnswer(false)}>{u.callRec.deny}</button>
          <button type="button" className="btn btn-primary" data-testid="rec-allow" onClick={() => onAnswer(true)}>{u.callRec.allow}</button>
        </div>
      </div>
    </div>,
    top(),
  );
}

/** หลังวางสาย: ฟัง / บันทึกลงเครื่อง / ลบ · ยังไม่บันทึก = ถามก่อนทิ้ง */
function RecTray({ u }: { u: UI }) {
  const list = useSyncExternalStore(subscribeRecs, getRecs, getRecs);
  if (!list.length) return null;
  return createPortal(
    <section className="rec-tray" aria-label={u.callRec.trayTitle} data-testid="rec-tray">
      {list.map((r) => (
        <RecItem key={r.id} u={u} r={r} />
      ))}
    </section>,
    document.body,
  );
}

function RecItem({ u, r }: { u: UI; r: Recording }) {
  const t = u.callRec;
  const [sure, setSure] = useState(false);
  const save = async () => {
    // iPhone: แอปบนหน้าจอโฮมดาวน์โหลดไฟล์จากหน้าเว็บไม่ได้ทุกรุ่น → แผ่นแชร์ของเครื่อง (บันทึกไปยังไฟล์)
    const f = new File([r.blob], r.file, { type: r.blob.type });
    if (isIos() && navigator.canShare?.({ files: [f] })) {
      try {
        await navigator.share({ files: [f] });
        markSaved(r.id);
      } catch {
        // ปิดแผ่นแชร์ = ยังไม่บันทึก
      }
      return;
    }
    const a = document.createElement("a");
    a.href = r.url;
    a.download = r.file;
    a.click();
    markSaved(r.id);
  };
  return (
    <div className="rec-card" data-testid="rec-item" data-saved={r.saved ? "1" : undefined}>
      <h2>
        {t.trayTitle} · {r.peer} · <span className="call-timer">{callDur(Math.round(r.ms / 1000))}</span>
      </h2>
      <p>{r.saved ? t.saved : t.trayNote}</p>
      <audio controls preload="metadata" src={r.url} data-testid="rec-play" />
      {sure && <p role="alert">{t.delAsk}</p>}
      <div className="rec-btns">
        {sure ? (
          <>
            <button type="button" className="btn" onClick={() => setSure(false)}>{t.cancel}</button>
            <button type="button" className="btn rec-del" data-testid="rec-del-yes" onClick={() => dropRec(r.id)}>{t.del}</button>
          </>
        ) : (
          <>
            <button type="button" className="btn" data-testid="rec-del" onClick={() => (r.saved ? dropRec(r.id) : setSure(true))}>{r.saved ? u.close : t.del}</button>
            <button type="button" className="btn btn-primary" data-testid="rec-save" onClick={() => void save()}>
              <Icon name="download" size={18} /> {t.save}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
