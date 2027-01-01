"use client";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { chatReload } from "@/lib/chat-go";
import { Icon } from "@/components/Icon";
import { ts } from "@/lib/text-size";

interface Props {
  u: UI;
  serverId: string;
  filterOn: boolean;
  bans: { user_id: string; name: string | null; reason: string | null; created_at: number }[];
  log: { id: string; action: string; actor: string | null; target: string | null; target_ref: string | null; reason: string | null; created_at: number }[];
  channels: { id: string; name: string; nsfw: boolean; allowFiles: boolean }[];
}

/** การดูแลเซิร์ฟเวอร์ (owner/admin): ตัวกรองคำหยาบ · ห้อง 18+ · ผู้ถูกแบน · log การกระทำ */
export function ModerationPanel({ u, serverId, filterOn, bans, log, channels }: Props) {
  const reload = () => chatReload();
  return (
    <details className="card" style={{ marginTop: 12 }}>
      <summary><strong className="ilabel"><Icon name="shield" size={18} /> {u.moderation}</strong></summary>
      <div className="stack">
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
          <input
            type="checkbox"
            defaultChecked={filterOn}
            style={{ width: "auto", minHeight: 0, margin: 0 }}
            onChange={async (e) => {
              await api(`/chat/api/servers/${serverId}/filter`, { method: "PUT", body: JSON.stringify({ on: e.target.checked }) });
            }}
          />
          {u.profanityFilter}
        </label>
        <div>
          <strong style={{ fontSize: ts(14) }}>{u.nsfwToggle}</strong>
          <div className="inline" style={{ marginTop: 6 }}>
            {channels.map((c) => (
              <button
                key={c.id}
                className={c.nsfw ? "btn-sm danger" : "btn-sm"}
                aria-pressed={c.nsfw}
                onClick={async () => {
                  await api(`/chat/api/channels/${c.id}`, { method: "PATCH", body: JSON.stringify({ nsfw: !c.nsfw }) });
                  reload();
                }}
              >
                #{c.name} {c.nsfw ? "18+" : ""}
              </button>
            ))}
          </div>
        </div>
        <div>
          {/* #esport-files: เจ้าของ/แอดมินปิดแนบไฟล์รายห้อง */}
          <strong style={{ fontSize: ts(14) }}>{u.allowFilesToggle}</strong>
          <div className="inline" style={{ marginTop: 6 }}>
            {channels.map((c) => (
              <button
                key={c.id}
                className={c.allowFiles ? "btn-sm" : "btn-sm danger"}
                aria-pressed={c.allowFiles}
                onClick={async () => {
                  await api(`/chat/api/channels/${c.id}`, { method: "PATCH", body: JSON.stringify({ allow_files: !c.allowFiles }) });
                  reload();
                }}
              >
                <Icon name={c.allowFiles ? "paperclip" : "file-x"} size={16} /> #{c.name} {c.allowFiles ? u.filesOn : u.filesOff}
              </button>
            ))}
          </div>
        </div>
        <div>
          <strong style={{ fontSize: ts(14) }}>{u.bans} ({bans.length})</strong>
          {bans.map((b) => (
            <div key={b.user_id} className="row">
              <span className="grow">
                {b.name ?? b.user_id.slice(0, 8)}
                {b.reason && <span className="help"> · {b.reason}</span>}
              </span>
              <button
                className="btn-sm"
                onClick={async () => {
                  await api(`/chat/api/servers/${serverId}/bans/${b.user_id}`, { method: "DELETE" });
                  reload();
                }}
              >
                {u.unban}
              </button>
            </div>
          ))}
        </div>
        <div>
          <strong style={{ fontSize: ts(14) }}>{u.modLog}</strong>
          {log.length === 0 && <p className="help">—</p>}
          {log.map((l) => (
            <p key={l.id} className="help" style={{ margin: "4px 0" }}>
              {new Date(l.created_at).toLocaleString()} · <strong>{l.actor}</strong> {l.action} {l.target ?? ""} {l.reason ? `(${l.reason})` : ""}
            </p>
          ))}
        </div>
      </div>
    </details>
  );
}
