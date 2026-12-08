"use client";
import type { UI } from "@/i18n/ui";
import type { IconName } from "@/lib/icon-data";
import { csrfToken } from "@/lib/api";
import type { FileMeta } from "@/realtime/protocol";
import { Icon, IconButton } from "@/components/Icon";

/**
 * แนบไฟล์ทั่วไป (#esport-files): การ์ดไฟล์ + อัปโหลดพร้อมแถบความคืบหน้า/ยกเลิก
 * รูปยังใช้ทางรูปเดิม (ย่อฝั่ง client) · ไฟล์อื่นตรวจชนิดจริงที่ server
 */
export const FILE_ACCEPT = ".pdf,.txt,.csv,.docx,.xlsx,.pptx,.mp3,.m4a";

const ICON_BY_EXT: Record<string, IconName> = {
  pdf: "file-text",
  txt: "file-text",
  docx: "file-text",
  csv: "file-spreadsheet",
  xlsx: "file-spreadsheet",
  pptx: "presentation",
  mp3: "file-audio",
  m4a: "file-audio",
};

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function FileCard({ u, f, mine, hidden, authorName }: { u: UI; f: FileMeta; mine: boolean; hidden: boolean; authorName: string }) {
  if (hidden) {
    return (
      <div className="file-card off">
        <Icon name="file-x" size={28} />
        <span className="help">{u.fileHiddenStranger}</span>
      </div>
    );
  }
  const gone = f.gone || f.expires_at <= Date.now();
  return (
    <div className={gone ? "file-card off" : "file-card"} onClick={(e) => e.stopPropagation()}>
      <Icon name={gone ? "file-x" : (ICON_BY_EXT[f.ext] ?? "file")} size={28} />
      <div className="file-meta">
        <strong className="file-name" title={f.name}>{f.name}</strong>
        <span className="help">
          {gone ? u.fileGone : `${f.ext.toUpperCase()} · ${fmtSize(f.size)} · ${u.fileExpiresOn.replace("{date}", new Date(f.expires_at).toLocaleDateString())}`}
        </span>
      </div>
      {!gone && (
        <a
          className="ibtn ibtn-glass"
          href={`/chat/api/files/${f.key}`}
          download={f.name}
          aria-label={`${u.fileDownload} ${f.name}`}
          title={u.fileDownload}
          onClick={(e) => {
            // เตือนก่อนเปิดไฟล์ของคนอื่น (ไม่มีสแกนไวรัสฟรีบน Workers)
            if (!mine && !confirm(u.fileOpenWarn.replace("{name}", authorName))) e.preventDefault();
          }}
        >
          <Icon name="download" />
        </a>
      )}
    </div>
  );
}

export interface Upload {
  name: string;
  loaded: number;
  total: number;
  xhr: XMLHttpRequest;
}

/** อัปโหลดด้วย XHR (มี progress) · คืน key ของไฟล์ */
export function uploadFile(room: string, file: File, onProgress: (loaded: number, total: number) => void, onStart: (xhr: XMLHttpRequest) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/chat/api/files?room=${encodeURIComponent(room)}&name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("x-csrf-token", csrfToken());
    xhr.upload.onprogress = (e) => onProgress(e.loaded, e.total || file.size);
    xhr.onload = () => {
      let r: { key?: string; error?: string } = {};
      try {
        r = JSON.parse(xhr.responseText) as typeof r;
      } catch {
        // ไม่ใช่ JSON
      }
      if (xhr.status >= 200 && xhr.status < 300 && r.key) resolve(r.key);
      else reject(new Error(r.error ?? (xhr.status === 413 ? "file_too_large" : "upload_failed")));
    };
    xhr.onerror = () => reject(new Error("upload_failed"));
    xhr.onabort = () => reject(new Error("aborted"));
    onStart(xhr);
    xhr.send(file);
  });
}

export function UploadBar({ u, up }: { u: UI; up: Upload }) {
  const pct = up.total ? Math.round((up.loaded / up.total) * 100) : 0;
  return (
    <div className="upbar" role="status">
      <Icon name="paperclip" size={18} />
      <span className="grow file-name">{u.fileUploadingName.replace("{name}", up.name)}</span>
      <progress max={100} value={pct} aria-label={`${pct}%`} />
      <span className="help">{pct}%</span>
      <IconButton name="x" label={u.cancel} onClick={() => up.xhr.abort()} />
    </div>
  );
}
