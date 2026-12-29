"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Avatar, nameOf } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { PartyFields, toParty, type PartyDraft } from "./PartyFields";
import type { Audience } from "@/server/services/posts";

const MAX = 2000;
type Person = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };

export function ComposeClient({ u, friends, meet }: { u: UI; friends: Person[]; meet: "yes" | "ask" | "no" }) {
  const t = u.timeline;
  const router = useRouter();
  const [body, setBody] = useState("");
  const [who, setWho] = useState<"friends" | "some" | "me">("friends");
  const [mode, setMode] = useState<"only" | "except">("only");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [party, setParty] = useState<PartyDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useRef<string | null>(null); // กดซ้ำ/ส่งใหม่หลังเน็ตหลุด = โพสต์เดิม
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    id.current = null; // แก้แล้ว = โพสต์ใหม่
    setErr(null);
    set(v);
  };
  const audience: Audience = who === "some" ? mode : who;
  const ready = (party ? !!party.topic.trim() && (!party.later || !!party.at) : !!body.trim()) && (who !== "some" || picked.size > 0);
  const send = async () => {
    if (busy || !ready) return;
    const p = party && toParty(party);
    if (p === "bad_time") return setErr(t.party.badTime);
    setBusy(true);
    setErr(null);
    id.current ??= crypto.randomUUID();
    try {
      await api("/chat/api/posts", { method: "POST", body: JSON.stringify({ id: id.current, body, audience, people: who === "some" ? [...picked] : [], ...(p ? { party: p } : {}) }) });
      router.replace("/timeline");
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setErr(code === "invalid_people" ? t.peopleChanged : code === "invalid_party_time" ? t.party.badTime : code === "party_adults_only" ? t.party.adults : (u.safetyErrors[code] ?? t.failed));
      setBusy(false);
    }
  };
  const toggle = (x: string) => {
    const n = new Set(picked);
    if (!n.delete(x)) n.add(x);
    change(setPicked)(n);
  };
  const choices = [
    ["friends", t.friends, t.friendsNote],
    ["some", t.some, t.someNote],
    ["me", t.me, t.meNote],
  ] as const;
  return (
    <form className="tl" onSubmit={(e) => (e.preventDefault(), void send())}>
      <section className="tl-card">
        <label htmlFor="tl-words">{party ? t.party.note : t.prompt}</label>
        <textarea id="tl-words" rows={4} maxLength={MAX} value={body} disabled={busy} onChange={(e) => change(setBody)(e.target.value)} data-testid="post-body" />
        {body.length > MAX - 200 && <p className="help" role="status">{body.length}/{MAX}</p>}
      </section>
      {party ? (
        <PartyFields u={u} v={party} meet={meet} busy={busy} onChange={change(setParty)} onRemove={() => change(setParty)(null)} />
      ) : (
        <button
          type="button"
          className="btn tl-party-add"
          disabled={busy}
          onClick={() => {
            change(setParty)({ kind: "game", topic: "", later: false, at: "", slots: 5 });
            if (who === "me") setWho("friends");
          }}
          data-testid="party-add"
        >
          <Icon name="users" size={20} /> {t.party.add}
        </button>
      )}
      <fieldset className="tl-card" disabled={busy}>
        <legend>{t.who}</legend>
        {choices.filter(([k]) => !party || k !== "me").map(([k, name, note]) => (
          <label key={k} className="tl-choice" data-on={who === k || undefined}>
            <span><strong>{name}</strong><small>{note}</small></span>
            <input type="radio" name="who" checked={who === k} onChange={() => change(setWho)(k)} data-testid={`who-${k}`} />
          </label>
        ))}
        {who === "some" && (
          <div className="tl-some">
            <div className="tl-seg" role="group" aria-label={t.some}>
              <button type="button" aria-pressed={mode === "only"} onClick={() => change(setMode)("only")}>{t.only}</button>
              <button type="button" aria-pressed={mode === "except"} onClick={() => change(setMode)("except")} data-testid="who-except">{t.except}</button>
            </div>
            <p className="help">{friends.length ? t.picked.replace("{n}", String(picked.size)) : u.noFriends}</p>
            {friends.map((p) => (
              <label key={p.id} className="person tl-person">
                <Avatar name={nameOf(p)} src={p.avatar_url} />
                <span className="grow">{nameOf(p)}</span>
                <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} data-testid={`pick-${p.id}`} />
              </label>
            ))}
          </div>
        )}
      </fieldset>
      {err && <p className="err" role="alert">{err}</p>}
      <button type="submit" className="btn btn-primary tl-send" disabled={!ready || busy} data-testid="post-send">{busy ? t.posting : t.post}</button>
    </form>
  );
}
