#!/bin/bash
# ينشر قواعد v11 على farsan-aqar-test فقط — القواعد مدمجة جوه السكربت (مفيش كاش ولا تنزيل).
set -e
mkdir -p /tmp/rules && cat > /tmp/rules/firestore.rules <<'RULES_EOF'
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    /* ================= أدوات ================= */
    function signedIn() { return request.auth != null; }
    function uid() { return request.auth.uid; }
    function isOwner(id) { return signedIn() && uid() == id; }

    /* ===== رقم أدمن المشروع =====
       القيمة اللي تحت = مشروع الإنتاج. رقم أدمن المشروع التجريبي مختلف،
       وبيتبدل بسكريبت واحد وقت النشر: scripts/rules-for.sh test
       (الأرقام الاتنين محفوظين في السكريبت نفسه، مش هنا، عشان التبديل يلمس سطر واحد بس). */
    function adminUid() { return 'VEuObZgUr4PWrpNB1V40tzYlupd2'; }
    function isAdmin() { return signedIn() && uid() == adminUid(); }

    /* نوع الحساب: مكتب أو شركة — نفس الصلاحيات والحدود */
    function isOfficeType(t) { return t == 'office' || t == 'company'; }

    /* حال المستند قبل العملية */
    function officeOf(id) { return get(/databases/$(database)/documents/offices/$(id)).data; }
    function codeOf(c) { return get(/databases/$(database)/documents/codes/$(c)).data; }
    /* حاله بعد العملية — عشان نتأكد إن الكتابتين حصلوا في نفس الـbatch */
    function officeAfter(id) { return getAfter(/databases/$(database)/documents/offices/$(id)).data; }
    function codeAfter(c) { return getAfter(/databases/$(database)/documents/codes/$(c)).data; }
    function slugAfter(s) { return getAfter(/databases/$(database)/documents/slugs/$(s)).data; }

    /* المكتب شغال لو مفعّل، ولو باقته «مجانية» لازم تكون لسه ما انتهتش */
    function officeActive(id) { return officeActiveOf(officeOf(id)); }
    function officeActiveOf(o) {
      return o.status == 'active'
        && (o.plan != 'gift' || (('planExpiresAt' in o) && o.planExpiresAt > request.time));
    }

    /* حد الصور بييجي من الباقة المشتراة (على الدفعة)، والمسودة لحد ٢٠ صورة */
    function imgCap(d) {
      return (('creditBatchId' in d) && d.creditBatchId is string)
        ? batchOf(d.officeId, d.creditBatchId).get('imgs', 20)
        : 20;
    }
    function maxFeatured(plan) { return plan == 'pro' ? 10 : (plan == 'plus' || plan == 'gift') ? 3 : 0; }

    /* ===== رصيد الإعلانات: دفعات لكل شراء، والخصم من أقدم دفعة صالحة ===== */
    function batchRef(officeId, batchId) {
      return /databases/$(database)/documents/offices/$(officeId)/creditBatches/$(batchId);
    }
    function batchOf(officeId, batchId) { return get(batchRef(officeId, batchId)).data; }
    function batchAfter(officeId, batchId) { return getAfter(batchRef(officeId, batchId)).data; }
    /* الدفعة اللي بتتخصم: موجودة، فيها رصيد، لسه صالحة، ومسجّلة على المكتب */
    function creditOk(batchId, b, bAfter) {
      return batchId is string
        && validId(batchId)
        && b.exp > request.time
        && b.n >= 1
        && bAfter.n == b.n - 1
        && bAfter.exp == b.exp;
    }
    /* مدة الباقة محفوظة على الدفعة نفسها — القاعدة بتفرضها على تاريخ الانتهاء */
    function daysOf(officeId, batchId) { return batchOf(officeId, batchId).days; }
    /* تاريخ الانتهاء بيتحسب في المتصفح، فبنسامح ١٢ ساعة فروق ساعة — من غير ما نسمح بزيادة مدة */
    function expiryOk(b, expiresAt) {
      return expiresAt is timestamp
        && expiresAt <= request.time + duration.value(b.get('days', 0), 'd') + duration.value(12, 'h')
        && expiresAt >= request.time + duration.value(b.get('days', 0), 'd') - duration.value(12, 'h');
    }

    /* أرقام المستندات: حروف إنجليزية وأرقام و _ و - بس (مفيش اقتباسات ولا أقواس) */
    function validId(id) { return id.matches('^[A-Za-z0-9_-]+$'); }

    /* حقول العقار المنسوخة من مستند المكتب — لازم تطابقه */
    function matchesOffice() {
      return request.resource.data.officeName == officeOf(uid()).name
        && request.resource.data.officeSlug == officeOf(uid()).slug
        && request.resource.data.officeWhatsapp == officeOf(uid()).whatsapp
        && request.resource.data.officePhone == officeOf(uid()).phone;
    }
    /* العقار اللي بيتحذف/بيترجع — الـid بييجي من المكتب في نفس الـbatch */
    function softPropAfter() {
      return getAfter(/databases/$(database)/documents/properties/$(request.resource.data.lastDeletedId));
    }

    /* كود تفعيل اتحرق في نفس العملية باسم المستخدم ده */
    function codeBurnedHere(c) {
      return c is string
        && c.size() > 0
        && codeOf(c).status == 'active'
        && !('usedBy' in codeOf(c))
        && codeAfter(c).usedBy == uid();
    }

    /* ================= أكواد التفعيل ================= */
    match /codes/{code} {
      /* أي مستخدم مسجّل يقرأ الكود عشان يعرف: غلط ولا مستعمل. مفيش ملاحظات هنا. */
      allow get: if signedIn();
      allow list: if isAdmin();
      allow create, delete: if isAdmin();
      allow update: if isAdmin()
        || (
          signedIn()
          && resource.data.status == 'active'
          && !('usedBy' in resource.data)
          && request.resource.data.status == 'used'
          && request.resource.data.usedBy == uid()
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'usedBy', 'usedAt'])
          /* الكود لازم يكون هو نفسه اللي بيتكتب على مستند المكتب في نفس العملية —
             كده مفيش حد يقدر يحرق كود بكود عارفه من غير ما يسجّل بيه */
          && getAfter(/databases/$(database)/documents/offices/$(uid())).data.get('code', '') == code
        );
    }

    /* ملاحظات المالك على الأكواد — للمالك بس */
    match /codeNotes/{code} {
      allow read, write: if isAdmin();
    }

    match /meta/{docId} {
      allow read, write: if isAdmin();
    }

    /* ================= حجز لينكات المكاتب ================= */
    match /slugs/{slug} {
      allow read: if true;
      /* الحجز لازم يكون مع إنشاء/ترقية المكتب في نفس الـbatch — مفيش لينك من غير مكتب */
      allow create: if signedIn()
        && validId(slug)
        && request.resource.data.uid == request.auth.uid
        && request.resource.data.slug == slug
        && slugAfter(slug).uid == uid()
        && officeAfter(uid()).slug == slug;
      allow update, delete: if false;
    }

    /* ================= الحسابات (مكتب / شركة / فرد) ================= */
    match /offices/{officeId} {
      allow read: if true;

      /* الحقول اللي ما بتتغيّرش في أي تعديل من صاحب المكتب */
      function sameOfficeDoc() {
        return request.resource.data.slug == resource.data.slug
          && request.resource.data.status == resource.data.status
          && request.resource.data.plan == resource.data.plan
          && request.resource.data.type == resource.data.type;
      }

      /* التسجيل: اللينك والمكتب (والكود لو مكتب) في نفس الـbatch */
      allow create: if isOwner(officeId)
        && request.resource.data.keys().hasOnly([
             'name', 'slug', 'phone', 'whatsapp', 'about', 'logo', 'prefix', 'counter',
             'type', 'status', 'plan', 'propCount', 'featuredCount', 'createdAt', 'updatedAt', 'code'
           ])
        && request.resource.data.createdAt == request.time
        && request.resource.data.updatedAt == request.time
        && request.auth.token.email_verified == true
        && request.resource.data.name is string
        && request.resource.data.name.size() > 0
        && request.resource.data.name.size() <= 80
        && request.resource.data.slug is string
        && validId(request.resource.data.slug)
        && request.resource.data.slug.size() >= 3
        && request.resource.data.slug.size() <= 60
        && request.resource.data.propCount == 0
        && request.resource.data.featuredCount == 0
        && request.resource.data.counter == 0
        && !('lastPropId' in request.resource.data)
        && officeAfter(officeId).slug == request.resource.data.slug
        && slugAfter(request.resource.data.slug).uid == uid()
        && (
          (
            request.resource.data.type == 'individual'
            && request.resource.data.status == 'active'
            && request.resource.data.plan == 'personal'
            && !('code' in request.resource.data)
          )
          || (
            isOfficeType(request.resource.data.type)
            && request.resource.data.status == 'pending'
            && request.resource.data.plan == 'basic'
            && codeBurnedHere(request.resource.data.code)
          )
        );

      /* تعديل المكتب: بيانات، أو عدادات في نفس عملية عقار، أو تسجيل دفعة نشر */
      allow update: if isOwner(officeId)
        && sameOfficeDoc()
        && (
          /* بيانات المكتب */
          request.resource.data.diff(resource.data).affectedKeys()
            .hasOnly(['name', 'phone', 'whatsapp', 'about', 'logo', 'updatedAt'])
          /* إنشاء عقار (مسودة أو منشور): propCount و counter +1 */
          || (request.resource.data.diff(resource.data).affectedKeys()
                .hasOnly(['propCount', 'counter', 'lastPropId', 'featuredCount', 'updatedAt'])
              && request.resource.data.propCount == resource.data.propCount + 1
              && request.resource.data.counter == resource.data.counter + 1
              && request.resource.data.lastPropId is string
              && validId(request.resource.data.lastPropId)
              && request.resource.data.get('featuredCount', 0) == resource.data.get('featuredCount', 0))
          /* إنشاء عقار منشور: نفس الزيادة + الدفعة */
          || (request.resource.data.diff(resource.data).affectedKeys()
                .hasOnly(['propCount', 'counter', 'lastPropId', 'featuredCount', 'lastPublishId', 'lastCreditBatchId', 'updatedAt'])
              && request.resource.data.propCount == resource.data.propCount + 1
              && request.resource.data.counter == resource.data.counter + 1
              && request.resource.data.lastPropId is string
              && validId(request.resource.data.lastPropId)
              && request.resource.data.lastPublishId == request.resource.data.lastPropId
              && request.resource.data.get('featuredCount', 0) == resource.data.get('featuredCount', 0)
              && request.resource.data.lastCreditBatchId is string
              && validId(request.resource.data.lastCreditBatchId))
          /* نشر مسودة موجودة أو تجديد: مفيش تغيير في propCount */
          || (request.resource.data.diff(resource.data).affectedKeys()
                .hasOnly(['lastPublishId', 'lastCreditBatchId', 'updatedAt'])
              && request.resource.data.lastPublishId is string
              && validId(request.resource.data.lastPublishId)
              && request.resource.data.lastCreditBatchId is string
              && validId(request.resource.data.lastCreditBatchId))
          /* استرجاع منشور: العدادات +1 + الدفعة */
          || (request.resource.data.diff(resource.data).affectedKeys()
                .hasOnly(['propCount', 'featuredCount', 'lastDeletedId', 'lastPublishId', 'lastCreditBatchId', 'updatedAt'])
              && request.resource.data.lastDeletedId is string
              && validId(request.resource.data.lastDeletedId)
              && request.resource.data.lastPublishId == request.resource.data.lastDeletedId
              && request.resource.data.lastCreditBatchId is string
              && validId(request.resource.data.lastCreditBatchId)
              && request.resource.data.propCount == resource.data.propCount + 1
              && request.resource.data.featuredCount <= maxFeatured(resource.data.plan))
          /* حذف ناعم أو استرجاع كمسودة */
          || (request.resource.data.diff(resource.data).affectedKeys()
                .hasOnly(['propCount', 'featuredCount', 'lastDeletedId', 'updatedAt'])
              && request.resource.data.lastDeletedId is string
              && validId(request.resource.data.lastDeletedId)
              && ((request.resource.data.propCount == resource.data.propCount - 1
                   && request.resource.data.propCount >= 0
                   && request.resource.data.featuredCount <= resource.data.featuredCount)
                || (request.resource.data.propCount == resource.data.propCount + 1
                   && request.resource.data.featuredCount <= maxFeatured(resource.data.plan))))
        );

      /* فرد عايز يبقى مكتب/شركة: كود تفعيل + لينك، في نفس الـbatch */
      allow update: if isOwner(officeId)
        && request.auth.token.email_verified == true
        && resource.data.type == 'individual'
        && isOfficeType(request.resource.data.type)
        && request.resource.data.status == 'pending'
        && request.resource.data.plan == 'basic'
        && request.resource.data.name is string
        && request.resource.data.slug is string
        && validId(request.resource.data.slug)
        && request.resource.data.slug.size() >= 3
        && officeAfter(officeId).slug == request.resource.data.slug
        && slugAfter(request.resource.data.slug).uid == uid()
        && codeBurnedHere(request.resource.data.code);

      /* الأدمن يفعّل/يوقف/يغيّر الباقة */
      allow update: if isAdmin();

      allow delete: if false;
    }

    /* ===== رصيد الإعلانات: دفعات (قراءة للمكتب والأدمن، كتابة للأدمن، خصم للمكتب) ===== */
    match /offices/{officeId}/creditBatches/{batchId} {
      allow read: if isOwner(officeId) || isAdmin();
      allow create, delete: if isAdmin();
      /* المكتب يقدر يخصم ١ بس، من دفعة لسه صالحة، وفي نفس عملية نشر مسجّلة على مستنده */
      allow update: if isOwner(officeId)
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['n'])
        && request.resource.data.n == resource.data.n - 1
        && request.resource.data.n >= 0
        && resource.data.exp > request.time
        && getAfter(/databases/$(database)/documents/offices/$(officeId)).data.lastCreditBatchId == batchId;
    }

    /* ================= العقارات ================= */
    match /properties/{propId} {

      /* قراءة عامة: منشور + المكتب مفعّل + لسه في المدة.
         ملاحظة مهمة: قاعدة القراءة لازم تتطابق مع فلاتر استعلام السوق بالظبط (status + officeStatus)،
         لأن Firebase بيقيّم شرط أي حقل مش موجود في الاستعلام على إنه «فلتر» ويرفض الاستعلام كله.
         فمفيش get() ولا مقارنة تاريخ هنا — الإعلان المنتهي بيتفلتر في الواجهة (market.js). */
      allow read: if (
          resource.data.status == 'published'
          && resource.data.officeStatus == 'active'
        )
        || isOwner(resource.data.officeId)
        || isAdmin();

      function P() { return request.resource.data; }

      function propFields() {
        return ['title', 'desc', 'type', 'purpose', 'gov', 'district', 'country', 'area', 'price',
                'rooms', 'baths', 'images', 'phone', 'whatsapp', 'lat', 'lng', 'officeId', 'officeName',
                'officeSlug', 'officeWhatsapp', 'officePhone', 'officeStatus', 'ownerType', 'ref',
                'featured', 'status', 'views', 'createdAt', 'updatedAt', 'publishedAt', 'expiresAt',
                'pkgDays', 'creditBatchId', 'reserved', 'soldAt'];
      }

      /* الأساس المشترك في الإنشاء: الحقول المسموحة، التوقيت من السيرفر، نسخة المكتب، والعدادات */
      function baseOk(o) {
        return isOwner(P().officeId)
          && validId(propId)
          && P().keys().hasOnly(propFields())
          && P().createdAt == request.time
          && P().updatedAt == request.time
          && P().views == 0
          && P().officeStatus == o.status
          && P().ownerType == o.type
          && P().officeName == o.name
          && P().officeSlug == o.slug
          && P().officeWhatsapp == o.whatsapp
          && P().officePhone == o.phone
          && P().ref == o.get('prefix', 'FR') + '-' + string(o.counter + 101)
          && (
               !P().featured
               || (P().featured == true
                 && o.get('featuredCount', 0) + 1 <= maxFeatured(o.plan))
             );
      }

      /* الحقول اللي ما بتتغيّرش في أي تعديل */
      function frozen() {
        return isOwner(resource.data.officeId)
          && P().officeId == resource.data.officeId
          && P().officeStatus == resource.data.officeStatus
          && P().ownerType == resource.data.ownerType
          && P().createdAt == resource.data.createdAt
          && P().ref == resource.data.ref
          && P().views == resource.data.views
          && P().officeName == resource.data.officeName
          && P().officeSlug == resource.data.officeSlug
          && P().officeWhatsapp == resource.data.officeWhatsapp
          && P().officePhone == resource.data.officePhone;
      }
      /* النشر بخصم دفعة: كل مستند بيتقرأ مرة واحدة وبيتبعت هنا جاهز */
      function pubOk(o, b, bAfter) {
        return officeActiveOf(o)
          && P().publishedAt == request.time
          && P().pkgDays == b.get('days', 0)
          && expiryOk(b, P().expiresAt)
          && creditOk(P().creditBatchId, b, bAfter)
          && P().images.size() <= b.get('imgs', 20);
      }

      /* ===== إنشاء ===== */
      /* مسودة: بلا رصيد وبلا تاريخ انتهاء */
      allow create: if P().status == 'draft'
        && baseOk(officeOf(uid()))
        && !('publishedAt' in P())
        && !('expiresAt' in P())
        && !('creditBatchId' in P())
        && !('pkgDays' in P())
        && P().images.size() <= 20;

      /* منشور: بخصم دفعة، والمدة والتاريخ من السيرفر */
      allow create: if P().status == 'published'
        && baseOk(officeOf(uid()))
        && pubOk(officeOf(uid()), batchOf(uid(), P().creditBatchId), batchAfter(uid(), P().creditBatchId));

      /* ===== تعديل ===== */
      allow update: if isOwner(resource.data.officeId)
        && frozen()
        && (
          /* تعديل عادي أو علامة «محجوز»: الحالة والمدة زي ما هما */
          (P().status == resource.data.status
            && P().get('publishedAt', null) == resource.data.get('publishedAt', null)
            && P().get('expiresAt', null) == resource.data.get('expiresAt', null)
            && P().get('creditBatchId', null) == resource.data.get('creditBatchId', null)
            && P().get('pkgDays', null) == resource.data.get('pkgDays', null)
            && P().images.size() <= imgCap(P()))
          /* حذف ناعم */
          || (P().status == 'deleted'
            && resource.data.status != 'deleted')
          /* استرجاع كمسودة: بلا رصيد */
          || (P().status == 'draft'
            && resource.data.status == 'deleted'
            && P().get('expiresAt', null) == resource.data.get('expiresAt', null))
          /* استرجاع منشور: بخصم رصيد ومدة جديدة */
          || (P().status == 'published'
            && resource.data.status == 'deleted'
            && pubOk(officeOf(resource.data.officeId), batchOf(resource.data.officeId, P().creditBatchId), batchAfter(resource.data.officeId, P().creditBatchId)))
          /* نشر مسودة: بخصم رصيد، والعداد ما بيتغيّرش */
          || (P().status == 'published'
            && resource.data.status == 'draft'
            && pubOk(officeOf(resource.data.officeId), batchOf(resource.data.officeId, P().creditBatchId), batchAfter(resource.data.officeId, P().creditBatchId)))
          /* تجديد إعلان منشور */
          || (P().status == 'published'
            && resource.data.status == 'published'
            && P().publishedAt != resource.data.publishedAt
            && pubOk(officeOf(resource.data.officeId), batchOf(resource.data.officeId, P().creditBatchId), batchAfter(resource.data.officeId, P().creditBatchId)))
          /* مباع: نهائي */
          || (P().status == 'sold'
            && resource.data.status == 'published'
            && P().soldAt == request.time)
          /* منتهي */
          || (P().status == 'expired'
            && resource.data.status == 'published'
            && resource.data.expiresAt <= request.time)
        );

      /* المشاهدات: من أي زائر، على المنشور الظاهر بس، +1 */
      allow update: if !isOwner(resource.data.officeId)
        && resource.data.status == 'published'
        && officeActive(resource.data.officeId)
        && resource.data.expiresAt > request.time
        && P().diff(resource.data).affectedKeys().hasOnly(['views'])
        && P().views == resource.data.views + 1;

      allow delete: if isAdmin();
    }

    match /{document=**} {
      allow read, write: if false;
    }
  }
}
RULES_EOF
wc -c /tmp/rules/firestore.rules
python3 - <<'PY'
import json, os, urllib.request
proj = "farsan-aqar-test"
tok = os.popen("gcloud auth print-access-token").read().strip()
rules = open("/tmp/rules/firestore.rules", encoding="utf-8").read()
print("len:", len(rules))
body = json.dumps({"source": {"files": [{"name": "firestore.rules", "content": rules}]}}).encode()
req = urllib.request.Request(f"https://firebaserules.googleapis.com/v1/projects/{proj}/rulesets",
    data=body, headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
name = json.load(urllib.request.urlopen(req))["name"]
print("ruleset:", name)
b2 = json.dumps({"release": {"name": f"projects/{proj}/releases/cloud.firestore", "rulesetName": name}}).encode()
r2 = urllib.request.Request(f"https://firebaserules.googleapis.com/v1/projects/{proj}/releases/cloud.firestore",
    data=b2, method="PATCH", headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
print("release:", urllib.request.urlopen(r2).status)
PY
echo "== تم نشر v11 =="
