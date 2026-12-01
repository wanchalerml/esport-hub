"use client";
import { useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { GamePicker } from "@/components/GamePicker";
import { Icon } from "@/components/Icon";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import type { myProfileSettings } from "@/server/services/profile-settings";

type Settings = Awaited<ReturnType<typeof myProfileSettings>>;
const BANNERS = ["violet", "sunset", "ocean", "forest", "gold", "night"] as const;
const EXPIRY: [keyof UI & `expiry${string}`, number | null][] = [["expiryNever", null], ["expiry1h", 60], ["expiry4h", 240], ["expiry24h", 1440], ["expiry7d", 10080]];
const AVATAR_PX = 256;

/** ครอปสี่เหลี่ยมจัตุรัสกลางภาพ + ย่อ 256px เป็น WebP ในเครื่อง (≤ 200 KB) ก่อนส่ง */
async function squareWebp(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = c.height = AVATAR_PX;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  for (const q of [0.85, 0.7, 0.5]) {
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/webp", q));
    if (b && b.size <= 200 * 1024) return b;
  }
  throw new Error("avatar_too_large");
}

/** ตั้งค่าโปรไฟล์ (#esport-profile) */
export function ProfileForm({ u, initial, names, displayNameLabel }: { u: UI; initial: Settings; names: Record<string, string>; displayNameLabel: string }) {
  const [s, setS] = useState(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement | null>(null);
  const [expiry, setExpiry] = useState<number | null>(null);
  const err = (x: unknown) => setMsg(`${u.error}: ${(u.safetyErrors as Record<string, string>)[x instanceof Error ? x.message : ""] ?? (x instanceof Error ? x.message : "")}`);
  const call = async (path: string, init: RequestInit) => {
    setBusy(true);
    try {
      setS(await api<Settings>(path, init));
      setMsg(`${u.save} ✓`);
    } catch (x) {
      err(x);
    }
    setBusy(false);
  };

  return (
    <div className="stack">
      <section className="card stack">
        <div className={`banner-preview banner-${s.banner}`} aria-hidden />
        <div className="profile-head">
          {s.avatar ? <img className="avatar-img" src={s.avatar} alt="" width={72} height={72} /> : <Avatar name={s.display_name ?? s.username} size={72} />}
          <div className="grow">
            <strong>{s.display_name}</strong>
            <div className="help">@{s.username}</div>
          </div>
        </div>
        <fieldset className="stack plain">
          <legend>{u.avatarLabel}</legend>
          <div className="inline">
            {(["letter", "google", "upload"] as const).map((m) => (
              <label key={m} className="radio">
                <input
                  type="radio"
                  name="avatar_mode"
                  checked={s.avatar_mode === m}
                  disabled={(m === "google" && !s.google_avatar) || (m === "upload" && !s.upload_avatar) || busy}
                  onChange={() => call("/api/me/avatar-mode", { method: "PUT", body: JSON.stringify({ mode: m }) })}
                />
                {m === "letter" ? u.avatarLetter : m === "google" ? u.avatarGoogle : u.avatarUpload}
              </label>
            ))}
          </div>
          <div className="inline">
            <button type="button" className="btn-sm" disabled={busy} onClick={() => file.current?.click()}>
              <Icon name="camera-phone" size={18} /> {u.uploadPhoto}
            </button>
            {s.upload_avatar && (
              <button type="button" className="btn-sm danger" disabled={busy} onClick={() => call("/api/me/avatar", { method: "DELETE" })}>
                {u.removePhoto}
              </button>
            )}
            <input
              ref={file}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setBusy(true);
                try {
                  const blob = await squareWebp(f);
                  const res = await fetch("/api/me/avatar", { method: "POST", headers: { "Content-Type": blob.type, "x-csrf-token": csrfToken() }, body: blob });
                  const r = (await res.json()) as Settings & { error?: string };
                  if (!res.ok) throw new Error(r.error ?? "upload_failed");
                  setS(r);
                  setMsg(`${u.save} ✓`);
                } catch (x) {
                  err(x);
                }
                setBusy(false);
              }}
            />
          </div>
        </fieldset>
      </section>

      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void call("/api/me/profile", {
            method: "PATCH",
            body: JSON.stringify({
              display_name: f.get("display_name"),
              bio: f.get("bio") || null,
              status_emoji: f.get("status_emoji") || null,
              status_text: f.get("status_text") || null,
              status_minutes: expiry,
              banner: f.get("banner"),
            }),
          });
        }}
      >
        <label>
          {displayNameLabel}
          <input name="display_name" defaultValue={s.display_name ?? ""} required maxLength={40} />
        </label>
        <label>
          {u.bioLabel}
          <textarea name="bio" defaultValue={s.bio ?? ""} maxLength={160} rows={3} />
        </label>
        <fieldset className="stack plain">
          <legend>{u.statusLabel}</legend>
          <div className="inline">
            <input name="status_emoji" defaultValue={s.status?.emoji ?? ""} maxLength={16} aria-label={u.statusEmoji} placeholder="✨" style={{ maxWidth: 72, flex: "none" }} />
            <input name="status_text" defaultValue={s.status?.text ?? ""} maxLength={60} aria-label={u.statusText} placeholder={u.statusText} />
          </div>
          <label>
            {u.statusExpiry}
            <select value={expiry ?? ""} onChange={(e) => setExpiry(e.target.value ? Number(e.target.value) : null)}>
              {EXPIRY.map(([k, m]) => (
                <option key={k} value={m ?? ""}>{u[k]}</option>
              ))}
            </select>
          </label>
        </fieldset>
        <fieldset className="plain">
          <legend>{u.bannerLabel}</legend>
          <div className="inline banners">
            {BANNERS.map((b) => (
              <label key={b} className={`banner-chip banner-${b}`} title={u.bannerNames[b]}>
                <input type="radio" name="banner" value={b} defaultChecked={s.banner === b} aria-label={u.bannerNames[b]} />
              </label>
            ))}
          </div>
        </fieldset>
        <button className="btn btn-primary" disabled={busy}>{u.save}</button>
      </form>

      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          void call("/api/me/username", { method: "PUT", body: JSON.stringify({ username: new FormData(e.currentTarget).get("username") }) });
        }}
      >
        <label>
          {u.usernameLabel}
          <input name="username" defaultValue={s.username ?? ""} pattern="[a-z0-9_]{3,24}" maxLength={24} autoCapitalize="none" spellCheck={false} />
        </label>
        <p className="help" style={{ margin: 0 }}>
          {u.usernameHint}
          {s.username_next_change_at && s.username_next_change_at > Date.now() && <> · {u.usernameNextAt} {new Date(s.username_next_change_at).toLocaleDateString()}</>}
        </p>
        <button className="btn" disabled={busy || (!!s.username_next_change_at && s.username_next_change_at > Date.now())}>{u.save}</button>
      </form>

      <section className="card stack">
        <strong>{u.gameIds}</strong>
        {s.minor && <p className="help" style={{ margin: 0 }}>{u.teenPrivacyNote}</p>}
        {s.handles.map((h) => (
          <form
            key={h.game_id}
            className="stack handle-row"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void call(`/api/me/game-handles/${h.game_id}`, { method: "PUT", body: JSON.stringify({ handle: f.get("handle") || null, visibility: f.get("vis") }) });
            }}
          >
            <strong style={{ fontSize: 14 }}>{h.name}</strong>
            <div className="inline">
              <input name="handle" defaultValue={h.handle} maxLength={40} aria-label={`${h.name} ${u.gameIdPlaceholder}`} />
              <select name="vis" defaultValue={h.visibility} aria-label={u.profileVisibility} style={{ maxWidth: 150 }}>
                <option value="everyone" disabled={s.minor}>{u.visEveryone}</option>
                <option value="friends">{u.visFriends}</option>
                <option value="hidden">{u.visHidden}</option>
              </select>
              <button className="btn-sm" disabled={busy}>{u.save}</button>
            </div>
          </form>
        ))}
        <GamePicker
          u={u}
          zone="th"
          value={[]}
          names={names}
          max={1}
          label={u.addGameId}
          onChange={(ids) => {
            if (!ids[0] || s.handles.some((h) => h.game_id === ids[0])) return;
            setS({ ...s, handles: [...s.handles, { game_id: ids[0], name: names[ids[0]] ?? ids[0], handle: "", visibility: "friends" }] });
          }}
        />
      </section>

      <L href={`/u/${s.id}?as=public`} className="btn">
        <Icon name="users" size={20} /> {u.viewAsOthers}
      </L>
      {msg && <p className="help" role="status">{msg}</p>}
    </div>
  );
}
