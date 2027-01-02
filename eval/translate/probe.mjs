// เช็กว่า CF_AI_TOKEN ใช้ Workers AI ได้ + ชื่อ/ราคาโมเดลที่จะเทียบ (ไม่พิมพ์ค่า token)
const { CF_AI_TOKEN: T, CLOUDFLARE_ACCOUNT_ID: A } = process.env;
if (!T || !A) {
  console.log(`::error::ไม่มี secret: ${[!T && "CF_AI_TOKEN", !A && "CLOUDFLARE_ACCOUNT_ID"].filter(Boolean).join(", ")}`);
  process.exit(1);
}
const api = (p, b) => fetch(`https://api.cloudflare.com/client/v4/accounts/${A}/ai/${p}`, { method: b ? "POST" : "GET", headers: { Authorization: `Bearer ${T}`, "Content-Type": "application/json" }, ...(b ? { body: JSON.stringify(b) } : {}) });
for (const q of ["m2m100", "sea-lion", "gemma-4", "qwen3-30b", "whisper"]) {
  const r = await api(`models/search?search=${q}&per_page=20`);
  const j = await r.json();
  for (const m of j.result ?? []) console.log(m.name, JSON.stringify((m.properties ?? []).filter((p) => /price|beta|deprecat|context/i.test(p.property_id))));
  if (!r.ok) console.log(q, r.status, JSON.stringify(j.errors));
}
const r = await api("run/@cf/meta/m2m100-1.2b", { text: "Hello", source_lang: "en", target_lang: "th" });
console.log("run", r.status, (await r.text()).slice(0, 300));
if (!r.ok) process.exit(1);
