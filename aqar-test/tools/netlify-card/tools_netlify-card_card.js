/* فرسان العقار — كارت العقار اللحظي
   /p/<code> بيرجّع HTML خام فيه وسوم og (للكراولر) وبيحوّل الإنسان لصفحة العقار. */
const PROJECT = 'farsan-aqar-test';
const API_KEY = 'AIzaSyC-4e_CIndUE8tZjSF-Es3fGkEvV0glaQg';
const SITE = 'https://ah890364-cloud.github.io/fursan-realestate-system/aqar-test/';
const FALLBACK_IMG = SITE + 'assets/img/og-default.jpg';
const SITE_NAME = 'فرسان العقار';

const AR = '٠١٢٣٤٥٦٧٨٩';
const arDigits = (s) => String(s).replace(/[0-9]/g, (d) => AR.charAt(+d));
const num = (n) => arDigits(String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));
const money = (n) => num(n);
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const jsStr = (s) => JSON.stringify(String(s)).replace(/</g, '\\u003c');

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
function plain(fields) { const o = {}; for (const k of Object.keys(fields)) o[k] = val(fields[k]); return o; }

async function fetchProp(id) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/properties/${encodeURIComponent(id)}?key=${API_KEY}`;
  const res = await fetch(url);
  if (res.status !== 200) return null;
  const doc = await res.json();
  if (!doc || !doc.fields) return null;
  const p = plain(doc.fields);
  p.id = id;
  if (String(p.status) !== 'published' || String(p.officeStatus) !== 'active') return null;
  if (p.expiresAt) { const t = Date.parse(String(p.expiresAt)); if (!isNaN(t) && t <= Date.now()) return null; }
  return p;
}

function ogImage(images) {
  const first = images && images.length ? images[0] : null;
  const url = first && first.url ? String(first.url) : '';
  if (!url) return FALLBACK_IMG;
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    return url.replace('/upload/', '/upload/f_jpg,q_auto:good,w_1200,h_630,c_fill,g_center/');
  }
  if (/^https:\/\//.test(url)) return url;
  return FALLBACK_IMG;
}

function ogDesc(p) {
  const bits = [money(p.price) + ' جنيه'];
  const place = [p.district, p.gov].filter(Boolean).join('، ');
  if (place) bits.push(place);
  if (p.area) bits.push(num(p.area) + ' م²');
  if (p.rooms) bits.push(num(p.rooms) + ' غرف');
  if (p.baths) bits.push(num(p.baths) + ' حمام');
  if (p.type) bits.push(String(p.type) + (p.purpose ? ' · ' + String(p.purpose) : ''));
  if (p.reserved) bits.push('محجوز');
  return bits.join(' · ');
}

function page({ title, desc, img, selfUrl, appUrl, gone }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} | ${esc(SITE_NAME)}</title>
<meta name="description" content="${esc(desc)}" />
<meta name="robots" content="noindex,follow" />
<link rel="canonical" href="${esc(selfUrl)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="${esc(SITE_NAME)}" />
<meta property="og:url" content="${esc(selfUrl)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:image" content="${esc(img)}" />
<meta property="og:image:secure_url" content="${esc(img)}" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:locale" content="ar_EG" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(desc)}" />
<meta name="twitter:image" content="${esc(img)}" />
<style>
html,body{margin:0;background:#07070b;color:#f3eee2;font-family:Cairo,Tahoma,sans-serif}
.w{max-width:520px;margin:0 auto;padding:18px}
.ph{width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:16px;background:#111}
h1{font-size:19px;line-height:1.6;margin:14px 0 6px}
.p{font-size:22px;font-weight:900;color:#e8c766}
.m{font-size:13px;opacity:.8;margin-top:8px;line-height:1.9}
a.go{display:block;text-align:center;margin-top:18px;padding:14px;border-radius:14px;background:linear-gradient(180deg,#e8c766,#c9a227);color:#141416;font-weight:900;text-decoration:none}
</style>
</head>
<body>
<div class="w">
  ${gone ? '' : `<img class="ph" src="${esc(img)}" alt="${esc(title)}" onerror="this.style.display='none'" />`}
  <h1>${esc(title)}</h1>
  ${gone ? '' : `<div class="p">${esc(desc.split(' · ')[0])}</div>`}
  <div class="m">${esc(desc)}</div>
  <a class="go" href="${esc(appUrl)}">${gone ? 'شوف العقارات المتاحة' : 'افتح العقار في تطبيق ' + esc(SITE_NAME)}</a>
</div>
<script>location.replace(${jsStr(appUrl)});</script>
</body>
</html>`;
}

exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  let raw = q.p || q.code || '';
  if (!raw) {
    const segs = String(event.path || '').split('/').filter(Boolean);
    const last = segs.length ? segs[segs.length - 1] : '';
    if (last && last !== 'card') raw = last;
  }
  const id = String(raw).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const host = (event.headers && (event.headers.host || event.headers.Host)) || 'localhost';
  const selfUrl = `https://${host}/p/${encodeURIComponent(id)}`;
  const appUrl = id ? SITE + 'index.html?p=' + encodeURIComponent(id) : SITE + 'index.html';

  let p = null;
  if (id) { try { p = await fetchProp(id); } catch (e) { p = null; } }

  let body;
  if (p) {
    body = page({
      title: String(p.title || ('عقار ' + (p.type || '') + ' — ' + (p.district || ''))).trim(),
      desc: ogDesc(p),
      img: ogImage(p.images),
      selfUrl, appUrl, gone: false
    });
  } else {
    body = page({
      title: 'العقار ده مش متاح دلوقتي',
      desc: 'شوف باقي العقارات المتاحة على ' + SITE_NAME + '.',
      img: FALLBACK_IMG,
      selfUrl, appUrl, gone: true
    });
  }

  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, max-age=0, must-revalidate',
      'X-Robots-Tag': 'noindex, follow'
    },
    body
  };
};
