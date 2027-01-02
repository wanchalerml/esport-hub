"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, nameOf } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { L } from "@/components/L";
import { Pic3d } from "@/components/Pic3d";
import { ReportButton } from "@/components/ReportButton";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { relTime } from "@/lib/rel-time";
import type { PostItem, PostPage } from "@/server/services/posts";
import { useOutsideClose } from "@/lib/use-outside-close";

/** ข้อความสั้น = ตัวใหญ่บนพื้นสี */
const isShort = (s: string) => [...s].length <= 80 && s.split("\n").length <= 3;

export function TimelineClient({ u, locale }: { u: UI; locale: string }) {
  const t = u.timeline;
  const [mine, setMine] = useState(false);
  const [posts, setPosts] = useState<PostItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<"busy" | "idle" | "error">("busy");
  const turn = useRef(0);

  const load = useCallback(async (own: boolean, before: string | null) => {
    const my = ++turn.current;
    setState("busy");
    try {
      const q = new URLSearchParams({ ...(own ? { mine: "1" } : {}), ...(before ? { before } : {}) });
      const r = await api<PostPage>(`/chat/api/posts?${q}`);
      if (my !== turn.current) return; // สลับแท็บระหว่างโหลด
      setPosts((x) => (before ? [...(x ?? []), ...r.posts.filter((p) => !x?.some((y) => y.id === p.id))] : r.posts));
      setNext(r.next);
      setState("idle");
    } catch {
      if (my === turn.current) setState("error");
    }
  }, []);
  useEffect(() => {
    setPosts(null);
    setNext(null);
    void load(mine, null);
  }, [mine, load]);

  return (
    <div className="tl" data-testid="timeline">
      <div className="tl-top">
        <div className="tl-seg" role="group" aria-label={t.title}>
          <button type="button" aria-pressed={!mine} onClick={() => setMine(false)}>{t.tabFriends}</button>
          <button type="button" aria-pressed={mine} onClick={() => setMine(true)} data-testid="tl-mine">{t.tabMine}</button>
        </div>
        <L href="/timeline/new" className="tl-new" aria-label={t.compose} title={t.compose} data-testid="tl-new"><Icon name="plus" size={26} /></L>
      </div>
      {posts?.map((p) => <Post key={p.id} u={u} locale={locale} p={p} onGone={() => setPosts((x) => x?.filter((y) => y.id !== p.id) ?? null)} />)}
      {posts && !posts.length && !next && state === "idle" && (
        <section className="tl-card tl-empty">
          <Pic3d name="empty-timeline" width={176} />
          <p><strong>{mine ? t.emptyMine : t.empty}</strong></p>
          <p className="help">{t.emptyHint}</p>
          <L href="/timeline/new" className="btn btn-primary" data-testid="tl-first"><Icon name="square-pen" size={20} /> {t.compose}</L>
          {!mine && <L href="/friends/add" className="btn" data-testid="tl-invite"><Icon name="user-plus" size={20} /> {u.addFriend}</L>}
        </section>
      )}
      <p className="help tl-state" role="status">{state === "busy" ? t.loading : state === "error" ? t.failed : ""}</p>
      {state === "error" && <button type="button" className="btn" onClick={() => void load(mine, posts?.length ? next : null)}>{t.retry}</button>}
      {next && state === "idle" && <button type="button" className="btn" onClick={() => void load(mine, next)} data-testid="tl-more">{t.more}</button>}
    </div>
  );
}

function Post({ u, locale, p, onGone }: { u: UI; locale: string; p: PostItem; onGone: () => void }) {
  const t = u.timeline;
  const [menu, setMenu] = useState(false);
  const [ask, setAsk] = useState(false);
  const dots = useRef<HTMLButtonElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  useOutsideClose(menu, () => setMenu(false), [box, dots]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const who = nameOf(p.author);
  const seen = p.audience ? t.seen[p.audience] : t.seen.friends;
  const remove = async () => {
    setBusy(true);
    setErr(false);
    try {
      await api(`/chat/api/posts/${p.id}`, { method: "DELETE" });
      onGone();
    } catch {
      setErr(true);
      setBusy(false);
    }
  };
  return (
    <article className="tl-card" data-testid="post" data-post={p.id}>
      <header className="tl-head">
        <Avatar name={who} src={p.author.avatar_url} size={46} />
        <div className="tl-who">
          <h2><L href={`/u/${p.author.id}`}>{who}</L></h2>
          <p><time dateTime={new Date(p.created_at).toISOString()}>{relTime(p.created_at, Date.now(), locale)}</time> · {seen}</p>
        </div>
        <button ref={dots} type="button" className="tl-dots" aria-label={t.menu} title={t.menu} aria-expanded={menu} onClick={() => (setMenu(!menu), setAsk(false))} data-testid="post-menu"><Icon name="ellipsis" size={24} /></button>
      </header>
      {menu && (
        <div className="tl-menu" ref={box}>
          {!p.mine && <ReportButton u={u} targetType="post" targetId={p.id} />}
          {p.mine && !ask && <button type="button" className="btn-sm danger" onClick={() => setAsk(true)} data-testid="post-delete"><Icon name="trash" size={18} /> {u.delete}</button>}
          {p.mine && ask && (
            <>
              <p data-hold>{t.deleteAsk}</p>
              <button type="button" className="btn-sm danger" disabled={busy} onClick={() => void remove()} data-testid="post-delete-yes">{u.delete}</button>
              <button type="button" className="btn-sm" disabled={busy} onClick={() => setAsk(false)}>{u.cancel}</button>
            </>
          )}
          {err && <p className="err" role="alert">{t.failed}</p>}
        </div>
      )}
      {/* โพสต์เก่าที่ไม่มีข้อความ (#chat-simple): เจ้าของเห็นคนเดียว เพื่อให้ลบได้ */}
      {p.body ? <p className={isShort(p.body) ? "tl-body big" : "tl-body"} dir="auto">{p.body}</p> : <p className="help">{t.noText}</p>}
    </article>
  );
}
