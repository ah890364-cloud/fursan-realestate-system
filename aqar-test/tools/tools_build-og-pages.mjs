#!/usr/bin/env node
/* ============================================================================
   build-og-pages.mjs — صفحة ثابتة لكل عقار منشور، فيها وسوم og لواتساب
   ----------------------------------------------------------------------------
   واتساب (وكراولر فيسبوك) مابيشغّلش جافاسكريبت، فالتطبيق نفسه (index.html) بيطلع
   له الكارت العام. السكربت ده بيقرا العقارات المنشورة من Firestore (نفس القراءة
   العامة اللي التطبيق بيعملها) ويكتب ملف HTML صغير لكل عقار في aqar-test/p/.
   الكارت بياخد: صورة العقار + اسمه + سعره + منطقته. والإنسان اللي يفتح اللينك
   بيتحوّل على صفحة العقار الحقيقية في التطبيق.

   بيشتغل من GitHub Actions (workflow: .github/workflows/aqar-og.yml) — من غير
   أي سيرفر ولا أي مفتاح سري: المفتاح المستخدم هو نفس المفتاح العام الموجود في
   index.html.
   ========================================================================== */

import fs from 'node:fs';
import path from 'node:path';

/* ---------- إعدادات (كلها قيم عامة موجودة في التطبيق نفسه) ---------- */
const PROJECT = 'farsan-aqar-test';
const API_KEY = 'AIzaSyC-4e_CIndUE8tZjSF-Es3fGkEvV0glaQg';
const SITE = 'https://ah890364-cloud.github.io/fursan-realestate-system/aqar-test/';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT_DIR = path.join(ROOT, 'p');
const FALLBACK_IMG = SITE + 'assets/img/og-default.jpg';
const LIMIT = 300;

/* ---------- أدوات تنسيق زي التطبيق بالظبط ---------- */
const AR = '٠١٢٣٤٥٦٧٨٩';
function arDigits(s) { return String(s).replace(/[0-9]/g, (d) => AR.charAt(+d)); }
function num(n) {
  const v = Math.round(Number(n) || 0);
  return arDigits(String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));
}
const money = num;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/* JSON جوه <script> */
function jsStr(s) { return JSON.stringify(String(s)).replace(/</g, '\\u003c'); }

/* ---------- Firestore REST (قراءة عامة) ---------- */
function val(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val);
  if ('mapValue' in v) return plain(v.mapValue.fields || {});
  return null;
}
function plain(fields) {
  const o = {};
  for (const k of Object.keys(fields)) o[k] = val(fields[k]);
  return o;
}

async function fetchPublished() {
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'properties' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'published' } } },
            { fieldFilter: { field: { fieldPath: 'officeStatus' }, op: 'EQUAL', value: { stringValue: 'active' } } },
            { fieldFilter: { field: { fieldPath: 'expiresAt' }, op: 'GREATER_THAN', value: { timestampValue: new Date().toISOString() } } },
          ],
        },
      },
      limit: LIMIT,
    },
  };
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:runQuery?key=${API_KEY}`;
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${text.slice(0, 300)}`);
  const rows = JSON.parse(text);
  const out = [];
  for (const r of rows) {
    if (r.error) throw new Error(`Firestore query error: ${r.error.message || JSON.stringify(r.error)}`);
    if (!r.document) continue;
    const id = r.document.name.split('/').pop();
    if (!/^[A-Za-z0-9_-]+$/.test(id)) continue;
    out.push({ id, ...plain(r.document.fields || {}) });
  }
  return out;
}

/* ---------- الصورة: نفس صورة العقار، مقصوصة 1200×630 وJPEG ---------- */
function ogImage(images) {
  const first = Array.isArray(images) ? images[0] : null;
  const url = first && first.url ? String(first.url) : '';
  if (!url) return FALLBACK_IMG;
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    return url.replace('/upload/', '/upload/f_jpg,q_auto:good,w_1200,h_630,c_fill,g_center/');
  }
  if (/^https:\/\//.test(url)) return url;
  return FALLBACK_IMG;
}

/* ---------- وصف الكارت: سعر + منطقة + مساحة + غرف (من غير أي بيانات تواصل) ---------- */
function ogDesc(p) {
  const bits = [];
  bits.push(money(p.price) + ' جنيه');
  const place = [p.district, p.gov].filter(Boolean).join('، ');
  if (place) bits.push(place);
  if (p.area) bits.push(num(p.area) + ' م²');
  if (p.rooms) bits.push(num(p.rooms) + ' غرف');
  if (p.baths) bits.push(num(p.baths) + ' حمام');
  if (p.type) bits.push(String(p.type) + (p.purpose ? ' · ' + String(p.purpose) : ''));
  if (p.reserved) bits.push('محجوز');
  return bits.join(' · ');
}

/* ---------- الصفحة ---------- */
function page(p) {
  const id = p.id;
  const canonical = SITE + 'p/' + id + '.html';
  const appUrl = '../index.html?p=' + encodeURIComponent(id);
  const img = ogImage(p.images);
  const title = String(p.title || ('عقار ' + (p.type || '') + ' — ' + (p.district || ''))).trim();
  const desc = ogDesc(p);
  const ogTitle = title;
  const area = p.area ? num(p.area) + ' م²' : '';

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} — ${esc(money(p.price))} جنيه | فرسان العقار</title>
<meta name="description" content="${esc(desc)}" />
<meta name="robots" content="noindex,follow" />
<link rel="canonical" href="${esc(canonical)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="فرسان العقار" />
<meta property="og:url" content="${esc(canonical)}" />
<meta property="og:title" content="${esc(ogTitle)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:image" content="${esc(img)}" />
<meta property="og:image:secure_url" content="${esc(img)}" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${esc(title)}" />
<meta property="og:locale" content="ar_EG" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(ogTitle)}" />
<meta name="twitter:description" content="${esc(desc)}" />
<meta name="twitter:image" content="${esc(img)}" />
<link rel="icon" type="image/png" sizes="32x32" href="../assets/favicon-32.png" />
<style>
  html,body{margin:0;background:#07070b;color:#f3eee2;font-family:Cairo,Tahoma,sans-serif}
  .w{max-width:520px;margin:0 auto;padding:18px}
  .ph{width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:16px;background:#111}
  h1{font-size:19px;line-height:1.6;margin:14px 0 6px}
  .p{font-size:22px;font-weight:900;color:#e8c766}
  .m{font-size:13px;opacity:.8;margin-top:8px;line-height:1.9}
  a.go{display:block;text-align:center;margin-top:18px;padding:14px;border-radius:14px;
    background:linear-gradient(180deg,#e8c766,#c9a227);color:#141416;font-weight:900;text-decoration:none}
</style>
</head>
<body>
<div class="w">
  <img class="ph" src="${esc(img)}" alt="${esc(title)}" onerror="this.style.display='none'" />
  <h1>${esc(title)}</h1>
  <div class="p">${esc(money(p.price))} <small>جنيه</small></div>
  <div class="m">${esc(desc)}</div>
  <a class="go" href="${esc(appUrl)}">افتح العقار في تطبيق فرسان العقار</a>
</div>
<script>location.replace(${jsStr(appUrl)});</script>
</body>
</html>
`;
}

function gonePage(id) {
  const canonical = SITE + 'p/' + id + '.html';
  const appUrl = '../index.html?p=' + encodeURIComponent(id);
  const title = 'العقار ده مش متاح دلوقتي';
  const desc = 'شوف باقي العقارات المتاحة على فرسان العقار.';
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="aqar-status" content="gone" />
<title>${esc(title)} | فرسان العقار</title>
<meta name="description" content="${esc(desc)}" />
<meta name="robots" content="noindex,follow" />
<link rel="canonical" href="${esc(canonical)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="فرسان العقار" />
<meta property="og:url" content="${esc(canonical)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:image" content="${esc(FALLBACK_IMG)}" />
<meta property="og:image:secure_url" content="${esc(FALLBACK_IMG)}" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:locale" content="ar_EG" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(desc)}" />
<meta name="twitter:image" content="${esc(FALLBACK_IMG)}" />
<style>html,body{margin:0;background:#07070b;color:#f3eee2;font-family:Cairo,Tahoma,sans-serif}
.w{max-width:520px;margin:0 auto;padding:40px 18px;text-align:center}
h1{font-size:20px}
a.go{display:block;text-align:center;margin-top:22px;padding:14px;border-radius:14px;
background:linear-gradient(180deg,#e8c766,#c9a227);color:#141416;font-weight:900;text-decoration:none}</style>
</head>
<body>
<div class="w"><h1>${esc(title)}</h1><p>${esc(desc)}</p>
<a class="go" href="${esc(appUrl)}">شوف العقارات المتاحة</a></div>
<script>location.replace(${jsStr(appUrl)});</script>
</body>
</html>
`;
}

/* ---------- التنفيذ ---------- */
function writeIfChanged(file, content) {
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (old === content) return false;
  fs.writeFileSync(file, content);
  return true;
}

async function main() {
  const list = await fetchPublished();
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const seen = new Set();
  let written = 0, same = 0;

  for (const p of list) {
    seen.add(p.id);
    const changed = writeIfChanged(path.join(OUT_DIR, p.id + '.html'), page(p));
    changed ? written++ : same++;
  }

  /* عقار كان منشور وبقى مش متاح (اتشال/اتحجز نهائي/انتهى): صفحته بتفضل موجودة
     (عشان اللينك القديم اللي اتبعت في واتساب مايبقاش 404) بس بتتغيّر لصفحة
     «مش متاح» — مرة واحدة بس. */
  let gone = 0;
  for (const f of fs.readdirSync(OUT_DIR)) {
    if (!f.endsWith('.html')) continue;
    const id = f.slice(0, -5);
    if (seen.has(id)) continue;
    const file = path.join(OUT_DIR, f);
    const old = fs.readFileSync(file, 'utf8');
    if (old.includes('name="aqar-status" content="gone"')) continue;
    if (writeIfChanged(file, gonePage(id))) gone++;
  }

  console.log(`منشور: ${list.length} | اتكتب: ${written} | زي ما هو: ${same} | بقى مش متاح: ${gone}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
