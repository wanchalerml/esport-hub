#!/usr/bin/env bash
# #deploy-summary-api (Kelvin ac5 16 ธ.ค.): สรุป deploy ให้อ่านผ่าน gh api ได้ (Step Summary อ่านผ่าน API ไม่ได้ · /actions/* ถูก proxy กัน)
#   1) commit status context "deploy-summary" บน sha ที่ deploy · description ≤ 140 ตัว
#      อ่าน: gh api repos/<repo>/commits/<sha>/status --jq '.statuses[]|select(.context=="deploy-summary")|"\(.state) \(.description)"'
#   2) check-run "deploy-summary" · output.summary = Step Summary ทุกขั้นของ job (เต็ม · ≤ 60000 ตัว)
#      อ่าน: gh api repos/<repo>/commits/<sha>/check-runs --jq '.check_runs[]|select(.name=="deploy-summary")|.output.summary'
# เขียนไม่ได้ = ⚠️ ใน log แต่ exit 0 เสมอ (ห้ามทำให้ deploy แดง) · ค่าที่ใส่มีแค่ชื่อไฟล์ migration / version id / รหัส HTTP (ไม่มี secret)
# env: JOB_STATUS (success|failure|cancelled) · SHA · GITHUB_REPOSITORY · RUN_URL · DS_D1 DS_LAST DS_VER DS_RB DS_PLAY (จากขั้นก่อนหน้าผ่าน GITHUB_ENV)
set -uo pipefail
export LC_ALL=C.UTF-8
GH=${GH:-gh}
case "${JOB_STATUS:-failure}" in success) state=success; mark="✅";; *) state=failure; mark="❌";; esac
clean() { printf '%s' "${1:-}" | tr -cd 'A-Za-z0-9_./-' | cut -c1-"${2:-60}"; }
d1=$(clean "${DS_D1:-}" 80); last=$(clean "${DS_LAST:-}" 80)
d1short=${d1%%_*}
if [ -z "$d1" ]; then d1part="d1=?"; elif [ "$d1" = "$last" ]; then d1part="d1=${d1short} ✅"; else d1part="d1=${d1short} ❌"; fi
ver=$(clean "${DS_VER:-}" 8); rb=$(clean "${DS_RB:-}" 8); play=$(clean "${DS_PLAY:-}" 5)
desc="$mark $d1part · ver ${ver:-?} · rb ${rb:-?} · play ${play:-?} 200"
desc=${desc:0:140}
echo "deploy-summary: $state · $desc"

if ! "$GH" api -X POST "repos/$GITHUB_REPOSITORY/statuses/$SHA" -f state="$state" -f context=deploy-summary -f description="$desc" ${RUN_URL:+-f target_url="$RUN_URL"} >/dev/null; then
  echo "⚠️ เขียน commit status ไม่ได้ (ไม่ทำให้ deploy แดง)"
fi

# Step Summary ของทุกขั้นใน job นี้อยู่โฟลเดอร์เดียวกัน (step_summary_*) · ไม่เจอ = ใช้ description อย่างเดียว
dir=$(dirname "${GITHUB_STEP_SUMMARY:-/nonexistent/x}")
body=""
if [ -d "$dir" ]; then body=$(find "$dir" -maxdepth 1 -name 'step_summary_*' -printf '%T@ %p\n' 2>/dev/null | sort -n -k1,1 -k2,2 | cut -d' ' -f2- | while read -r f; do cat "$f"; echo; done | head -c 60000); fi
[ -n "$body" ] || body="$desc"
if ! jq -n --arg sha "$SHA" --arg c "$state" --arg t "$desc" --arg s "$body" --arg u "${RUN_URL:-}" \
  -c '{name: "deploy-summary", head_sha: $sha, status: "completed", conclusion: $c, output: {title: $t, summary: $s}} + (if $u == "" then {} else {details_url: $u} end)' \
  | "$GH" api -X POST "repos/$GITHUB_REPOSITORY/check-runs" --input - >/dev/null; then
  echo "⚠️ เขียน check-run ไม่ได้ (ไม่ทำให้ deploy แดง)"
fi
exit 0
