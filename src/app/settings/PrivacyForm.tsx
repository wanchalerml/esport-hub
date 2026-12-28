"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { useWaMode } from "@/lib/use-wa-mode";

/** ความเป็นส่วนตัว (#esport-profile): ใครดูโปรไฟล์ได้ · แสดงออนไลน์ · แสดงเกมที่กำลังเล่น · ผู้เยาว์ล็อก "เฉพาะเพื่อน" */
export function PrivacyForm({ u, initial }: { u: UI; initial: { profile_visibility: string; show_online: boolean; show_playing: boolean; read_receipts: boolean; contact_share: boolean; minor: boolean } }) {
  const [s, setS] = useState(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const wa = useWaMode();
  const save = async (patch: Partial<typeof s>) => {
    try {
      const r = await api<typeof s>("/chat/api/me/privacy", { method: "PUT", body: JSON.stringify(patch) });
      setS({ ...s, ...r, minor: s.minor });
      setMsg(`${u.save} ✓`);
    } catch (x) {
      setMsg(`${u.error} (${x instanceof Error ? x.message : ""})`);
    }
  };
  return (
    <section className="card stack">
      <label>
        {u.profileVisibility}
        <select value={s.profile_visibility} disabled={s.minor} onChange={(e) => save({ profile_visibility: e.target.value })}>
          <option value="everyone">{u.visEveryone}</option>
          <option value="friends">{u.visFriends}</option>
        </select>
      </label>
      {s.minor && <p className="help" style={{ margin: 0 }}>{u.teenPrivacyNote}</p>}
      <label className="check">
        <input type="checkbox" checked={s.show_online} onChange={(e) => save({ show_online: e.target.checked })} /> {u.showOnline}
      </label>
      <label className="check">
        <input type="checkbox" checked={s.show_playing} onChange={(e) => save({ show_playing: e.target.checked })} /> {u.showPlaying}
      </label>
      {/* #contact-card: ปิดแล้วเพื่อนแชร์/ส่งต่อการ์ดของเราไม่ได้ (เพื่อนเห็นแค่ "ให้เขาส่งคอนแทคเอง") */}
      <label className="check">
        <input type="checkbox" data-testid="contact-share" checked={s.contact_share} onChange={(e) => save({ contact_share: e.target.checked })} /> {u.contact.allowShare}
      </label>
      <p className="help" style={{ margin: 0 }}>{u.contact.allowShareHelp}</p>
      {/* #arena-wa-mode ข้อ 2: สวิตช์แบบ WhatsApp แสดงในโหมด Super Apps (ผลใช้ทั้งระบบ) */}
      {wa && (
        <>
          <label className="check">
            <input type="checkbox" data-testid="read-receipts" checked={s.read_receipts} onChange={(e) => save({ read_receipts: e.target.checked })} /> {u.readReceipts}
          </label>
          <p className="help" style={{ margin: 0 }}>{u.readReceiptsHelp}</p>
        </>
      )}
      {msg && <p className="help" role="status">{msg}</p>}
    </section>
  );
}
