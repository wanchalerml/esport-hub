// วัด CPU ส่วนประมวลผลของ cron เกม (parse ผล Twitch/IGDB/Steam + คำนวณคะแนนทุกโซน) ด้วย payload ขนาดจริง
// ส่วน fetch/D1 เป็น I/O ไม่นับ CPU ของ Workers · ใช้: node scripts/measure-cron-cpu.mjs (ต้อง build ด้วย esbuild ก่อน — สคริปต์ทำให้)
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "cpu-"));
const out = join(dir, "m.mjs");
await build({
  stdin: {
    contents: `export * from "./src/server/games/score.ts"; export { parseTwitchTop, parseIgdb, parseSteamPlayers, slugFromName } from "./src/server/games/ingest.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile: out,
  logLevel: "silent",
});
const m = await import(pathToFileURL(out).href);

const top = JSON.stringify({ data: Array.from({ length: 100 }, (_, i) => ({ id: String(1000 + i), name: `Game Name Number ${i}`, box_art_url: "https://x/{width}x{height}.jpg", igdb_id: String(5000 + i) })) });
const igdb = JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ id: 5000 + i, cover: { image_id: "co" + i }, genres: [{ name: "Shooter" }, { name: "Tactical" }], platforms: [{ abbreviation: "PC" }, { abbreviation: "PS5" }] })));
const steam = Array.from({ length: 33 }, (_, i) => JSON.stringify({ response: { player_count: 1000 * i, result: 1 } }));
const zones = 13;
const games = 200;

function round() {
  const t = m.parseTwitchTop(JSON.parse(top));
  for (const g of t) {
    m.nameKey(g.name);
    m.slugFromName(g.name);
  }
  m.parseIgdb(JSON.parse(igdb));
  for (const s of steam) m.parseSteamPlayers(JSON.parse(s));
  // คะแนนทุกโซน (ปกติคำนวณตอนเปิดหน้า — วัดไว้เผื่อทำใน cron)
  for (let z = 0; z < zones; z++) {
    const signals = Array.from({ length: games }, (_, i) => ({ gameId: "g" + i, activity: (i * 37) % 500, twitchRank: i < 100 ? i + 1 : null, steamPlayers: i % 3 ? i * 100 : null }));
    m.rankGames(signals, { zoneMembers: z * 1000 });
  }
}
for (let i = 0; i < 20; i++) round(); // warm-up (JIT)
const N = 200;
const c0 = process.cpuUsage();
for (let i = 0; i < N; i++) round();
const c = process.cpuUsage(c0);
const ms = (c.user + c.system) / 1000 / N;
console.log(`CPU ต่อรอบ (ประมวลผล cron เกม, Node ${process.version}, เฉลี่ย ${N} รอบ): ${ms.toFixed(3)} ms · เพดาน Workers Free 10 ms`);
// /games ต่อคำขอ: คำนวณคะแนน 1 โซน (เกม 300 รายการ) + map + JSON (ส่วน CPU · D1 เป็น I/O)
const games300 = Array.from({ length: 300 }, (_, i) => ({ gameId: "g" + i, activity: (i * 37) % 500, twitchRank: i < 100 ? i + 1 : null, steamPlayers: i % 3 ? i * 100 : null }));
const meta = new Map(games300.map((g) => [g.gameId, { id: g.gameId, slug: g.gameId, name: "Game " + g.gameId, cover_url: null, genres: "[]", platforms: "[]" }]));
function perRequest() {
  const r = m.rankGames(games300, { zoneMembers: 3000 }).slice(0, 30).map((x) => ({ ...x, game: meta.get(x.gameId) }));
  return JSON.stringify(r);
}
for (let i = 0; i < 50; i++) perRequest();
const c1 = process.cpuUsage();
for (let i = 0; i < N; i++) perRequest();
const c2 = process.cpuUsage(c1);
console.log(`CPU /games ต่อคำขอ (คำนวณคะแนน 1 โซน 300 เกม + JSON): ${((c2.user + c2.system) / 1000 / N).toFixed(3)} ms · ไม่รวม render หน้า Next`);
rmSync(dir, { recursive: true, force: true });
