// อ่าน Workers Logs ของ production (อ่านอย่างเดียว) หา request ไฟล์เสียงช่วงที่มีอาการ (#esport-voice-play-bug)
// repo สาธารณะ → พิมพ์เฉพาะรูปทรง path (ตัด id/uid/key) · method · status · เวลา · ขนาด/ชนิดถ้ามี · ห้ามพิมพ์ IP/UA เต็ม/อีเมล
const { CLOUDFLARE_API_TOKEN: T, CLOUDFLARE_ACCOUNT_ID: A, FROM, TO, SERVICE = "aaiixz-arena" } = process.env;
const base = `https://api.cloudflare.com/client/v4/accounts/${A}/workers/observability/telemetry`;
const call = async (p, body) => {
  const r = await fetch(`${base}/${p}`, { method: "POST", headers: { Authorization: `Bearer ${T}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) console.log(`!! ${p} ${r.status} ${JSON.stringify(j.errors ?? j).slice(0, 400)}`);
  return j.result ?? {};
};
const from = Date.parse(FROM), to = Date.parse(TO);
const keys = await call("keys", { timeframe: { from, to }, limit: 400 });
const names = (Array.isArray(keys) ? keys : keys.keys ?? []).map((k) => k.key ?? k).filter((k) => /request|response|status|outcome|url|path|method|message|level|error|content|size|exception|service|script/i.test(k));
console.log("KEYS", JSON.stringify(names));
const shape = (s) =>
  String(s)
    .replace(/https?:\/\/[^/]+/, "")
    .replace(/\/api\/files\/file(\/|%2F)(\w+)(\/|%2F)[^/?%]+(\/|%2F)[^/?%]+(\/|%2F)[^/?]+?\.(\w+)/, "/api/files/file/$2/<room>/<user>/<id>.$6")
    .replace(/room=[^&]+/, "room=<room>")
    .replace(/wave=[^&]+/, "wave=<w>")
    .replace(/\/api\/rooms\/[^/]+/, "/api/rooms/<room>")
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "<uuid>");
const flat = (o, p = "", out = {}) => {
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) flat(v, p ? `${p}.${k}` : k, out);
  else out[p] = o;
  return out;
};
const platform = (ua = "") => (/Android/i.test(ua) ? "android" : /iPhone|iPad|iOS/i.test(ua) ? "ios" : ua ? "desktop" : "-");
let offset;
const rows = [];
for (let page = 0; page < 10; page++) {
  const res = await call("query", {
    queryId: `voice-diag-${Date.now()}`,
    timeframe: { from, to },
    view: "events",
    limit: 100,
    ...(offset ? { offset } : {}),
    parameters: {
      filterCombination: "and",
      filters: [
        { key: "$metadata.service", operation: "eq", type: "string", value: SERVICE },
        { kind: "group", filterCombination: "or", filters: [
          { key: "$metadata.url", operation: "includes", type: "string", value: "/api/files" },
          { key: "$metadata.url", operation: "includes", type: "string", value: "/transcribe" },
          { key: "$metadata.message", operation: "includes", type: "string", value: "voice" },
        ] },
      ],
    },
  });
  const ev = res.events?.events ?? res.events ?? [];
  if (!Array.isArray(ev) || !ev.length) {
    if (page === 0) console.log("RESULT_SHAPE", JSON.stringify(Object.keys(res)), JSON.stringify(Object.keys(res.events ?? {})));
    break;
  }
  for (const e of ev) {
    const f = flat(e);
    const pick = (re) => Object.entries(f).find(([k]) => re.test(k))?.[1];
    rows.push({
      t: new Date(Number(pick(/timestamp$/i) ?? 0)).toISOString(),
      m: pick(/request\.method$|\.method$/i) ?? "",
      u: shape(pick(/request\.url$|metadata\.url$/i) ?? ""),
      s: pick(/response\.status$|statusCode$/i) ?? "",
      o: pick(/outcome$/i) ?? "",
      ct: pick(/response\.headers\.content-type$/i) ?? "",
      len: pick(/response\.headers\.content-length$/i) ?? "",
      rng: pick(/request\.headers\.range$/i) ? "range" : "",
      dev: platform(pick(/user-agent$/i)),
      msg: String(pick(/metadata\.message$|message$/i) ?? "").replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "<uuid>").slice(0, 160),
      lvl: pick(/metadata\.level$|level$/i) ?? "",
    });
  }
  offset = ev.at(-1)?.$metadata?.id;
  if (ev.length < 100 || !offset) break;
}
if (!rows.length) console.log("NO_EVENTS");
rows.sort((a, b) => a.t.localeCompare(b.t));
for (const r of rows) console.log(["ROW", r.t, r.dev, r.m, r.s, r.o, r.ct, r.len, r.rng, r.lvl, r.u, r.msg].join(" | "));
