"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";

export function GuildActions({ u, params, serverId, isMember, canCreate }: { u: UI; params: Record<string, string | undefined>; serverId: string | null; isMember: boolean; canCreate: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  const go = (id: string) => (window.location.href = withBase(`/s/${id}`));
  const act = async (action: "join" | "create") => {
    setErr(null);
    try {
      const r = await api<{ serverId: string }>("/chat/api/lumivara/link", { method: "POST", body: JSON.stringify({ ...params, action }) });
      go(r.serverId);
    } catch (e) {
      setErr(`${u.error} (${e instanceof Error ? e.message : ""})`);
    }
  };
  if (serverId && isMember) return <button className="btn btn-primary" onClick={() => go(serverId)}>{u.open}</button>;
  if (serverId) return <button className="btn btn-primary" onClick={() => act("join")}>{u.guildJoin}</button>;
  return (
    <>
      {canCreate ? <button className="btn btn-primary" onClick={() => act("create")}>{u.guildCreate}</button> : <p>{u.guildWaitLeader}</p>}
      {err && <p className="err">{err}</p>}
    </>
  );
}
