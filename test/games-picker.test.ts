/** #esport-games-picker: แคตตาล็อกเฉพาะเกมจริง · ชื่อย่อค้นหาได้ · เกมมือถือไทย/SEA มีเสมอ · หมวด/แนว */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { genreGroup, isRealGame, NON_GAME_KEYS, searchText } from "../src/server/games/catalog-rules";
import { coverUrlOf, listCatalog, pickerCatalog, setPlaying, zoneRanking } from "../src/server/services/games";
import { gameArt } from "../src/lib/game-art";
import { ctxOf, mkUser } from "./helpers";

async function addTwitchCategory(id: string, name: string, igdb: number | null) {
  await env.DB.prepare("INSERT INTO games (id, slug, name, name_key, twitch_id, igdb_id, created_at) VALUES (?, ?, ?, ?, ?, ?, 0)")
    .bind(`t-${id}`, `cat${id}`, name, name.toLowerCase().replace(/[^a-z0-9]/g, ""), id, igdb)
    .run();
}

describe("ตัวเลือกเกม", () => {
  it("ไม่ใช่เกม = ไม่มี IGDB id (และไม่ใช่เกมเริ่มต้น/ในเครือ) หรืออยู่ใน denylist", () => {
    expect(isRealGame({ id: "t-1", name: "Just Chatting", igdb_id: null })).toBe(false);
    expect(isRealGame({ id: "t-2", name: "ASMR", igdb_id: 999 })).toBe(false);
    expect(isRealGame({ id: "t-3", name: "Fart Together", igdb_id: 5 })).toBe(false);
    expect(isRealGame({ id: "t-4", name: "Elden Ring", igdb_id: 119133 })).toBe(true);
    expect(isRealGame({ id: "g-rov", name: "Arena of Valor (RoV)", igdb_id: null })).toBe(true);
    for (const n of ["justchatting", "irl", "music", "asmr", "art", "djs", "crypto", "coworkingstudying", "animalsaquariumsandzoos", "alwayson", "gamesdemos", "sports"]) expect(NON_GAME_KEYS.has(n), n).toBe(true);
  });

  it("แคตตาล็อก/ค้นหา/อันดับ ตัดหมวดที่ไม่ใช่เกมออก", async () => {
    const uid = await mkUser();
    await addTwitchCategory("509658", "Just Chatting", null);
    await addTwitchCategory("509659", "ASMR", 1234);
    await addTwitchCategory("509660", "Co-working & Studying", null);
    await addTwitchCategory("32982", "Grand Theft Auto IV", 731);
    const ctx = ctxOf(uid);
    const names = (await listCatalog(ctx)).map((g) => g.name);
    expect(names).not.toContain("Just Chatting");
    expect(names).not.toContain("ASMR");
    expect(names).not.toContain("Co-working & Studying");
    expect(names).toContain("Grand Theft Auto IV");
    const pick = await pickerCatalog(ctx, "th");
    expect(pick.games.map((g) => g.name)).not.toContain("ASMR");
    await setPlaying(ctxOf(uid), "t-509658").catch(() => {});
    expect((await zoneRanking(ctx, "th")).map((r) => r.game.name)).not.toContain("Just Chatting");
  });

  it("เกมมือถือยอดนิยมไทย/SEA มีเสมอ · เกมในเครือ Lumivara ก่อน · ไม่ส่งรูปปก (IP ผู้ใช้ไม่หลุด)", async () => {
    const pick = await pickerCatalog(ctxOf(await mkUser()), "th");
    const ids = new Set(pick.games.map((g) => g.id));
    for (const id of ["g-rov", "g-freefire", "g-pubgm", "g-mlbb", "g-genshin", "g-hsr", "g-roblox", "g-minecraft", "g-valorant", "g-lol", "g-tft", "g-lumivara"]) expect(ids.has(id), id).toBe(true);
    expect(pick.affiliates[0]).toBe("g-lumivara");
    expect(JSON.stringify(pick)).not.toMatch(/https?:\/\//);
    expect(pick.popular.length).toBeLessThanOrEqual(12);
  });

  it("ค้นหาชื่อเต็ม/ชื่อย่อ: rov · ff · mlbb · cs2 · hsr · ภาษาไทย", async () => {
    const pick = await pickerCatalog(ctxOf(await mkUser()), "th");
    const find = (t: string) => pick.games.filter((g) => g.q.includes(t)).map((g) => g.id);
    expect(find("rov")).toContain("g-rov");
    expect(find("ff")).toContain("g-freefire");
    expect(find("mlbb")).toContain("g-mlbb");
    expect(find("cs2")).toContain("g-cs2");
    expect(find("hsr")).toContain("g-hsr");
    expect(find("มายคราฟ")).toContain("g-minecraft");
    expect(searchText("VALORANT", "valorant", '["val"]')).toContain("val");
  });

  it("แนวเกม: เกมเริ่มต้นกำหนดเอง · เกมจาก Twitch ใช้ IGDB genres", () => {
    expect(genreGroup("g-rov", "[]")).toBe("moba");
    expect(genreGroup("g-freefire", "[]")).toBe("br");
    expect(genreGroup("g-valorant", "[]")).toBe("fps");
    expect(genreGroup("t-1", '["Role-playing (RPG)","Adventure"]')).toBe("rpg");
    expect(genreGroup("t-2", '["Racing","Sport"]')).toBe("sports");
    expect(genreGroup("t-3", '["Real Time Strategy (RTS)"]')).toBe("strategy");
    expect(genreGroup("t-4", "oops")).toBe("other");
  });
});

describe("#esport-lumivara-logo", () => {
  it("อันดับ /games + แคตตาล็อก: ไม่มี IRL/ASMR และไม่มีการพนัน/คาสิโนเลย (แม้มี IGDB id)", async () => {
    const uid = await mkUser();
    const add = async (id: string, name: string) => {
      const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
      await env.DB.prepare("INSERT OR IGNORE INTO games (id, slug, name, name_key, twitch_id, igdb_id, created_at) VALUES (?, ?, ?, ?, ?, ?, 0)")
        .bind(`t-${id}`, `cat${id}`, name, key, id, 777000 + Number(id.slice(-3)))
        .run();
      await env.DB.prepare("UPDATE games SET igdb_id = coalesce(igdb_id, 1) WHERE name_key = ?").bind(key).run();
      await env.DB.prepare(
        "INSERT INTO game_external (game_id, twitch_rank, twitch_at) SELECT id, 1, 0 FROM games WHERE name_key = ? ON CONFLICT (game_id) DO UPDATE SET twitch_rank = 1",
      ).bind(key).run();
    };
    await add("900101", "IRL");
    await add("900102", "Virtual Casino");
    await add("900103", "Slots");
    await add("900104", "Poker");
    await add("900105", "ASMR");
    const ctx = ctxOf(uid);
    const names = [...(await zoneRanking(ctx, "my")).map((r) => r.game.name), ...(await listCatalog(ctx)).map((g) => g.name)];
    for (const n of ["IRL", "Virtual Casino", "Slots", "Poker", "ASMR"]) expect(names, n).not.toContain(n);
    expect(isRealGame({ id: "t-9", name: "Super Casino Royale", igdb_id: 1 })).toBe(false);
  });

  it("ปกเกม: ผ่าน /m/c/<id> ของเรา · ดึงเฉพาะ Twitch/IGDB · โฮสต์อื่น = 404 · Lumivara = ไฟล์ static ใน repo", async () => {
    await env.DB.prepare("INSERT INTO games (id, slug, name, name_key, cover_url, created_at) VALUES ('t-evil1', 'evilcover', 'Evil Cover', 'evilcover', 'https://evil.example/a.jpg', 0)").run();
    expect(await coverUrlOf(env.DB, "t-evil1")).toBeNull();
    expect((await SELF.fetch("https://arena.test/m/c/t-evil1")).status).toBe(404);
    await env.DB.prepare("UPDATE games SET cover_url = 'https://static-cdn.jtvnw.net/ttv-boxart/1-144x192.jpg' WHERE id = 't-evil1'").run();
    expect(await coverUrlOf(env.DB, "t-evil1")).toBe("https://static-cdn.jtvnw.net/ttv-boxart/1-144x192.jpg");
    expect(gameArt({ id: "t-evil1", cover_url: "https://static-cdn.jtvnw.net/x.jpg" })).toBe("/chat/m/c/t-evil1");
    expect(gameArt({ id: "g-lumivara", cover_url: "https://lumivaraonline.com/x.png" }, 128)).toBe("/chat/games/lumivara-icon-128.webp");
    expect(gameArt({ id: "g-rov" })).toBeNull();
  });

  it("ไม่มี <img> ที่โหลดปก/รูปจากโดเมนเกมตรง · CSP img-src ไม่อนุญาต Twitch/IGDB/Lumivara", () => {
    const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    for (const [f, s] of Object.entries(src)) {
      expect(s, f).not.toMatch(/src=\{[^}]*cover_url/);
      expect(s, f).not.toMatch(/lumivaraonline\.com\/(icon|branding)/);
    }
    const sec = Object.values(import.meta.glob("../src/server/security.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>)[0];
    expect(sec).not.toMatch(/img-src[^"]*(igdb|jtvnw|lumivara)/);
  });
});

describe("#esport-games-picker-2", () => {
  it("หมวดเอาตัวรอด/สยองขวัญ · รายชื่อในหมวดมีลำดับความนิยมในโซน (rank) ไม่ใช่ A–Z", async () => {
    expect(genreGroup("g-rust", "[]")).toBe("survival");
    expect(genreGroup("t-x", '["Adventure"]', "Phasmophobia")).toBe("survival");
    const uid = await mkUser({ zone: "my" });
    await setPlaying(ctxOf(uid), "g-rov");
    const pick = await pickerCatalog(ctxOf(uid), "my"); // โซนที่ยังไม่ถูก cache ในไฟล์นี้
    const rov = pick.games.find((g) => g.id === "g-rov")!;
    expect(rov.rank).toBeGreaterThan(0);
    expect(pick.games.every((g) => typeof g.rank === "number")).toBe(true);
  });
});
