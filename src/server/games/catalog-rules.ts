/**
 * กติกาแคตตาล็อกเกม (#esport-games-picker) — ใช้ชุดเดียวกันทั้งตัวเลือกเกมและอันดับ /games
 * นับเป็น "เกม" เมื่อ: มี IGDB game id หรือเป็นเกมเริ่มต้น (g-*) หรือเกมในเครือ · และไม่อยู่ใน denylist หมวด Twitch ที่ไม่ใช่เกม
 */
import { nameKey } from "./score";

/** หมวด Twitch ที่ไม่ใช่เกม (เทียบด้วย nameKey) — บางหมวดมี IGDB id ปลอม/ไม่ใช่เกม จึงต้องมี denylist ด้วย */
export const NON_GAME_NAMES = [
  "Just Chatting", "IRL", "Music", "ASMR", "Art", "DJs", "Crypto", "Co-working & Studying", "Animals, Aquariums, and Zoos",
  "Always On", "Games + Demos", "Talk Shows & Podcasts", "Special Events", "Sports", "Pools, Hot Tubs, and Beaches",
  "Makers & Crafting", "Food & Drink", "Travel & Outdoors", "Science & Technology", "Software and Game Development",
  "Fitness & Health", "Beauty & Body Art", "Politics", "Fart Together", "Retro", "Chess", "Virtual Casino", "Slots",
  "Writing & Reading", "Dance", "Lifestyle", "Watch Party", "Tabletop RPGs",
];
export const NON_GAME_KEYS = new Set(NON_GAME_NAMES.map(nameKey));
// Chess/Retro/Tabletop ไม่ใช่วิดีโอเกมเดียว · Slots/Virtual Casino = การพนัน (ห้ามในแอป)

/** การพนัน/คาสิโน = ไม่แสดงเลย (มีผู้เยาว์) — เทียบคำใน nameKey (#esport-lumivara-logo ข้อ 3ข) */
export const GAMBLING_WORDS = ["casino", "slot", "poker", "gambl", "roulette", "blackjack", "baccarat", "lotter", "betting", "sportsbook", "pachinko", "jackpot"];
export const isGambling = (name: string) => GAMBLING_WORDS.some((w) => nameKey(name).includes(w));

/** เงื่อนไข SQL (ตาราง games alias g) */
export const REAL_GAME_SQL = `(g.igdb_id IS NOT NULL OR g.id LIKE 'g-%' OR g.is_affiliate = 1) AND g.name_key NOT IN (${[...NON_GAME_KEYS].map((k) => `'${k}'`).join(",")})${GAMBLING_WORDS.map((w) => ` AND g.name_key NOT LIKE '%${w}%'`).join("")}`;

export function isRealGame(g: { id: string; name: string; igdb_id?: number | null; is_affiliate?: number | boolean }): boolean {
  if (NON_GAME_KEYS.has(nameKey(g.name)) || isGambling(g.name)) return false;
  return g.igdb_id != null || g.id.startsWith("g-") || !!g.is_affiliate;
}

/** แนวเกมสำหรับหมวดในตัวเลือก */
export const GENRE_GROUPS = ["moba", "fps", "br", "rpg", "sports", "strategy", "casual", "survival"] as const;
export type GenreGroup = (typeof GENRE_GROUPS)[number] | "other";

const SEED_GROUP: Record<string, GenreGroup> = {
  "g-rov": "moba", "g-mlbb": "moba", "g-lol": "moba", "g-dota2": "moba",
  "g-valorant": "fps", "g-cs2": "fps", "g-warframe": "fps",
  "g-freefire": "br", "g-pubgm": "br", "g-pubg": "br", "g-apex": "br", "g-fortnite": "br", "g-naraka": "br",
  "g-genshin": "rpg", "g-hsr": "rpg", "g-lumivara": "rpg",
  "g-tft": "strategy",
  "g-minecraft": "casual", "g-roblox": "casual",
  "g-rust": "survival",
};
// เอาตัวรอด/สยองขวัญ: IGDB เก็บเป็น theme (เราไม่ได้ดึง) → ดูจากชื่อเกม
const SURVIVAL_NAME = /horror|survival|zombie|resident evil|phasmophobia|lethal company|dead by daylight|outlast|silent hill|dayz|ark|subnautica|the forest|sons of the forest|valheim|7 days to die|project zomboid/i;
// IGDB genres.name → แนว (ลำดับสำคัญ: ตัวแรกที่ตรง)
const IGDB_GROUP: [RegExp, GenreGroup][] = [
  [/moba/i, "moba"],
  [/battle royale/i, "br"],
  [/shooter/i, "fps"],
  [/role-playing|rpg|mmo/i, "rpg"],
  [/sport|racing/i, "sports"],
  [/strategy|rts|tbs|tactical/i, "strategy"],
  [/puzzle|arcade|card|quiz|platform|simulator|indie|music|pinball/i, "casual"],
];

export function genreGroup(id: string, genresJson: string | null | undefined, name = ""): GenreGroup {
  if (SEED_GROUP[id]) return SEED_GROUP[id];
  if (name && SURVIVAL_NAME.test(name)) return "survival";
  let genres: string[] = [];
  try {
    const v = JSON.parse(genresJson ?? "[]");
    if (Array.isArray(v)) genres = v.filter((x) => typeof x === "string");
  } catch {
    // genres เสีย = อื่น ๆ
  }
  for (const [re, g] of IGDB_GROUP) if (genres.some((x) => re.test(x))) return g;
  return "other";
}

/** ข้อความค้นหา (ชื่อ + ชื่อย่อ + slug) ตัวพิมพ์เล็ก */
export function searchText(name: string, slug: string, aliasesJson: string | null | undefined): string {
  let aliases: string[] = [];
  try {
    const v = JSON.parse(aliasesJson ?? "[]");
    if (Array.isArray(v)) aliases = v.filter((x) => typeof x === "string");
  } catch {
    // ไม่มีชื่อย่อ
  }
  return [name, slug, nameKey(name), ...aliases].join(" ").toLowerCase();
}
