"use client";
/**
 * #photo-multi (issue #207 PR 3): หน้าดูก่อนส่ง — เลือก/ถ่าย/วาง/ลากวาง ≤ 10 รูป → เอาออก เรียงลำดับ พิมพ์คำบรรยาย → ส่งเป็นข้อความเดียว
 * บางรูปอัปโหลดไม่สำเร็จ = ยังไม่ส่ง · ลองใหม่เฉพาะรูปนั้น หรือเอาออกแล้วส่งที่เหลือ · ยกเลิก = ลบรูปที่อัปโหลดไปแล้ว
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, IconButton } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { errorCode, reportClientError } from "@/lib/client-errors";
import { shrinkImage } from "@/lib/image-shrink";
import { gridOf, movePhoto, PHOTO_MAX, takePhotos, toUpload, UPLOAD_MAX_MS, type Photo } from "@/lib/photo-send";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";

const PARALLEL = 2;

export function PhotoSheet({
  u,
  room,
  add,
  replyTo,
  onAdded,
  onPick,
  onSent,
  onClose,
}: {
  u: UI;
  room: string;
  /** ไฟล์ที่เพิ่งเลือก/วาง (หน้าห้องส่งเข้ามา) */
  add: File[];
  replyTo?: string;
  onAdded: () => void;
  onPick: () => void;
  onSent: () => void;
  onClose: () => void;
}) {
  const t = u.photoSend;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const list = useRef<Photo[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [phase, setPhase] = useState<"edit" | "up" | "send">("edit");
  const [note, setNote] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const nonce = useRef(crypto.randomUUID());
  const done = useRef(false);
  const box = useRef<HTMLDivElement | null>(null);
  const update = (next: Photo[]) => {
    list.current = next;
    setPhotos(next);
  };
  const patch = (id: string, p: Partial<Photo>) => update(list.current.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const discard = (keys: string[]) => {
    if (keys.length) void api("/chat/api/upload/discard", { method: "POST", body: JSON.stringify({ room, keys }), keepalive: true }).catch(() => {}); // ไม่ถึง = server เก็บกวาดเองใน 24 ชม.
  };

  useEffect(() => {
    if (!add.length) return;
    // กำลังอัปโหลด/ส่ง = ไม่รับรูปเพิ่ม (รูปที่เพิ่มตอนนี้จะไม่ไปกับข้อความที่กำลังส่ง)
    if (phase !== "edit") {
      setNote(t.busy);
      return onAdded();
    }
    const { take, over } = takePhotos(list.current.length, add);
    const fresh = take.map((file): Photo => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file), state: "ready" }));
    update([...list.current, ...fresh]);
    if (fresh.length) setSel((s) => s ?? fresh[0].id);
    setNote(over ? t.max.replace("{n}", String(PHOTO_MAX)) : null);
    onAdded();
  }, [add]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => {
      abort.current?.abort();
      for (const p of list.current) URL.revokeObjectURL(p.url);
      if (!done.current) discard(list.current.flatMap((p) => p.key ?? []));
      from?.focus?.();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    if (phase !== "send") onClose(); // กำลังบันทึกข้อความ = รอผลก่อน (ไม่งั้นไม่รู้ว่าส่งหรือยัง)
  };
  useBackLayer(true, close);
  useEscape(true, close);

  const busy = phase !== "edit";
  const cur = photos.find((p) => p.id === sel) ?? photos[0];
  const at = cur ? photos.indexOf(cur) : -1;
  const failed = photos.filter((p) => p.state === "failed").length;
  const uploaded = photos.filter((p) => p.state === "done").length;

  function remove(p: Photo) {
    const i = list.current.findIndex((x) => x.id === p.id);
    const next = list.current.filter((x) => x.id !== p.id);
    URL.revokeObjectURL(p.url);
    if (p.key) discard([p.key]);
    update(next);
    nonce.current = crypto.randomUUID();
    setNote(null);
    if (!next.length) return onClose();
    setSel(next[Math.min(i, next.length - 1)].id);
  }

  async function upload(p: Photo, all: AbortSignal) {
    patch(p.id, { state: "up", error: undefined });
    let blob: Blob | null = null;
    // หยุดเมื่อปิดแผ่น (all) หรือรูปนี้ช้าเกินกำหนด (เน็ตค้าง) — อย่างหลัง = ล้ม ให้ลองใหม่
    const one = new AbortController();
    const signal = one.signal;
    const stop = () => one.abort();
    all.addEventListener("abort", stop);
    const timer = setTimeout(stop, UPLOAD_MAX_MS);
    const late = new Promise<never>((_, no) => signal.addEventListener("abort", () => no(new Error("upload_timeout"))));
    late.catch(() => {});
    try {
      blob = await Promise.race([shrinkImage(p.file), late]);
      const res = await fetch(`/chat/api/upload?room=${encodeURIComponent(room)}`, { method: "POST", headers: { "Content-Type": blob.type || p.file.type, "x-csrf-token": csrfToken() }, body: blob, signal });
      const r = (await res.json().catch(() => ({}))) as { key?: string; error?: string };
      if (!res.ok || !r.key) throw Object.assign(new Error(r.error ?? "upload_failed"), { status: res.status });
      if (all.aborted) return discard([r.key]);
      patch(p.id, { state: "done", key: r.key });
    } catch (e) {
      if (all.aborted) return;
      const code = signal.aborted ? "upload_timeout" : errorCode(e, "upload_network");
      reportClientError({ area: "image", code, mime: blob?.type || p.file.type, size: blob?.size ?? p.file.size, status: (e as { status?: number }).status ?? null });
      patch(p.id, { state: "failed", error: u.safetyErrors[e instanceof Error ? e.message : ""] ?? t.failedOne });
    } finally {
      clearTimeout(timer);
      all.removeEventListener("abort", stop);
    }
  }

  async function send() {
    if (busy || !list.current.length) return;
    setNote(null);
    setPhase("up");
    const ac = new AbortController();
    abort.current = ac;
    const queue = toUpload(list.current);
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let p = queue.shift(); p && !ac.signal.aborted; p = queue.shift()) await upload(p, ac.signal);
    }));
    if (ac.signal.aborted) return;
    const bad = list.current.filter((p) => p.state !== "done");
    if (bad.length) {
      setPhase("edit");
      setSel(bad[0].id);
      setNote(t.failedSome.replace("{n}", String(bad.length)));
      return;
    }
    setPhase("send");
    try {
      await api(`/chat/api/rooms/${encodeURIComponent(room)}/messages`, {
        method: "POST",
        body: JSON.stringify({ nonce: nonce.current, content: caption.trim() || null, attachments: list.current.map((p) => p.key), ...(replyTo ? { reply_to: replyTo } : {}) }),
      });
      done.current = true;
      onSent();
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      // รูปที่อัปโหลดไว้ถูกเก็บกวาดแล้ว (เปิดค้างเกิน 24 ชม.) → อัปโหลดใหม่ตอนกดส่งอีกครั้ง
      if (code === "photo_expired") update(list.current.map((p) => ({ ...p, state: "ready", key: undefined })));
      setPhase("edit");
      setNote(u.safetyErrors[code] ?? t.failedMsg);
    }
  }

  const label = (key: string, i: number) => key.replace("{i}", String(i + 1)).replace("{n}", String(photos.length));
  return (
    <div className="photo-sheet" role="dialog" aria-modal="true" aria-label={t.title} data-testid="photo-sheet" ref={box} tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const els = [...box.current!.querySelectorAll<HTMLElement>("button:not(:disabled), textarea:not(:disabled)")];
        const [first, last] = [els[0], els[els.length - 1]];
        const atStart = document.activeElement === first || document.activeElement === box.current;
        if (e.shiftKey ? !atStart : document.activeElement !== last) return;
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }}
    >
      <header className="photo-sheet-top">
        <IconButton name="x" label={t.cancel} disabled={phase === "send"} onClick={close} data-testid="photo-cancel" />
        <strong>{at >= 0 ? label(t.pos, at) : t.title}</strong>
      </header>
      <div className="photo-stage">{cur && <img src={cur.url} alt="" data-testid="photo-big" />}</div>
      {cur && (
        <div className="photo-tools">
          <IconButton name="arrow-left" label={t.left} disabled={busy || at <= 0} onClick={() => update(movePhoto(photos, cur.id, -1))} data-testid="photo-left" />
          <IconButton name="arrow-right" label={t.right} disabled={busy || at >= photos.length - 1} onClick={() => update(movePhoto(photos, cur.id, 1))} data-testid="photo-right" />
          <IconButton name="trash" label={t.remove} disabled={busy} onClick={() => remove(cur)} data-testid="photo-remove" />
        </div>
      )}
      {cur?.state === "failed" && cur.error && <p className="photo-err">{cur.error}</p>}
      <div className="photo-strip" role="group" aria-label={t.title}>
        {photos.map((p, i) => (
          <button key={p.id} type="button" className="photo-tile" data-state={p.state} aria-pressed={p === cur} aria-label={`${label(t.pos, i)}${p.state === "failed" ? ` · ${t.failedOne}` : ""}`} onClick={() => setSel(p.id)}>
            <img src={p.url} alt="" />
            {p.state !== "ready" && <span className="photo-state"><Icon name={p.state === "failed" ? "circle-alert" : p.state === "done" ? "check" : "clock"} size={18} /></span>}
          </button>
        ))}
        {photos.length < PHOTO_MAX && !busy && (
          <button type="button" className="photo-tile add" aria-label={t.add} title={t.add} onClick={onPick} data-testid="photo-add"><Icon name="plus" /></button>
        )}
      </div>
      <p className="photo-note" role="status">{note ?? (phase === "up" ? t.uploading.replace("{i}", String(uploaded)).replace("{n}", String(photos.length)) : phase === "send" ? t.sending : "")}</p>
      <form className="photo-send" onSubmit={(e) => (e.preventDefault(), void send())}>
        <textarea rows={1} maxLength={4000} value={caption} placeholder={t.caption} aria-label={t.caption} disabled={phase === "send"}
          onChange={(e) => {
            setCaption(e.target.value);
            nonce.current = crypto.randomUUID();
          }} />
        <button type="submit" className="btn btn-primary" disabled={busy || !photos.length} data-testid="photo-send">
          <Icon name="send" size={18} /> {failed ? t.retry.replace("{n}", String(failed)) : t.send.replace("{n}", String(photos.length))}
        </button>
      </form>
    </div>
  );
}

/** รูปหลายรูปในฟอง: ตาราง 2 คอลัมน์ ≤ 4 ช่อง + "+N" (แตะ = เห็นครบทุกรูปในฟอง แล้วแตะรูปเพื่อเปิดตัวดู) */
export function PhotoGrid({ u, keys, render }: { u: UI; keys: string[]; render: (key: string) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const { show, more } = gridOf(keys.length, open);
  if (keys.length < 2) return <>{keys.map(render)}</>;
  return (
    <div className="photo-grid" data-n={show} data-testid="photo-grid">
      {keys.slice(0, show).map((k, i) =>
        more && i === show - 1 ? (
          <div key={k} className="photo-cell more" >
            <div inert>{render(k)}</div>
            <button type="button" aria-label={u.photoSend.showAll.replace("{n}", String(keys.length))} onClick={(e) => (e.stopPropagation(), setOpen(true))} data-testid="photo-more">+{more}</button>
          </div>
        ) : (
          <div key={k} className="photo-cell">{render(k)}</div>
        ),
      )}
    </div>
  );
}
