"use client";
import type { ReactNode } from "react";
import type { UI } from "@/i18n/ui";
import { extLink, openInApp } from "@/lib/ext-link";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";

const REL = "noopener noreferrer nofollow";

/** ลิงก์ออกเว็บนอก = หน้าใหม่ (ห้อง/สายที่คุยอยู่ค้างที่เดิม) · onAsk = คนส่งยังไม่ใช่เพื่อน → ถามก่อน */
export function ExtLink({ raw, onAsk, children, ...a }: { raw: string; onAsk?: (raw: string) => void; children?: ReactNode; className?: string; title?: string; "aria-label"?: string; "data-testid"?: string }) {
  const l = extLink(raw);
  if (!l) return <span>{raw}</span>;
  const ask = onAsk ? () => onAsk(raw) : null;
  return (
    <a
      {...a}
      href={l.href}
      target="_blank"
      rel={REL}
      onClick={(e) => {
        if (ask) {
          e.preventDefault();
          ask();
        } else if (openInApp(l.href)) e.preventDefault();
      }}
      onAuxClick={(e) => {
        if (!ask || e.button !== 1) return;
        e.preventDefault();
        ask();
      }}
    >
      {children ?? l.label}
    </a>
  );
}

/** แผ่นยืนยันก่อนเปิดลิงก์จากคนที่ยังไม่ใช่เพื่อน (แทนหน้าเตือน /out) */
export function LinkAsk({ u, raw, onClose }: { u: UI; raw: string; onClose: () => void }) {
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  const l = extLink(raw);
  if (!l) return null;
  const title = u.linkAsk.replace("{host}", () => l.host);
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={onClose} data-testid="link-ask">
      <div className="card stack sheet-panel" onClick={(e) => e.stopPropagation()}>
        <strong className="link-ask-host">{title}</strong>
        <p className="help" style={{ margin: 0 }}>{u.leavingBody}</p>
        <div className="sheet-actions">
          <button type="button" className="btn" autoFocus onClick={onClose}>{u.cancel}</button>
          <a
            className="btn btn-primary"
            href={l.href}
            target="_blank"
            rel={REL}
            data-testid="link-ask-open"
            onClick={(e) => {
              if (openInApp(l.href)) e.preventDefault();
              onClose();
            }}
          >
            {u.linkOpen}
          </a>
        </div>
      </div>
    </div>
  );
}
