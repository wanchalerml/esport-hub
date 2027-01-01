"use client";
import { useEffect, useRef, useState } from "react";
import { Icon, IconButton } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { cleanQuery, matchRanges, SEARCH_MAX } from "@/lib/chat-search";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";
import type { SearchHit, SearchPage } from "@/realtime/protocol";
import { useOutsideClose } from "@/lib/use-outside-close";

/** ข้อความ + ไฮไลต์คำค้น */
export function Marked({ text, q }: { text: string; q: string | null }) {
  const ranges = q ? matchRanges(text, q) : [];
  if (!ranges.length) return <>{text}</>;
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const [a, b] of ranges) {
    if (a < at) continue;
    out.push(text.slice(at, a), <mark key={a}>{text.slice(a, b)}</mark>);
    at = b;
  }
  return <>{[...out, text.slice(at)]}</>;
}

/**
 * แถบค้นหาในห้อง (#chat-search): พิมพ์ → รายการ (ใหม่ก่อน) → แตะ = ไปที่ข้อความ + ปุ่ม เก่ากว่า/ใหม่กว่า
 * ค้นเมื่อหยุดพิมพ์ 0.6 วิ หรือกด Enter (ทุกครั้งที่ค้นใช้โควตาอ่านของห้อง)
 */
export function ChatSearch({
  u,
  room,
  locale,
  who,
  guard,
  removed,
  onQuery,
  onGo,
  onClose,
}: {
  u: UI;
  room: string;
  locale: string;
  who: (id: string) => string;
  /** ผู้เยาว์ + คนแปลกหน้า = ซ่อนลิงก์ (กติกาเดียวกับฟอง) */
  guard: (author: string) => boolean;
  /** ข้อความที่เพิ่งถูกลบระหว่างเปิดผลค้างไว้ */
  removed: string | null;
  onQuery: (q: string | null) => void;
  onGo: (hit: SearchHit) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [res, setRes] = useState<{ q: string; hits: SearchHit[]; next: number | null } | null>(null);
  const [at, setAt] = useState(-1);
  const [list, setList] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = useRef(0);
  const input = useRef<HTMLInputElement | null>(null);
  const q = cleanQuery(text);
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  const box = useRef<HTMLDivElement | null>(null);
  const shown = list && !!res && (res.hits.length > 0 || !!res.next);
  useOutsideClose(shown, () => setList(false), [box], { keys: false });
  useEffect(() => {
    input.current?.focus();
    return () => onQuery(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function find(term: string, before: number | null): Promise<SearchHit[] | null> {
    const mine = ++run.current;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<SearchPage>(`/chat/api/rooms/${encodeURIComponent(room)}/search`, { method: "POST", body: JSON.stringify({ q: term, before }) });
      if (mine !== run.current) return null;
      const hits = before && res?.q === term ? [...res.hits, ...r.hits] : r.hits;
      setRes({ q: term, hits, next: r.next });
      if (!before) {
        setAt(-1);
        setList(true);
        onQuery(term);
      }
      return hits;
    } catch (e) {
      if (mine === run.current) setErr(e instanceof Error && e.message === "search_limit" ? u.roomSearch.limit : ((e instanceof Error && u.safetyErrors[e.message]) || u.roomSearch.failed));
      return null;
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!q) {
      run.current++;
      setBusy(false);
      setErr(null);
      setRes(null);
      onQuery(null);
      return;
    }
    if (res?.q === q) return;
    const t = setTimeout(() => void find(q, null), 600);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const hits = (res?.hits ?? []).filter((h) => h.id !== removed);
  const go = (i: number, from = hits) => {
    setAt(i);
    setList(false);
    input.current?.blur();
    onGo(from[i]);
  };
  const older = async () => {
    if (at + 1 < hits.length) return go(at + 1);
    if (!res?.next) return;
    const more = await find(res.q, res.next);
    const left = more?.filter((h) => h.id !== removed);
    if (left && left.length > at + 1) go(at + 1, left);
    else setList(true);
  };
  const when = (t: number) => new Date(t).toLocaleString(locale, { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" });
  const count = res ? u.roomSearch.count.replace("{i}", String(Math.max(0, at + 1))).replace("{n}", `${hits.length}${res.next ? "+" : ""}`) : "";

  return (
    <div ref={box} className="chat-search" role="search" data-testid="chat-search">
      <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!q) return;
          if (res?.q === q) return hits.length ? go(Math.max(0, at)) : undefined;
          void find(q, null);
        }}
      >
        <input
          ref={input}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={SEARCH_MAX * 2}
          value={text}
          placeholder={u.roomSearch.label}
          aria-label={u.roomSearch.label}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setList(true)}
          onClick={() => setList(true)}
        />
        <IconButton name="x" label={u.roomSearch.close} onClick={onClose} />
      </form>
      {res && hits.length > 0 && (
        <div className="search-nav">
          <button type="button" className="search-count" aria-expanded={list} onClick={() => setList((x) => !x)} data-testid="search-count">
            {at < 0 ? u.roomSearch.found.replace("{n}", `${hits.length}${res.next ? "+" : ""}`) : count}
          </button>
          <IconButton name="chevron-up" label={u.roomSearch.older} disabled={busy || (at + 1 >= hits.length && !res.next)} onClick={() => void older()} data-testid="search-older" />
          <IconButton name="chevron-down" label={u.roomSearch.newer} disabled={at <= 0} onClick={() => go(at - 1)} data-testid="search-newer" />
        </div>
      )}
      <p className="search-note help" role="status">
        {err ?? (busy ? u.roomSearch.busy : !q ? u.roomSearch.hint : res && !hits.length && !res.next ? u.roomSearch.none : "")}
      </p>
      {list && res && (hits.length > 0 || res.next) && (
        <ul className="search-list" data-testid="search-list">
          {hits.map((h, i) => {
            const t = h.text && guard(h.author_id) ? h.text.replace(/https?:\/\/[^\s<>"']+/gi, () => u.linkHidden) : h.text;
            return (
              <li key={h.id}>
                <button type="button" aria-current={i === at} onClick={() => go(i)}>
                  <span className="search-meta">
                    <strong>{who(h.author_id)}</strong>
                    <span className="help">{when(h.created_at)}</span>
                  </span>
                  {t && <span className="search-text"><Marked text={t} q={res.q} /></span>}
                  {h.file && (
                    <span className="search-text">
                      <Icon name="file-text" size={16} /> <Marked text={h.file} q={res.q} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {res.next && (
            <li>
              <button type="button" className="search-more" disabled={busy} onClick={() => void find(res.q, res.next)} data-testid="search-more">
                {hits.length ? u.roomSearch.more : u.roomSearch.noneYet}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
