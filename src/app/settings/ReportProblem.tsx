"use client";
import { useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";

const MAX = 3;
const MAX_BYTES = 400_000;

/** ย่อรูปในเครื่องก่อนส่ง (ด้านยาว ≤ 1600 px · WebP/JPEG ≤ 400 KB) — ไม่ได้ = คืน null */
export async function shrink(file: File): Promise<Blob | null> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return null;
  if (file.size <= MAX_BYTES && file.size > 0) return file;
  try {
    const bmp = await createImageBitmap(file);
    for (const [side, q] of [[1600, 0.82], [1280, 0.72], [960, 0.6]] as const) {
      const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/webp", q));
      const out = b && b.type === "image/webp" ? b : await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", q));
      if (out && out.size <= MAX_BYTES) return out;
    }
  } catch {
    /* ถอดรูปไม่ได้ */
  }
  return null;
}

/** #report-problem: แจ้งปัญหา + รูปหน้าจอ ≤ 3 (ผู้ใช้เลือกเอง) + ข้อมูลเครื่อง/error ล่าสุดแนบอัตโนมัติ */
export function ReportProblem({ u }: { u: UI }) {
  const t = u.reportProblem;
  const [imgs, setImgs] = useState<{ blob: Blob; url: string }[]>([]);
  const [recent, setRecent] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const version = process.env.NEXT_PUBLIC_BUILD_ID || "dev";

  useEffect(() => {
    api<unknown[]>("/chat/api/report-problem/recent-errors").then((r) => setRecent(r.length)).catch(() => setRecent(0));
  }, []);
  useEffect(() => () => imgs.forEach((i) => URL.revokeObjectURL(i.url)), [imgs]);

  async function pick(files: FileList | null) {
    setErr(null);
    const list = Array.from(files ?? []);
    if (imgs.length + list.length > MAX) setErr(t.maxImages);
    const next = [...imgs];
    for (const f of list.slice(0, MAX - imgs.length)) {
      const b = await shrink(f);
      if (!b) {
        setErr(t.imageFailed);
        continue;
      }
      next.push({ blob: b, url: URL.createObjectURL(b) });
    }
    setImgs(next);
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <>
      <h2 className="section-title">{t.title}</h2>
      <form
        className="card stack report-problem"
        data-testid="report-problem"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const fd = new FormData();
          fd.set("message", String(new FormData(form).get("message") ?? ""));
          fd.set("page", document.referrer ? new URL(document.referrer).pathname : location.pathname);
          fd.set("app_version", version);
          imgs.forEach((i, n) => fd.append("images", i.blob, `screen-${n + 1}`));
          setBusy(true);
          setErr(null);
          try {
            await api("/chat/api/report-problem", { method: "POST", body: fd });
            setSent(true);
            setImgs([]);
            form.reset();
          } catch (x) {
            const code = x instanceof Error ? x.message : "";
            setErr((t.errors as Record<string, string>)[code] ?? u.error);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="help" style={{ margin: 0 }}>{t.help}</p>
        <textarea name="message" required minLength={3} maxLength={2000} rows={4} placeholder={t.placeholder} aria-label={t.title} />
        <div className="report-thumbs">
          {imgs.map((i, n) => (
            <figure key={i.url} className="report-thumb">
              <img src={i.url} alt={`${t.adminImages} ${n + 1}`} />
              <button type="button" className="btn-sm" aria-label={t.remove} onClick={() => setImgs(imgs.filter((x) => x !== i))}>
                <Icon name="x" size={14} />
              </button>
            </figure>
          ))}
          {imgs.length < MAX && (
            <label className="btn-sm report-add">
              <Icon name="image-plus" size={16} /> {t.addImages} ({imgs.length}/{MAX})
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => pick(e.target.files)} data-testid="report-images" />
            </label>
          )}
        </div>
        <div className="help report-auto">
          <strong>{t.autoTitle}</strong>
          <span>{t.autoVersion}: <code>{version}</code></span>
          <span>{t.autoDevice} ✓</span>
          <span>{t.autoErrors.replace("{n}", String(recent ?? "…"))}</span>
          <span>{t.privacy}</span>
        </div>
        <button className="btn btn-primary btn-hero" disabled={busy}>{busy ? t.sending : t.send}</button>
        {sent && <p className="help" role="status">{t.sent}</p>}
        {err && <p className="err">{err}</p>}
      </form>
    </>
  );
}
