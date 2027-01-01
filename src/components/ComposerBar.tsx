"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, IconButton, type IconName } from "@/components/Icon";
import { SEND_ICON } from "@/lib/icon-style";

/** แถวในแผ่น + (#84-plus-menu) · ห้องไหนมีแถวไหนให้ผู้เรียกเลือกเอง (ห้อง AI = เอกสาร/รูป/กล้อง/ไฟล์เสียง) */
export type PlusKey = "file" | "library" | "camera" | "audio" | "location" | "sticker" | "screenshot" | "contact";
export type PlusRow = { key: PlusKey; icon: IconName; label: string; disabled?: boolean; hidden?: boolean; title?: string };
export type QuickButton = { key: string; icon: IconName; label: string; testid: string; disabled?: boolean; expanded?: boolean; haspopup?: boolean; onClick: () => void };

/** Enter = ส่ง เฉพาะเครื่องที่มีเมาส์/คีย์บอร์ด (มือถือ Enter = ขึ้นบรรทัด) · Shift+Enter / กำลังพิมพ์ IME = ไม่ส่ง */
export function enterToSend(e: React.KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
  if (!window.matchMedia("(pointer: fine)").matches) return;
  e.preventDefault();
  e.currentTarget.form?.requestSubmit();
}

/** สูงสุดของช่องพิมพ์ (= max-height ของ .composer textarea) */
const INPUT_MAX = 160;
/** #contact-color: ช่องพิมพ์สูงตามข้อความ · แถบเลื่อนขึ้นเฉพาะเมื่อข้อความสูงเกิน 160px (รวมเส้นขอบ ไม่งั้น Chrome Windows ขึ้นแถบทั้งที่ว่าง) · ความกว้างเปลี่ยน = วัดใหม่ */
function useAutoGrow(form: React.RefObject<HTMLFormElement | null>, text: string) {
  useEffect(() => {
    const el = form.current?.querySelector("textarea");
    if (!el) return;
    let width = -1;
    const fit = () => {
      width = el.offsetWidth;
      el.style.height = "auto";
      const need = el.scrollHeight + el.offsetHeight - el.clientHeight;
      el.style.height = `${Math.min(need, INPUT_MAX)}px`;
      el.style.overflowY = need > INPUT_MAX ? "auto" : "hidden";
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    // ปรับความสูงในเฟรมถัดไป: ปรับกลางรอบของ ResizeObserver = เบราว์เซอร์โยน "ResizeObserver loop" ทุกครั้งที่ตัวหนังสือใหญ่
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => el.offsetWidth !== width && fit());
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [form, text]);
}

/** #84-plus-menu: เครื่องไม่มีกล้อง (คอมส่วนใหญ่) / ไม่มี geolocation = ซ่อนแถวนั้น */
export function useComposerCan(): { camera: boolean; location: boolean } {
  const [can, setCan] = useState<{ camera: boolean; location: boolean }>({ camera: true, location: true });
  useEffect(() => {
    const location = typeof navigator !== "undefined" && "geolocation" in navigator;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    setCan({ camera: coarse, location });
    if (coarse || !navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((d) => setCan((c) => ({ ...c, camera: d.some((x) => x.kind === "videoinput") })))
      .catch(() => {});
  }, []);
  return can;
}

export type ComposerFit = "full" | "compact" | "short";

/**
 * #chat-room-fit: placeholder ต้องอ่านได้ครบบรรทัดเดียว (จอแคบ/ตัวหนังสือใหญ่/ภาษายาว)
 * วัดจริงจากฟอนต์ของช่องพิมพ์ · full = ปุ่มใช้บ่อยครบ · compact = ปุ่มใช้บ่อยเข้าเมนู + (ทุกอย่างอยู่ในแผ่น + แล้ว) · short = compact + placeholder สั้น
 * คำนวณจากความกว้างช่องพิมพ์ + ปุ่มใช้บ่อยที่แสดงอยู่ (ค่าเดียวกันทุกโหมด) → ไม่สลับไปมา
 */
/** placeholder ไม่รวม … / ... ท้ายประโยค (ใช้วัดว่าคำอ่านครบไหม) */
export const placeholderWords = (t: string) => t.replace(/\s*(?:…|\.\.\.)\s*$/u, "");

function useComposerFit(form: React.RefObject<HTMLFormElement | null>, quickCount: number, placeholder: string, placeholderShort?: string): ComposerFit {
  const [fit, setFit] = useState<ComposerFit>("full");
  useEffect(() => {
    const f = form.current;
    const ta = f?.querySelector("textarea");
    if (!f || !ta || typeof ResizeObserver === "undefined") return;
    const canvas = document.createElement("canvas").getContext("2d");
    const decide = () => {
      if (!canvas || ta.clientWidth === 0) return;
      const cs = getComputedStyle(ta);
      canvas.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 2;
      const gap = parseFloat(getComputedStyle(f).columnGap) || 0;
      const plus = f.querySelector<HTMLElement>(".plus-btn")?.getBoundingClientRect().width ?? 44;
      const shown = [...f.querySelectorAll<HTMLElement>(".quick-btn")].reduce((n, b) => n + (b.getBoundingClientRect().width ? b.getBoundingClientRect().width + gap : 0), 0);
      const roomAll = ta.clientWidth + shown - pad; // ช่องพิมพ์เมื่อไม่มีปุ่มใช้บ่อย
      const roomFull = roomAll - quickCount * (plus + gap);
      // #195 ทาง ก (แผน v52): วัดเฉพาะคำ ไม่นับ "…" ท้ายประโยค — คำอ่านครบ จุดท้ายโดนตัดได้
      const need = (t: string) => canvas.measureText(placeholderWords(t)).width;
      const next: ComposerFit = need(placeholder) <= roomFull ? "full" : need(placeholder) <= roomAll || !placeholderShort ? "compact" : "short";
      setFit((x) => (x === next ? x : next));
    };
    const ro = new ResizeObserver(decide);
    ro.observe(f, { box: "border-box" });
    decide();
    void document.fonts?.ready.then(decide);
    return () => ro.disconnect();
  }, [form, quickCount, placeholder, placeholderShort]);
  return fit;
}

/**
 * #ai-composer-same: ช่องพิมพ์ชุดเดียวของทั้งแอป — แชทปกติ + ห้องผู้ช่วย AI ใช้ตัวนี้
 * (ปุ่ม + แผ่นเมนู · ปุ่มใช้บ่อย · ช่องพิมพ์ · ไมค์ (ไม่มีข้อความ) / ส่ง (มีข้อความ))
 * แผ่น + : เปิดแล้วโฟกัสแถวแรก · ลูกศร/Home/End เลื่อน · Esc ปิดแล้วคืนโฟกัสปุ่ม + · คลิกข้างนอก = ปิด
 */
export function ComposerBar({
  plusLabel,
  plusTitle,
  rows,
  onRow,
  quick = [],
  onPlusToggle,
  text,
  onText,
  onKeyDown,
  placeholder,
  placeholderShort,
  maxLength,
  sendLabel,
  canSend,
  sendDisabled,
  mic,
  onSubmit,
  inputRef,
  rowTitle,
  menuFooter,
}: {
  plusLabel: string;
  plusTitle: string;
  rows: PlusRow[];
  onRow: (key: PlusKey) => void;
  quick?: QuickButton[];
  onPlusToggle?: (open: boolean) => void;
  text: string;
  onText: (v: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  placeholder: string;
  /** #chat-room-fit: placeholder สั้น (ใช้เมื่อซ่อนปุ่มใช้บ่อยแล้วยังวางไม่พอ) */
  placeholderShort?: string;
  maxLength: number;
  sendLabel: string;
  /** มีอะไรให้ส่ง (ข้อความ หรือไฟล์ที่แนบรอไว้) = แสดงปุ่มส่งแทนไมค์ */
  canSend: boolean;
  sendDisabled?: boolean;
  mic: ReactNode;
  onSubmit: (e: React.FormEvent) => void;
  inputRef?: React.Ref<HTMLTextAreaElement>;
  rowTitle?: (r: PlusRow) => string | undefined;
  /** บรรทัดท้ายแผ่น + (เช่น โควตาวันนี้ของห้องผู้ช่วย) */
  menuFooter?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement | null>(null);
  const form = useRef<HTMLFormElement | null>(null);
  const visible = rows.filter((r) => !r.hidden);
  const fit = useComposerFit(form, quick.length, placeholder, placeholderShort);
  useAutoGrow(form, text);

  function toggle(next: boolean) {
    setOpen(next);
    onPlusToggle?.(next);
  }
  function close(refocus: boolean) {
    setOpen(false);
    if (refocus) form.current?.querySelector<HTMLButtonElement>("[data-testid=plus-btn]")?.focus();
  }
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menu.current?.contains(t) || (t instanceof Element && form.current?.contains(t) && t.closest("[data-testid=plus-btn]"))) return;
      setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open]);
  function keys(e: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = items.length;
      if (n) items[(i + (e.key === "ArrowDown" ? 1 : n - 1) + n) % n].focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") setOpen(false);
  }

  return (
    <>
      {open && (
        <div className="plus-menu" role="menu" aria-label={plusTitle} data-testid="plus-sheet" ref={menu} onKeyDown={keys}>
          {visible.map((r) => (
            <button
              key={r.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="plus-row"
              data-testid={`plus-${r.key}`}
              disabled={r.disabled}
              title={rowTitle?.(r) ?? r.title}
              onClick={() => (setOpen(false), onRow(r.key))}
            >
              <span className={`plus-ico plus-ico-${r.key}`} aria-hidden="true">
                <Icon name={r.icon} size={20} />
              </span>
              <span className="plus-label">{r.label}</span>
            </button>
          ))}
          {menuFooter}
        </div>
      )}
      <form ref={form} onSubmit={onSubmit} className={text.trim() ? "is-typing" : undefined} data-fit={fit}>
        <IconButton name="plus" label={plusLabel} aria-haspopup="menu" aria-expanded={open} className="plus-btn" data-testid="plus-btn" onClick={() => toggle(!open)} />
        {quick.map((q) => (
          <IconButton
            key={q.key}
            name={q.icon}
            label={q.label}
            className="quick-btn"
            data-testid={q.testid}
            data-quick={q.key}
            disabled={q.disabled}
            aria-expanded={q.expanded}
            aria-haspopup={q.haspopup ? "menu" : undefined}
            onClick={q.onClick}
          />
        ))}
        <textarea ref={inputRef} rows={1} value={text} onChange={(e) => onText(e.target.value)} onKeyDown={onKeyDown ?? enterToSend} placeholder={fit === "short" && placeholderShort ? placeholderShort : placeholder} maxLength={maxLength} aria-label={placeholder} enterKeyHint="send" />
        {canSend ? <IconButton name={SEND_ICON} label={sendLabel} variant="accent" type="submit" disabled={sendDisabled} data-testid="send-btn" /> : mic}
      </form>
    </>
  );
}
