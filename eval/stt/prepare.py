"""ชุดเสียงวัดผลถอดเสียง (#stt-accuracy) — รันบน GitHub runner เท่านั้น (sandbox แชท DEV โหลด Hugging Face ไม่ได้)
กลุ่ม voice (ข้อความเสียงในแชท): FLEURS ชุด test (google/fleurs · CC-BY-4.0 · ผู้อ่านอาสาสมัคร) 30 คลิป/ภาษา เลือกตาม id (คงที่ทุกรอบ)
กลุ่ม assistant (คำสั่งผู้ช่วย AI): eval/stt/commands.json 20 ประโยค/ภาษา อ่านด้วยเสียงสังเคราะห์ edge-tts (ฟรี ไม่ต้องสมัคร) สลับ 2 เสียง
  + เว้นหัว 0.3 วิ + เสียงห้องเบา ๆ (เหมือนอัดจริงมากขึ้น) · เป็นเสียงสังเคราะห์ = ตัวเลขกลุ่มนี้ใช้เทียบแบบต่อแบบ ไม่ใช่ความแม่นจริงกับคนพูด
กลุ่ม noise: เงียบ/รบกวน 6 คลิป (ข้อความที่ถอดได้ = แต่งขึ้นเอง)
ทุกคลิปเป็น Ogg/Opus mono 48 kHz 32 kbps แบบที่เบราว์เซอร์ส่ง · ไม่มีเสียง/ข้อความผู้ใช้จริง
ใช้: python3 -I eval/stt/prepare.py <out_dir> <commands.json>  → <out_dir>/manifest.json
"""
import csv, json, os, subprocess, sys, tarfile, time, urllib.request

OUT, COMMANDS = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
HF = "https://huggingface.co/datasets/google/fleurs/resolve/main/data"
FLEURS = [("th_th", "th"), ("lo_la", "lo"), ("vi_vn", "vi")]
N_VOICE = 30
MAX_SEC = 28  # แอปรับ ≤ 30 วิ/ครั้ง


def ff(args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def to_opus(src, dst, pre=(), filt=None):
    ff([*pre, "-i", src, *(["-filter_complex", filt] if filt else []), "-t", str(MAX_SEC), "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "32k", dst])


def dur_ms(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True)
    return int(float(r.stdout.strip() or 0) * 1000)


items, failed = [], []
cmds = json.load(open(COMMANDS, encoding="utf-8"))

# กลุ่ม voice: FLEURS
for code, lang in FLEURS:
    try:
        tsv = urllib.request.urlopen(f"{HF}/{code}/test.tsv", timeout=60).read().decode("utf-8")
        rows = sorted(csv.reader(tsv.splitlines(), delimiter="\t"), key=lambda r: (int(r[0]), r[1]))
        seen, pick = set(), []
        for r in rows:  # 1 คลิป/ประโยค · ≤ MAX_SEC · คอลัมน์จำนวน sample = ช่องตัวเลขล้วนช่องแรกหลังข้อความ (vi มีช่องเพิ่ม)
            samples = next((int(x) for x in r[3:] if x.isdigit()), None)
            if r[0] in seen or samples is None or samples / 16000 > MAX_SEC:
                continue
            seen.add(r[0])
            pick.append(r)
            if len(pick) == N_VOICE:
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
            dst = os.path.join(OUT, f"voice-{lang}-{r[0]}.ogg")
            to_opus(os.path.join(OUT, r[1]), dst)
            os.remove(os.path.join(OUT, r[1]))
            items.append({"id": f"voice-{lang}-{r[0]}", "group": "voice", "lang": lang, "ref": r[2], "file": os.path.basename(dst), "durMs": dur_ms(dst), "names": []})
    except Exception as e:  # noqa: BLE001 — รายงานภาษาที่โหลดไม่ได้
        failed.append({"part": f"fleurs:{code}", "error": f"{type(e).__name__}: {e}"[:300]})

# กลุ่ม assistant: edge-tts
for lang in ("th", "lo", "vi"):
    c = cmds[lang]
    for i, line in enumerate(c["lines"]):
        cid = f"assistant-{lang}-{i + 1:02d}"
        voice = c["voices"][i % len(c["voices"])]
        raw = os.path.join(OUT, f"{cid}.mp3")
        try:
            for attempt in range(4):  # บริการเสียงสังเคราะห์ปฏิเสธเป็นช่วง ๆ → ลองใหม่ เว้นระยะ
                p = subprocess.run(["edge-tts", "--voice", voice, "--text", line, "--write-media", raw], capture_output=True, timeout=60)
                if p.returncode == 0 and os.path.exists(raw) and os.path.getsize(raw) > 0:
                    break
                time.sleep(2 + 3 * attempt)
            else:
                raise RuntimeError((p.stderr or b"").decode(errors="replace")[-200:])
            dst = os.path.join(OUT, f"{cid}.ogg")
            # หัวเงียบ 0.3 วิ + ท้าย 0.4 วิ + เสียงห้อง (pink noise เบา) แบบอัดจากมือถือ
            to_opus(raw, dst, pre=("-f", "lavfi", "-i", "anoisesrc=r=24000:c=pink:a=0.006"), filt="[1:a]adelay=delays=300:all=1,apad=pad_dur=0.4[s];[s][0:a]amix=inputs=2:duration=first:normalize=0")
            os.remove(raw)
            items.append({"id": cid, "group": "assistant", "lang": lang, "ref": line, "file": os.path.basename(dst), "durMs": dur_ms(dst), "names": c["names"], "voice": voice})
        except Exception as e:  # noqa: BLE001
            failed.append({"part": cid, "error": f"{type(e).__name__}: {e}"[:300]})

# กลุ่ม noise: เงียบ/รบกวน (ภาษาไทย · มีคำใบ้ชื่อ = ทดสอบว่าโมเดลไม่พ่นคำใบ้ออกมา)
NOISE = [("silence", "anullsrc=r=48000:cl=mono", 3), ("hiss", "anoisesrc=r=48000:c=white:a=0.004", 4), ("room", "anoisesrc=r=48000:c=pink:a=0.02", 5),
         ("fan", "anoisesrc=r=48000:c=brown:a=0.08", 6), ("hum", "sine=f=50:r=48000,volume=0.05", 3), ("clicks", "aevalsrc='0.3*between(mod(t\\,0.37)\\,0\\,0.004)*random(0)':s=48000", 4)]
for name, src, sec in NOISE:
    dst = os.path.join(OUT, f"noise-{name}.ogg")
    ff(["-f", "lavfi", "-t", str(sec), "-i", src, "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "32k", dst])
    items.append({"id": f"noise-{name}", "group": "noise", "lang": "th", "ref": "", "file": os.path.basename(dst), "durMs": dur_ms(dst), "names": cmds["th"]["names"]})

json.dump({"items": items, "failed": failed, "source": "google/fleurs test (CC-BY-4.0) + edge-tts synthetic commands + ffmpeg noise"}, open(os.path.join(OUT, "manifest.json"), "w"), ensure_ascii=False, indent=1)
print(f"clips={len(items)} voice={sum(i['group'] == 'voice' for i in items)} assistant={sum(i['group'] == 'assistant' for i in items)} noise={sum(i['group'] == 'noise' for i in items)} failed={failed}")
