"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { askAge } from "@/components/AgeGate";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

const DAY = 24 * 3600_000;
export type PartyDraft = { kind: "game" | "meet"; topic: string; later: boolean; at: string; slots: number };

/** ค่าในฟอร์ม → คำขอ · เวลาเป็นเวลาเครื่องผู้ใช้ */
export function toParty(d: PartyDraft) {
  const at = d.later ? new Date(d.at).getTime() : null;
  if (at !== null && !(at > Date.now() - 600_000 && at <= Date.now() + 7 * DAY)) return "bad_time" as const;
  return { kind: d.kind, topic: d.topic.trim(), starts_at: at, slots: d.slots };
}
const local = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** #party-post: ชวนเข้าตี้ในหน้าเขียนโพสต์ · ไปด้วยกัน (meet): ผู้เยาว์ไม่เห็น · ยังไม่มีวันเกิด = ถามก่อน */
export function PartyFields({ u, v, meet, busy, onChange, onRemove }: { u: UI; v: PartyDraft; meet: "yes" | "ask" | "no"; busy: boolean; onChange: (v: PartyDraft) => void; onRemove: () => void }) {
  const t = u.timeline.party;
  const router = useRouter();
  const [games, setGames] = useState<string[]>([]);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    // แค่ตัวช่วยเติมคำ — โหลดไม่ได้ก็พิมพ์เองได้
    void api<{ name: string }[]>("/chat/api/games").then((g) => setGames(g.map((x) => x.name)), () => {});
  }, []);
  // กรอกวันเกิดแล้วเป็นผู้เยาว์ = ตัวเลือกหายไป
  useEffect(() => {
    if (asked && meet === "yes") {
      setAsked(false);
      onChange({ ...v, kind: "meet", topic: "" });
    }
  }, [asked, meet, v, onChange]);
  const pick = async (kind: PartyDraft["kind"]) => {
    if (kind === v.kind) return;
    if (kind === "meet" && meet === "ask") {
      if (await askAge()) {
        setAsked(true);
        router.refresh();
      }
      return;
    }
    onChange({ ...v, kind, topic: "" });
  };
  return (
    <fieldset className="tl-card tl-party-form" disabled={busy} data-testid="party-form">
      <legend>{t.add}</legend>
      {meet !== "no" && (
        <div className="tl-seg" role="group" aria-label={t.kind}>
          <button type="button" aria-pressed={v.kind === "game"} onClick={() => void pick("game")}>{t.game}</button>
          <button type="button" aria-pressed={v.kind === "meet"} onClick={() => void pick("meet")} data-testid="party-meet">{t.meet}</button>
        </div>
      )}
      {v.kind === "meet" && <p className="help">{t.meetNote}</p>}
      <label>
        {v.kind === "game" ? t.topicGame : t.topicMeet}
        <input value={v.topic} maxLength={60} required autoComplete="off" list={v.kind === "game" ? "party-games" : undefined} onChange={(e) => onChange({ ...v, topic: e.target.value })} data-testid="party-topic" />
      </label>
      <datalist id="party-games">{games.map((g) => <option key={g} value={g} />)}</datalist>
      <div className="tl-seg" role="group" aria-label={t.when}>
        <button type="button" aria-pressed={!v.later} onClick={() => onChange({ ...v, later: false })}>{t.now}</button>
        <button type="button" aria-pressed={v.later} onClick={() => onChange({ ...v, later: true, at: v.at || local(Date.now() + 3600_000) })} data-testid="party-later">{t.pick}</button>
      </div>
      {v.later && (
        <label>
          {t.time}
          <input type="datetime-local" value={v.at} min={local(Date.now())} max={local(Date.now() + 7 * DAY)} onChange={(e) => onChange({ ...v, at: e.target.value })} data-testid="party-at" />
        </label>
      )}
      <label>
        {t.slots}
        <select value={v.slots} onChange={(e) => onChange({ ...v, slots: Number(e.target.value) })} data-testid="party-slots">
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{t.count.replace("{n}", String(n))}</option>)}
        </select>
      </label>
      <button type="button" className="btn" onClick={onRemove} data-testid="party-remove">{t.remove}</button>
    </fieldset>
  );
}
