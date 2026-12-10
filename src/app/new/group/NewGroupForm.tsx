"use client";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { withBase } from "@/lib/base-path";

const MAX_OTHERS = 9;

export function NewGroupForm({ u, friends }: { u: UI; friends: { id: string; name: string; avatar_url: string | null }[] }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tooMany = picked.length > MAX_OTHERS;
  if (friends.length === 0)
    return (
      <section className="card stack empty">
        <p className="help" style={{ margin: 0 }}>{u.noFriends}</p>
        <L href="/friends/add" className="btn btn-primary"><Icon name="user-plus" size={20} /> {u.addFriend}</L>
      </section>
    );
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        setBusy(true);
        try {
          const r = await api<{ id: string }>("/chat/api/dms/group", { method: "POST", body: JSON.stringify({ user_ids: picked, name: name.trim() || null }) });
          window.location.href = withBase(`/c/${encodeURIComponent(`dm:${r.id}`)}`);
        } catch (x) {
          setErr(u.groupErrors[x instanceof Error ? x.message : ""] ?? u.error);
          setBusy(false);
        }
      }}
    >
      <label>
        {u.groupName}
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      </label>
      <p className="help" style={{ margin: 0 }}>
        {u.selectFriends} · {u.selectedCount} {picked.length}
      </p>
      {tooMany && (
        <p className="err" style={{ margin: 0 }}>
          {u.groupTooBig} · <L href="/servers">{u.createServerInstead}</L>
        </p>
      )}
      <section className="chatlist">
        {friends.map((f) => (
          <label key={f.id} className="chatrow" style={{ cursor: "pointer", fontWeight: 400 }}>
            <Avatar name={f.name} src={f.avatar_url} seed={f.id} />
            <span className="grow">{f.name}</span>
            <input
              type="checkbox"
              style={{ width: 22, height: 22, minHeight: 0, flex: "none" }}
              checked={picked.includes(f.id)}
              onChange={(e) => setPicked((p) => (e.target.checked ? [...p, f.id] : p.filter((x) => x !== f.id)))}
            />
          </label>
        ))}
      </section>
      {err && <p className="err">{err}</p>}
      <button className="btn btn-primary" disabled={busy || picked.length < 2 || tooMany}>
        <Icon name="users" size={20} /> {u.createGroup}
      </button>
    </form>
  );
}
