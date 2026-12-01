/** #esport-games-picker: แคตตาล็อกเฉพาะเกมจริง · ชื่อย่อค้นหาได้ · เกมมือถือไทย/SEA มีเสมอ · หมวด/แนว */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { genreGroup, isRealGame, NON_GAME_KEYS, searchText } from "../src/server/games/catalog-rules";
import { listCatalog, pickerCatalog, setPlaying, zoneRanking } from "../src/server/services/games";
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
