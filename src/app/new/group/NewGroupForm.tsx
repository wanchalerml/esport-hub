"use client";
import { chatGo } from "@/lib/chat-go";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { IconTile } from "@/components/IconTile";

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
        <IconTile name="users" tone="violet" size={64} />
        <p className="help" style={{ margin: 0 }}>{u.noFriends}</p>
        <L href="/friends/add" className="btn btn-primary btn-hero"><Icon name="user-plus" size={20} /> {u.addFriend}</L>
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
          chatGo(`/c/${encodeURIComponent(`dm:${r.id}`)}`);
        } catch (x) {
          setErr(u.groupErrors[x instanceof Error ? x.message : ""] ?? u.error);
          setBusy(false);
        }
      }}
    >
      <section className="card group-name">
        <IconTile name="users" tone="violet" size={48} />
        <label className="grow">
          {u.groupName}
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
      </section>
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
          <label key={f.id} className="chatrow pick-row">
            <Avatar name={f.name} src={f.avatar_url} />
            <span className="grow">{f.name}</span>
            <input
              type="checkbox"
              checked={picked.includes(f.id)}
              onChange={(e) => setPicked((p) => (e.target.checked ? [...p, f.id] : p.filter((x) => x !== f.id)))}
            />
          </label>
        ))}
      </section>
      {err && <p className="err">{err}</p>}
      <button className="btn btn-primary btn-hero" disabled={busy || picked.length < 2 || tooMany}>
        <Icon name="users" size={20} /> {u.createGroup}
      </button>
    </form>
  );
}
