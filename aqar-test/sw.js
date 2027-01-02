/* Service Worker — فورسان العقارات (بيتبني بـBUILD_ID جديد كل مرة) */
/* v17: الصفحات network-first + الكاش بيتكتب بـ?v=BUILD عشان كاش GitHub Pages القديم مايتخزنش */
/* ⚠️ كل نشر لازم يكبّر BUILD ده (وقت النشر المحلي) — أكبر من آخر بناء منشور. */
var BUILD = "20270102-1330";
var CACHE = "fursan-aqar-" + BUILD;
var CORE = ["./index.html", "./login.html", "./office.html", "./admin.html", "./demo.html"];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      /* كل صفحة لوحدها: لو واحدة ناقصة متوقفش الباقي.
         ?v=BUILD بيكسر كاش GitHub Pages/CDN وقت التركيب — من غيره بيتخزن ملف قديم. */
      return Promise.all(CORE.map(function (u) {
        return c.add(u + "?v=" + BUILD).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf("fursan-aqar-") === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  var isDoc = req.mode === "navigate" || /\.(html|js|json|webmanifest)$/.test(url.pathname);
  if (isDoc) {
    /* صفحات وسكربتات: الشبكة الأول دايمًا (وcache:"reload" عشان كاش المتصفح مايرجعش نسخة قديمة)،
       والكاش بديل وقت الأوفلاين بس */
    e.respondWith(
      fetch(new Request(req.url, { cache: "reload", credentials: "same-origin" })).then(function (res) {
        if (res && res.ok) {
          var cp = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, cp); }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (r) {
          return r || caches.match("./index.html");
        });
      })
    );
  } else {
    /* صور وخطوط: الكاش الأول */
    e.respondWith(
      caches.match(req).then(function (r) {
        if (r) return r;
        return fetch(req).then(function (res) {
          var cp = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, cp); }).catch(function () {});
          return res;
        });
      })
    );
  }
});
