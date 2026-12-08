"""ชุดเสียงวัดผล (#esport-voice-ai-quality) — รันบน GitHub runner เท่านั้น (sandbox ของแชท DEV โหลด Hugging Face ไม่ได้)
เสียงพูด: FLEURS (google/fleurs · CC-BY-4.0 · ผู้อ่านอาสาสมัคร ไม่ใช่เสียงผู้ใช้แอป) ชุด test เลือก N คลิปแรกตาม id (คงที่ทุกรอบ)
เสียงเงียบ/รบกวน 30: สังเคราะห์ด้วย ffmpeg (ไม่มีคำพูด → ข้อความที่ถอดได้ = แต่งขึ้นเอง)
ทุกคลิปแปลงเป็น Ogg/Opus mono 48 kHz 32 kbps แบบเดียวกับที่เบราว์เซอร์ส่ง (แอปรับเฉพาะ webm/ogg opus/m4a)
ใช้: python3 -I prepare_audio.py <out_dir>  → <out_dir>/manifest.json
"""
import csv, json, os, subprocess, sys, tarfile, urllib.request

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
HF = "https://huggingface.co/datasets/google/fleurs/resolve/main/data"
LANGS = [("th_th", "th", 40), ("lo_la", "lo", 40), ("en_us", "en", 20), ("cmn_hans_cn", "zh-Hans", 10), ("ko_kr", "ko", 10), ("vi_vn", "vi", 10)]
MAX_SEC = 28  # แอปรับ ≤ 30 วิ/ครั้ง

def ff(args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)

def to_opus(src, dst, extra=()):
    ff([*extra, "-i", src, "-t", str(MAX_SEC), "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "32k", dst])

def dur_ms(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True)
    return int(float(r.stdout.strip() or 0) * 1000)

items, failed = [], []
for code, app_lang, n in LANGS:
    try:
        tsv = urllib.request.urlopen(f"{HF}/{code}/test.tsv", timeout=60).read().decode("utf-8")
        rows = sorted(csv.reader(tsv.splitlines(), delimiter="\t"), key=lambda r: (int(r[0]), r[1]))
        # 1 คลิป/ประโยค (id ซ้ำ = ผู้อ่านคนละคน) · ความยาวไม่เกิน MAX_SEC
        seen, pick = set(), []
        for r in rows:
            if r[0] in seen or int(r[5]) / 16000 > MAX_SEC:
                continue
            seen.add(r[0]); pick.append(r)
            if len(pick) == n:
                break
        tgz = os.path.join(OUT, f"{code}.tar.gz")
        urllib.request.urlretrieve(f"{HF}/{code}/audio/test.tar.gz", tgz)
        want = {r[1] for r in pick}
        with tarfile.open(tgz) as tf:
            for m in tf:
                base = os.path.basename(m.name)
                if base in want and m.isfile():
                    with open(os.path.join(OUT, base), "wb") as f:
                        f.write(tf.extractfile(m).read())
        os.remove(tgz)
        for r in pick:
            dst = os.path.join(OUT, f"{code}-{r[0]}.ogg")
            to_opus(os.path.join(OUT, r[1]), dst)
            os.remove(os.path.join(OUT, r[1]))
            items.append({"id": f"{code}-{r[0]}", "kind": "speech", "lang": app_lang, "ref": r[2], "file": os.path.basename(dst), "durMs": dur_ms(dst)})
    except Exception as e:  # noqa: BLE001 — รายงานภาษาที่โหลดไม่ได้ให้ Kelvin
        failed.append({"lang": code, "error": f"{type(e).__name__}: {e}"[:300]})

# เสียงเงียบ/รบกวน 30 คลิป (6 แบบ × 5 ความยาว)
NOISE = [
    ("silence", "anullsrc=r=48000:cl=mono"),
    ("hiss", "anoisesrc=r=48000:c=white:a=0.004"),
    ("room", "anoisesrc=r=48000:c=pink:a=0.02"),
    ("fan", "anoisesrc=r=48000:c=brown:a=0.08"),
    ("hum", "sine=f=50:r=48000,volume=0.05"),
    ("clicks", "aevalsrc='0.3*between(mod(t\\,0.37)\\,0\\,0.004)*random(0)':s=48000"),
]
for name, src in NOISE:
    for sec in (1, 2, 4, 7, 12):
        dst = os.path.join(OUT, f"noise-{name}-{sec}s.ogg")
        to_opus(src, dst, ("-f", "lavfi", "-t", str(sec)))
        items.append({"id": f"noise-{name}-{sec}s", "kind": "noise", "lang": "th", "ref": "", "file": os.path.basename(dst), "durMs": dur_ms(dst)})

json.dump({"items": items, "failed": failed, "source": "google/fleurs test (CC-BY-4.0) + ffmpeg synthetic noise"}, open(os.path.join(OUT, "manifest.json"), "w"), ensure_ascii=False, indent=1)
print(f"clips={len(items)} failed={failed}")
