#!/bin/bash
# ينشر قواعد Firestore على المشروع التجريبي فقط — بيقرأ الملف من GitHub API (مفيش كاش) ويتحقق من الحجم.
set -e
PROJ="farsan-aqar-test"
API="https://api.github.com/repos/ah890364-cloud/fursan-realestate-system/contents/aqar-test/rules-v11-test.txt?ref=main"
echo "== تنزيل القواعد من API =="
curl -s "$API" | python3 -c "import sys,json,base64;print(base64.b64decode(json.load(sys.stdin)['content']).decode())" > /tmp/r.rules
wc -c /tmp/r.rules
grep -c "expiresAt > request.time" /tmp/r.rules || true
python3 - <<'PY'
import json, os, urllib.request
proj = "farsan-aqar-test"
tok = os.popen("gcloud auth print-access-token").read().strip()
rules = open("/tmp/r.rules", encoding="utf-8").read()
print("len:", len(rules), "has_expiry_rule:", "expiresAt > request.time" in rules)
body = json.dumps({"source": {"files": [{"name": "firestore.rules", "content": rules}]}}).encode()
req = urllib.request.Request(
    f"https://firebaserules.googleapis.com/v1/projects/{proj}/rulesets",
    data=body, headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
res = json.load(urllib.request.urlopen(req))
name = res["name"]
print("ruleset:", name)
body2 = json.dumps({"release": {"name": f"projects/{proj}/releases/cloud.firestore", "rulesetName": name}}).encode()
req2 = urllib.request.Request(
    f"https://firebaserules.googleapis.com/v1/projects/{proj}/releases/cloud.firestore",
    data=body2, method="PATCH",
    headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
out = urllib.request.urlopen(req2)
print("release:", out.status)
PY
echo "== تم =="
