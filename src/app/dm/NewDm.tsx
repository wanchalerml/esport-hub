"use client";
import { useState } from "react";
import { nameOf } from "@/components/Avatar";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

type Person = { id: string; username: string | null; display_name: string | null };

/** แชทใหม่ 1:1 หรือกลุ่ม (เลือกจากคนที่อยู่เซิร์ฟเวอร์เดียวกัน) */
export function NewDm({ u, contacts }: { u: UI; contacts: Person[] }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const go = (id: string) => (window.location.href = `/c/${encodeURIComponent(`dm:${id}`)}`);
  if (contacts.length === 0) return <p className="help">{u.noContacts}</p>;
  return (
    <details className="card">
      <summary><strong>+ {u.newDm} / {u.newGroup}</strong></summary>
      <p className="help">{u.pickPeople}</p>
      <div className="list" style={{ maxHeight: 260, overflowY: "auto" }}>
        {contacts.map((c) => (
          <label key={c.id} className="row" style={{ fontWeight: 400 }}>
            <input
              type="checkbox"
              style={{ width: "auto", minHeight: 0, margin: 0 }}
              checked={picked.includes(c.id)}
              disabled={!picked.includes(c.id) && picked.length >= 9}
              onChange={(e) => setPicked((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))}
            />
            <span className="grow">{nameOf(c)}</span>
          </label>
        ))}
      </div>
      {picked.length >= 2 && (
        <label>
          {u.groupName}
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <button
        className="btn btn-primary"
        style={{ marginTop: 8 }}
        disabled={picked.length === 0}
        onClick={async () => {
          setErr(null);
          try {
            if (picked.length === 1) {
              go((await api<{ id: string }>("/api/dms", { method: "POST", body: JSON.stringify({ user_id: picked[0] }) })).id);
            } else {
              go((await api<{ id: string }>("/api/dms/group", { method: "POST", body: JSON.stringify({ user_ids: picked, name: name || undefined }) })).id);
            }
          } catch (e) {
            setErr(e instanceof Error && e.message === "dm_not_allowed" ? u.dmNotAllowed : u.error);
          }
        }}
      >
        {picked.length > 1 ? u.newGroup : u.newDm}
      </button>
      {err && <p className="err">{err}</p>}
    </details>
  );
}
