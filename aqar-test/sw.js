/* Service Worker — فورسان العقارات (بيتبني بـBUILD_ID جديد كل مرة) */
/* v16: لازم يكون أكبر من آخر بناء منشور (1630). لو النشر اتأخر، حط وقت النشر الفعلي. */
var BUILD = "20270101-1800";
var CACHE = "fursan-aqar-" + BUILD;
var CORE = ["./index.html", "./login.html", "./office.html", "./admin.html"];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      /* كل صفحة لوحدها: لو واحدة ناقصة متوقفش الباقي */
      return Promise.all(CORE.map(function (u) {
        return c.add(u).catch(function () {});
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
    /* صفحات وسكربتات: الشبكة الأول، والكاش بديل وقت الأوفلاين */
    e.respondWith(
      fetch(req).then(function (res) {
        var cp = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, cp); });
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
          caches.open(CACHE).then(function (c) { c.put(req, cp); });
          return res;
        });
      })
    );
  }
});
