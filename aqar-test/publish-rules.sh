#!/bin/bash
# ينشر قواعد Firestore على المشروع التجريبي فقط (farsan-aqar-test) عبر Firebase Rules API.
set -e
PROJ="farsan-aqar-test"
SRC="https://raw.githubusercontent.com/ah890364-cloud/fursan-realestate-system/main/aqar-test/rules-v11-test.txt"
echo "== تنزيل القواعد =="
curl -s -o /tmp/r.rules "$SRC"
wc -c /tmp/r.rules
grep -c "officeStatus == 'active'" /tmp/r.rules || true
python3 - <<'PY'
import json, os, urllib.request
proj = "farsan-aqar-test"
tok = os.popen("gcloud auth print-access-token").read().strip()
rules = open("/tmp/r.rules", encoding="utf-8").read()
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
print(json.load(out).get("rulesetName", ""))
PY
echo "== تم =="
