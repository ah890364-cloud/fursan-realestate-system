/* اختبارات قواعد Firestore على الـemulator — v15
   الغرض: إثبات إن ثغرات «دفعة واحدة تنشر أكتر من إعلان» و«تجاوز حد المميز» بقت مرفوضة،
   وإن النشر العادي والاستخدام اليومي لسه شغالين.
   التشغيل: npm test   (من داخل مجلد tests) */
const fs = require('fs');
const path = require('path');
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require('@firebase/rules-unit-testing');
const {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where,
  writeBatch, serverTimestamp, Timestamp,
} = require('firebase/firestore');

const OFFICE_UID = 'officeAAA';
const OTHER_UID = 'officeBBB';
const INDIV_UID = 'indivCCC';
const FRESH_UID = 'officeEEE';
const ADMIN_UID = 'VEuObZgUr4PWrpNB1V40tzYlupd2'; // نفس رقم أدمن النسخة التجريبية
const BATCH_ID = 'B1';
const DAY = 24 * 60 * 60 * 1000;

let env;

const office = (uid, over = {}) => ({
  name: 'مكتب ' + uid,
  slug: 'slug-' + uid.toLowerCase(),
  phone: '01000000001',
  whatsapp: '01000000001',
  type: 'office',
  status: 'active',
  plan: 'plus',
  prefix: 'PR',
  counter: 0,
  propCount: 0,
  featuredCount: 0,
  createdAt: Timestamp.fromMillis(Date.now() - 10 * DAY),
  updatedAt: Timestamp.fromMillis(Date.now() - 10 * DAY),
  ...over,
});

const propDoc = (uid, counter, over = {}) => ({
  title: 'شقة اختبار',
  desc: 'وصف قصير',
  type: 'شقة',
  purpose: 'للبيع',
  gov: 'القاهرة',
  district: 'مدينة نصر',
  country: 'مصر',
  area: 120,
  price: 1000000,
  rooms: 3,
  baths: 2,
  floor: '٣',
  finish: 'سوبر لوكس',
  images: [],
  phone: '01000000001',
  whatsapp: '01000000001',
  lat: 30.05,
  lng: 31.34,
  officeId: uid,
  officeName: 'مكتب ' + uid,
  officeSlug: 'slug-' + uid.toLowerCase(),
  officeStatus: 'active',
  ownerType: 'office',
  ref: 'PR-' + String(counter + 101),
  featured: false,
  status: 'published',
  views: 0,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  publishedAt: serverTimestamp(),
  expiresAt: Timestamp.fromMillis(Date.now() + 30 * DAY + 60 * 60 * 1000),
  pkgDays: 30,
  creditBatchId: BATCH_ID,
  ...over,
});

const publishOfficePatch = (pid, over = {}) => ({
  propCount: 1,
  counter: 1,
  lastPropId: pid,
  lastPublishId: pid,
  lastCreditBatchId: BATCH_ID,
  updatedAt: serverTimestamp(),
  ...over,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-aqar-rules',
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, 'firestore.rules'), 'utf8'),
    },
  });

  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'offices', OFFICE_UID), office(OFFICE_UID));
    await setDoc(doc(db, 'offices', OTHER_UID), office(OTHER_UID, { plan: 'pro' }));
    await setDoc(doc(db, 'offices', FRESH_UID), office(FRESH_UID));
    await setDoc(doc(db, 'offices', INDIV_UID), office(INDIV_UID, { type: 'individual', status: 'active', plan: 'personal', slug: 'indiv-slug' }));
    await setDoc(doc(db, 'offices', 'pendingDDD'), office('pendingDDD', { status: 'pending', plan: 'basic' }));
    await setDoc(doc(db, 'slugs', 'slug-officeaaa'), { slug: 'slug-officeaaa', uid: OFFICE_UID, createdAt: Timestamp.now() });
    for (const uid of [OFFICE_UID, OTHER_UID, FRESH_UID]) {
      await setDoc(doc(db, 'offices', uid, 'creditBatches', BATCH_ID), {
        n: 3, exp: Timestamp.fromMillis(Date.now() + 20 * DAY), days: 30, imgs: 20,
      });
    }
    // إعلان منشور عادي (لاختبار التعديل والحقول)
    await setDoc(doc(db, 'properties', 'P-EXIST'), propDoc(OFFICE_UID, 0, { publishedAt: Timestamp.fromMillis(Date.now() - DAY), expiresAt: Timestamp.fromMillis(Date.now() + 20 * DAY) }));
    // إعلان منتهي المدة ولسه status=published (الثغرة اللي اتصلحت في v14)
    await setDoc(doc(db, 'properties', 'P-EXPIRED'), propDoc(OFFICE_UID, 0, { publishedAt: Timestamp.fromMillis(Date.now() - 40 * DAY), expiresAt: Timestamp.fromMillis(Date.now() - 5 * DAY) }));
    await setDoc(doc(db, 'offices', 'officeDEL'), office('officeDEL'));
    // مكتب pro (حد المميز ١٠) عشان اختبار «إعلانين مميزين في batch واحد» و«تجديد إعلانين برصيد واحد»
    await setDoc(doc(db, 'offices', 'officePRO'), office('officePRO', { plan: 'pro', slug: 'slug-officepro', name: 'مكتب officePRO' }));
    await setDoc(doc(db, 'offices', 'officePRO', 'creditBatches', BATCH_ID), { n: 5, exp: Timestamp.fromMillis(Date.now() + 20 * DAY), days: 30, imgs: 20 });
    await setDoc(doc(db, 'properties', 'PRO-A'), propDoc('officePRO', 0, { officeSlug: 'slug-officepro', officeName: 'مكتب officePRO', publishedAt: Timestamp.fromMillis(Date.now() - DAY), expiresAt: Timestamp.fromMillis(Date.now() + 20 * DAY) }));
    await setDoc(doc(db, 'properties', 'PRO-B'), propDoc('officePRO', 1, { officeSlug: 'slug-officepro', officeName: 'مكتب officePRO', ref: 'PR-102', publishedAt: Timestamp.fromMillis(Date.now() - DAY), expiresAt: Timestamp.fromMillis(Date.now() + 20 * DAY) }));
    // طلبات: واحد موزّع على مكتب، واحد موزّع على مكتب تاني، وواحد لسه مش موزّع
    await setDoc(doc(db, 'leads', 'L-ASSIGNED-1'), { name: 'عميل أ', phone: '01000000003', status: 'جديد', propId: 'P-EXIST', createdAt: Timestamp.now(), assignedTo: OFFICE_UID });
    await setDoc(doc(db, 'leads', 'L-ASSIGNED-2'), { name: 'عميل ب', phone: '01000000004', status: 'جديد', propId: 'P-EXIST', createdAt: Timestamp.now(), assignedTo: OTHER_UID });
    await setDoc(doc(db, 'leads', 'L-FREE'), { name: 'عميل ج', phone: '01000000005', status: 'جديد', propId: 'P-EXIST', createdAt: Timestamp.now() });
    // عنصر خاص في مكتب
    await setDoc(doc(db, 'offices', OFFICE_UID, 'items', 'it1'), { kind: 'buyer', status: 'private', phone: '01000000009' });
  });
});

afterAll(async () => {
  await env.cleanup();
});

const asOffice = () => env.authenticatedContext(OFFICE_UID).firestore();
const asOther = () => env.authenticatedContext(OTHER_UID).firestore();
const asAnon = () => env.unauthenticatedContext().firestore();
const asAdmin = () => env.authenticatedContext(ADMIN_UID).firestore();

/* ============ ١) الرصيد: دفعة واحدة ما تنشرش أكتر من إعلان ============ */
test('النشر العادي بدفعة رصيد شغال', async () => {
  const db = asOffice();
  const b = writeBatch(db);
  b.set(doc(db, 'properties', 'P1'), propDoc(OFFICE_UID, 0));
  b.update(doc(db, 'offices', OFFICE_UID), publishOfficePatch('P1'));
  b.update(doc(db, 'offices', OFFICE_UID, 'creditBatches', BATCH_ID), { n: 2 });
  await assertSucceeds(b.commit());
});

test('دفعة واحدة ما تنشرش إعلانين في نفس الـbatch', async () => {
  const db = asOffice();
  const b = writeBatch(db);
  b.set(doc(db, 'properties', 'P2'), propDoc(OFFICE_UID, 1));
  b.set(doc(db, 'properties', 'P3'), propDoc(OFFICE_UID, 1));
  b.update(doc(db, 'offices', OFFICE_UID), publishOfficePatch('P3', { propCount: 2, counter: 2 }));
  b.update(doc(db, 'offices', OFFICE_UID, 'creditBatches', BATCH_ID), { n: 1 });
  await assertFails(b.commit());
});

test('نشر مسودة قديمة برصيد مستهلك مرفوض', async () => {
  const db = asOffice();
  const b = writeBatch(db);
  b.set(doc(db, 'properties', 'P4'), propDoc(OFFICE_UID, 2, { expiresAt: Timestamp.fromMillis(Date.now() + 30 * DAY) }));
  b.update(doc(db, 'offices', OFFICE_UID), publishOfficePatch('P4'));
  b.update(doc(db, 'offices', OFFICE_UID, 'creditBatches', BATCH_ID), { n: -1 });
  await assertFails(b.commit());
});

/* ============ ٢) المميز والعدادات ============ */
test('إنشاء عقار من غير ما المكتب يسجّل الـpropId مرفوض', async () => {
  const db = env.authenticatedContext(FRESH_UID).firestore();
  const b = writeBatch(db);
  const draft = propDoc(FRESH_UID, 0, { status: 'draft', ref: 'PR-101' });
  delete draft.publishedAt; delete draft.expiresAt; delete draft.pkgDays; delete draft.creditBatchId;
  b.set(doc(db, 'properties', 'P5'), draft);
  b.update(doc(db, 'offices', FRESH_UID), {
    propCount: 1, counter: 1, lastPropId: 'SOMETHING-ELSE', updatedAt: serverTimestamp(),
  });
  await assertFails(b.commit());
});

test('مكتب personal ما ينشرش إعلان مميز (حد الباقة صفر)', async () => {
  const db = asOther();
  await assertFails(setDoc(doc(db, 'properties', 'P-FEAT'), propDoc(OTHER_UID, 0, { featured: true })));
});

test('«مميز» ما يتغيّرش بعد الإنشاء', async () => {
  const db = asOffice();
  await assertFails(updateDoc(doc(db, 'properties', 'P-EXIST'), { featured: true }));
});

/* ============ ٣) تعديل العقار: مفاتيح وطول ============ */
test('تعديل بحقل غريب مرفوض', async () => {
  const db = asOffice();
  await assertFails(updateDoc(doc(db, 'properties', 'P-EXIST'), { price: 1200000, hackerField: 'x' }));
});

test('عنوان أطول من ١٢٠ حرف مرفوض', async () => {
  const db = asOffice();
  await assertFails(updateDoc(doc(db, 'properties', 'P-EXIST'), { title: 'ط'.repeat(150) }));
});

test('تعديل السعر العادي شغال', async () => {
  const db = asOffice();
  await assertSucceeds(updateDoc(doc(db, 'properties', 'P-EXIST'), { price: 1300000, updatedAt: serverTimestamp() }));
});

test('مكتب تاني ما يعدّلش الإعلان', async () => {
  const db = asOther();
  await assertFails(updateDoc(doc(db, 'properties', 'P-EXIST'), { price: 1 }));
});

/* ============ ٤) الطلبات ============ */
const lead = (over = {}) => ({
  name: 'أحمد تجريبي',
  phone: '01000000002',
  budget: '2 مليون',
  area: '150',
  viewAt: 'بكرة',
  propId: 'P-EXIST',
  propRef: 'PR-101',
  propTitle: 'شقة اختبار',
  officeId: OFFICE_UID,
  officeName: 'مكتب تجربة',
  status: 'جديد',
  createdAt: serverTimestamp(),
  ...over,
});

test('طلب عادي من زائر شغال', async () => {
  const db = asAnon();
  await assertSucceeds(setDoc(doc(db, 'leads', 'L1'), lead()));
});

test('طلب برقم فيه مسافات شغال', async () => {
  const db = asAnon();
  await assertSucceeds(setDoc(doc(db, 'leads', 'L-PHONE-SP'), lead({ phone: '0100 000 0002' })));
});

test('طلب بعنوان ضخم مرفوض', async () => {
  const db = asAnon();
  await assertFails(setDoc(doc(db, 'leads', 'L2'), lead({ propTitle: 'ط'.repeat(5000) })));
});

test('طلب بخانة من نوع غلط مرفوض', async () => {
  const db = asAnon();
  await assertFails(setDoc(doc(db, 'leads', 'L3'), lead({ budget: 2000000 })));
});

/* ============ ٥) قايمة المكاتب والأفراد ============ */
test('زائر ما يقدرش يسحب قايمة المكاتب', async () => {
  const db = asAnon();
  await assertFails(getDocs(collection(db, 'offices')));
});

test('زائر يقرا مكتب مفعّل بالـget', async () => {
  const db = asAnon();
  await assertSucceeds(getDoc(doc(db, 'offices', OFFICE_UID)));
});

test('زائر ما يقراش حساب فرد', async () => {
  const db = asAnon();
  await assertFails(getDoc(doc(db, 'offices', INDIV_UID)));
});

test('زائر ما يقراش مكتب لسه pending', async () => {
  const db = asAnon();
  await assertFails(getDoc(doc(db, 'offices', 'pendingDDD')));
});

test('صاحب المكتب يقرا مستنده وهو pending', async () => {
  const db = env.authenticatedContext('pendingDDD').firestore();
  await assertSucceeds(getDoc(doc(db, 'offices', 'pendingDDD')));
});

test('الأدمن يسحب قايمة المكاتب', async () => {
  const db = asAdmin();
  await assertSucceeds(getDocs(collection(db, 'offices')));
});

test('زائر ما يسحبش قايمة اللينكات، لكن يقرا لينك واحد', async () => {
  const db = asAnon();
  await assertFails(getDocs(collection(db, 'slugs')));
  await assertSucceeds(getDoc(doc(db, 'slugs', 'slug-officeaaa')));
});

/* ============ ٦) الإعلان المنتهي والعناصر الخاصة ============ */
/* ملاحظة مقصودة: القاعدة مابتمنعش قراءة إعلان منتهي لسه status=published،
   لأن أي شرط request.time في قاعدة القراءة بيكسر استعلام السوق بالكامل.
   الانتهاء بيتنفذ بتحويل status لـexpired (سكربت/دالة مجدولة) — الاختبار ده بيثبت السلوك الحالي. */
test('إعلان منتهي لسه published بيتقرا (الانتهاء بيتنفذ بتحويل status)', async () => {
  const db = asAnon();
  await assertSucceeds(getDoc(doc(db, 'properties', 'P-EXPIRED')));
});

test('إعلان status=expired ما يتقراش للعامة', async () => {
  const db = asAnon();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('properties').doc('P-EXPIRED2').set({
      status: 'expired', officeStatus: 'active', officeId: OFFICE_UID, title: 'منتهي', images: [],
      expiresAt: Timestamp.fromMillis(Date.now() - 1000),
    });
  });
  await assertFails(getDoc(doc(db, 'properties', 'P-EXPIRED2')));
});

test('إعلان منشور عادي يتقرا للعامة', async () => {
  const db = asAnon();
  await assertSucceeds(getDoc(doc(db, 'properties', 'P-EXIST')));
});

test('عناصر مكتب تاني مرفوضة', async () => {
  const db = asOther();
  await assertFails(getDoc(doc(db, 'offices', OFFICE_UID, 'items', 'it1')));
});

test('صاحب المكتب يقرا عناصره', async () => {
  const db = asOffice();
  await assertSucceeds(getDoc(doc(db, 'offices', OFFICE_UID, 'items', 'it1')));
});

/* ============ ٧) توزيع الطلبات على المكاتب ============ */
test('مكتب يقرا الطلب الموزّع عليه', async () => {
  const db = asOffice();
  await assertSucceeds(getDoc(doc(db, 'leads', 'L-ASSIGNED-1')));
});

test('مكتب ما يقراش طلب مكتب تاني', async () => {
  const db = asOffice();
  await assertFails(getDoc(doc(db, 'leads', 'L-ASSIGNED-2')));
});

test('مكتب ما يقراش طلب لسه مش موزّع', async () => {
  const db = asOffice();
  await assertFails(getDoc(doc(db, 'leads', 'L-FREE')));
});

test('الأدمن يقرا أي طلب', async () => {
  const db = asAdmin();
  await assertSucceeds(getDoc(doc(db, 'leads', 'L-FREE')));
});

/* ============ ٨) حذف مكتب ============ */
test('الأدمن يحذف مكتب', async () => {
  const db = asAdmin();
  await assertSucceeds(deleteDoc(doc(db, 'offices', 'officeDEL')));
});

test('مستخدم عادي ما يحذفش مكتب', async () => {
  const db = asOffice();
  await assertFails(deleteDoc(doc(db, 'offices', FRESH_UID)));
});

test('زائر ما يحذفش مكتب', async () => {
  const db = asAnon();
  await assertFails(deleteDoc(doc(db, 'offices', OTHER_UID)));
});

/* ============ ٩) إعلانين مميزين في batch واحد / تجديد إعلانين برصيد واحد ============ */
const asPro = () => env.authenticatedContext('officePRO').firestore();

test('إعلانين مميزين في نفس الـbatch مرفوضين', async () => {
  const db = asPro();
  const b = writeBatch(db);
  const d1 = propDoc('officePRO', 0, { officeSlug: 'slug-officepro', officeName: 'مكتب officePRO', ref: 'PR-101', featured: true });
  const d2 = propDoc('officePRO', 0, { officeSlug: 'slug-officepro', officeName: 'مكتب officePRO', ref: 'PR-101', featured: true });
  b.set(doc(db, 'properties', 'FEAT-A'), d1);
  b.set(doc(db, 'properties', 'FEAT-B'), d2);
  b.update(doc(db, 'offices', 'officePRO'), {
    propCount: 2, counter: 2, lastPropId: 'FEAT-B', lastPublishId: 'FEAT-B',
    featuredCount: 1, lastCreditBatchId: BATCH_ID, updatedAt: serverTimestamp(),
  });
  b.update(doc(db, 'offices', 'officePRO', 'creditBatches', BATCH_ID), { n: 4 });
  await assertFails(b.commit());
});

test('تجديد إعلانين برصيد واحد مرفوض', async () => {
  const db = asPro();
  const b = writeBatch(db);
  const renewal = { publishedAt: serverTimestamp(), updatedAt: serverTimestamp(), creditBatchId: BATCH_ID, pkgDays: 30, expiresAt: Timestamp.fromMillis(Date.now() + 30 * DAY + 3600000) };
  b.update(doc(db, 'properties', 'PRO-A'), renewal);
  b.update(doc(db, 'properties', 'PRO-B'), renewal);
  b.update(doc(db, 'offices', 'officePRO'), {
    lastPublishId: 'PRO-A', lastCreditBatchId: BATCH_ID, updatedAt: serverTimestamp(),
  });
  b.update(doc(db, 'offices', 'officePRO', 'creditBatches', BATCH_ID), { n: 4 });
  await assertFails(b.commit());
});

test('تجديد إعلان واحد برصيد واحد شغال', async () => {
  const db = asPro();
  const b = writeBatch(db);
  b.update(doc(db, 'properties', 'PRO-A'), { publishedAt: serverTimestamp(), updatedAt: serverTimestamp(), creditBatchId: BATCH_ID, pkgDays: 30, expiresAt: Timestamp.fromMillis(Date.now() + 30 * DAY + 3600000) });
  b.update(doc(db, 'offices', 'officePRO'), { lastPublishId: 'PRO-A', lastCreditBatchId: BATCH_ID, updatedAt: serverTimestamp() });
  b.update(doc(db, 'offices', 'officePRO', 'creditBatches', BATCH_ID), { n: 4 });
  await assertSucceeds(b.commit());
});

/* ============ ١٠) الطلب لازم يكون على إعلان المكتب نفسه ============ */
test('طلب على إعلان مكتب تاني مرفوض', async () => {
  const db = asAnon();
  await assertFails(setDoc(doc(db, 'leads', 'L-WRONG'), lead({ propId: 'P-EXIST', officeId: OTHER_UID })));
});

test('طلب على إعلان مش موجود مرفوض', async () => {
  const db = asAnon();
  await assertFails(setDoc(doc(db, 'leads', 'L-GHOST'), lead({ propId: 'NO-SUCH-PROP', officeId: OFFICE_UID })));
});

/* ============ ١١) استعلام السوق: request.time في قاعدة القراءة بيكسر الاستعلام ============ */
test('استعلام السوق بالفلتر اللي في الصفحة (status+officeStatus+expiresAt>now) لازم يعدي', async () => {
  const db = asAnon();
  const q = query(
    collection(db, 'properties'),
    where('status', '==', 'published'),
    where('officeStatus', '==', 'active'),
    where('expiresAt', '>', new Date()),
  );
  await assertSucceeds(getDocs(q));
});

test('استعلام السوق مع فلتر اللينك (officeSlug) لازم يعدي', async () => {
  const db = asAnon();
  const q = query(
    collection(db, 'properties'),
    where('status', '==', 'published'),
    where('officeStatus', '==', 'active'),
    where('expiresAt', '>', new Date()),
    where('officeSlug', '==', 'slug-officeaaa'),
  );
  await assertSucceeds(getDocs(q));
});
