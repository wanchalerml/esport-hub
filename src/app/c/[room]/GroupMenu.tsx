"use client";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { ReportButton } from "@/components/ReportButton";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { IconButton } from "@/components/Icon";
import { useEscape } from "@/lib/use-escape";
import { withBase } from "@/lib/base-path";

type Member = { id: string; username: string | null; display_name: string | null; avatar_url?: string | null; is_creator: boolean };
type Friend = { id: string; username: string | null; display_name: string | null; avatar_url?: string | null };
/** แตะชื่อ/รูปกลุ่มที่หัวห้อง = เปิดรายชื่อสมาชิก (ข้อมูลกลุ่ม · #room-header-fit) */
export const GROUP_INFO_EVENT = "arena:group-info";
const nm = (p: { display_name: string | null; username: string | null }) => p.display_name ?? p.username ?? "?";

/** เมนู ⋯ ของกลุ่มสนทนา (#esport-group-chat): สมาชิก · เพิ่มเพื่อน · เปลี่ยนชื่อ · ออก · รายงาน · คนสร้างเอาคนออกได้ */
export function GroupMenu({ u, threadId, me, pinned, onTogglePin, muted, onToggleMute }: { u: UI; threadId: string; me: string; pinned: boolean; onTogglePin: () => Promise<void>; muted?: boolean; onToggleMute?: () => Promise<void> }) {
  const [open, setOpen] = useState<null | "menu" | "members" | "add">(null);
  const [members, setMembers] = useState<{ creator: string; members: Member[] } | null>(null);
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const errText = (x: unknown) => u.groupErrors[x instanceof Error ? x.message : ""] ?? u.error;
  useEscape(open !== null, () => setOpen(null));
  const loadMembers = async () => setMembers(await api(`/chat/api/dms/${threadId}/members`));
  useEffect(() => {
    const show = () => void loadMembers().then(() => setOpen("members"), () => {});
    window.addEventListener(GROUP_INFO_EVENT, show);
    return () => window.removeEventListener(GROUP_INFO_EVENT, show);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  return (
    <span className="menu">
      <IconButton name="ellipsis" label={u.moreActions} aria-expanded={open === "menu"} onClick={() => setOpen((x) => (x ? null : "menu"))} />
      {open === "menu" && (
        <span className="menu-pop" role="menu">
          <button role="menuitem" onClick={async () => (await loadMembers(), setOpen("members"))}>{u.groupMembers}</button>
          {/* #chat-pin: ปักหมุดกลุ่มอยู่ในเมนู ⋯ (หัวห้องจอ 360 ไม่มีที่พอสำหรับปุ่มเพิ่ม) */}
          <button role="menuitemcheckbox" aria-checked={pinned} data-testid="room-pin" onClick={async () => (setOpen(null), await onTogglePin())}>
            {pinned ? u.unpinChat : u.pinChat}
          </button>
          {/* จอแคบ: ปุ่มกระดิ่งหัวห้องซ่อน → ปิดแจ้งเตือนจากเมนูนี้ (.menu-mute · #room-header-fit) */}
          {onToggleMute && (
            <button role="menuitemcheckbox" aria-checked={!!muted} className="menu-mute" onClick={async () => (setOpen(null), await onToggleMute())}>
              {muted ? u.unmuteChat : u.muteChat}
            </button>
          )}
          <button
            role="menuitem"
            onClick={async () => {
              await loadMembers();
              const f = await api<{ friends: Friend[] }>("/chat/api/friends");
              setFriends(f.friends);
              setPicked([]);
              setErr(null);
              setOpen("add");
            }}
          >
            {u.addToGroup}
          </button>
          <button
            role="menuitem"
            onClick={async () => {
              const n = prompt(u.renameGroup);
              if (n === null) return;
              await api(`/chat/api/dms/${threadId}`, { method: "PATCH", body: JSON.stringify({ name: n.trim() || null }) });
              window.location.reload();
            }}
          >
            {u.renameGroup}
          </button>
          <button
            role="menuitem"
            onClick={async () => {
              if (!confirm(`${u.leaveGroup}?`)) return;
              await api(`/chat/api/dms/${threadId}/leave`, { method: "POST" });
              window.location.href = withBase("/home");
            }}
          >
            {u.leaveGroup}
          </button>
        </span>
      )}
      {(open === "members" || open === "add") && (
        <div className="install-sheet" role="dialog" aria-modal="true" onClick={() => setOpen(null)}>
          <div className="card stack sheet-panel" data-testid="group-sheet" onClick={(e) => e.stopPropagation()}>
            {open === "members" && members && (
              <>
                <strong>{u.groupMembers} ({members.members.length}/10)</strong>
                {members.members.map((m) => (
                  <div key={m.id} className="person">
                    <Avatar name={nm(m)} src={m.avatar_url} seed={m.id} />
                    <L href={`/u/${m.id}`} className="grow" style={{ color: "inherit" }}>
                      {nm(m)} {m.id === me && `(${u.you})`} {m.is_creator && <span className="help">· {u.groupCreator}</span>}
                    </L>
                    {members.creator === me && m.id !== me && (
                      <button
                        className="btn-sm"
                        onClick={async () => {
                          try {
                            await api(`/chat/api/dms/${threadId}/members/${m.id}`, { method: "DELETE" });
                            await loadMembers();
                          } catch (x) {
                            setErr(errText(x));
                          }
                        }}
                      >
                        {u.removeFromGroup}
                      </button>
                    )}
                    {m.id !== me && <ReportButton u={u} small targetType="user" targetId={m.id} />}
                  </div>
                ))}
              </>
            )}
            {open === "add" && friends && members && (
              <>
                <strong>{u.addToGroup}</strong>
                <p className="help" style={{ margin: 0 }}>{members.members.length + picked.length}/10</p>
                {friends.filter((f) => !members.members.some((m) => m.id === f.id)).length === 0 && <p className="help">{u.noFriendsToAdd}</p>}
                {friends
                  .filter((f) => !members.members.some((m) => m.id === f.id))
                  .map((f) => (
                    <label key={f.id} className="person" style={{ fontWeight: 400 }}>
                      <Avatar name={nm(f)} src={f.avatar_url} seed={f.id} />
                      <span className="grow">{nm(f)}</span>
                      <input
                        type="checkbox"
                        style={{ width: 22, height: 22, minHeight: 0, flex: "none" }}
                        checked={picked.includes(f.id)}
                        onChange={(e) => setPicked((p) => (e.target.checked ? [...p, f.id] : p.filter((x) => x !== f.id)))}
                      />
                    </label>
                  ))}
                {members.members.length + picked.length > 10 && (
                  <p className="err" style={{ margin: 0 }}>
                    {u.groupTooBig} · <L href="/servers">{u.createServerInstead}</L>
                  </p>
                )}
              </>
            )}
            {err && <p className="err">{err}</p>}
            <div className="sheet-actions">
              <button className="btn" onClick={() => setOpen(null)}>{u.close}</button>
              {open === "add" && friends && members && (
                    <button
                      className="btn btn-primary"
                      data-testid="group-add-confirm"
                      disabled={picked.length === 0 || members.members.length + picked.length > 10}
                      onClick={async () => {
                        setErr(null);
                        try {
                          await api(`/chat/api/dms/${threadId}/members`, { method: "POST", body: JSON.stringify({ user_ids: picked }) });
                          window.location.reload();
                        } catch (x) {
                          setErr(errText(x));
                        }
                      }}
                    >
                      {u.addToGroup}
                    </button>
              )}
            </div>
          </div>
        </div>
      )}
    </span>
  );
}
