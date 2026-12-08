'use strict';
// اختبارات تكامل الـAPI على قاعدة اختبار فارغة (تشمل اختبار migrations على قاعدة فارغة).
// تحتاج TEST_DATABASE_URL لقاعدة MySQL فارغة مخصصة للاختبار فقط.

process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-pass-123';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-0123456789abcdef';
process.env.CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || 'demo';
process.env.CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY || 'test-key';
process.env.CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET || 'test-secret';
process.env.NODE_ENV = 'test';
process.env.SEED_DEMO = 'true';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, before, after } = require('node:test');
const assert = require('node:assert');

const silent = { log() {}, error() {}, warn() {} };
const db = require('../server/db');
const { runMigrations } = require('../server/migrate');
const { seedCore, seedDemo } = require('../server/seed');
const { createApp } = require('../server/index');

let server;
let base;
let adminCookie = null;

async function api(pathname, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(base + pathname, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  let data = null;
  const text = await res.text();
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data, headers: res.headers, raw: text };
}

before(async () => {
  const ran = await runMigrations(silent);
  assert.ok(ran.length >= 3, 'يجب أن تطبق migrations على قاعدة فارغة');
  await seedCore(silent);
  const demoSeeded = await seedDemo(silent);
  assert.strictEqual(demoSeeded, true);
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) server.close();
  await db.closePool();
});

test('migrations تعاد بدون إعادة تطبيق (آمنة التكرار)', async () => {
  const ran = await runMigrations(silent);
  assert.strictEqual(ran.length, 0);
  const rows = await db.query('SELECT name FROM _migrations ORDER BY name');
  assert.deepStrictEqual(rows.map((r) => r.name), [
    '001_categories_products.sql', '002_orders.sql', '003_settings_areas.sql',
  ]);
});

test('/health: قاعدة up ومتغيرات true/false فقط دون قيم', async () => {
  const { status, data, raw } = await api('/health');
  assert.strictEqual(status, 200);
  assert.strictEqual(data.db, 'up');
  assert.strictEqual(data.env.DATABASE_URL, true);
  assert.ok(!raw.includes('test-admin-pass'), 'لا تسريب لأي سر');
  assert.ok(!raw.includes('test-secret'), 'لا تسريب لسر Cloudinary');
});

test('الأقسام الخمسة الرئيسية مزروعة', async () => {
  const { status, data } = await api('/api/categories');
  assert.strictEqual(status, 200);
  const names = data.categories.map((c) => c.name_ar);
  assert.deepStrictEqual(names, ['نسائي', 'بناتي', 'ولادي', 'رجالي', 'مواليد']);
});

test('المنتجات التجريبية ظاهرة مع صورة الغلاف ونسبة الخصم', async () => {
  const { status, data } = await api('/api/products');
  assert.strictEqual(status, 200);
  assert.strictEqual(data.total, 12);
  const discounted = data.products.find((p) => p.old_price);
  assert.ok(discounted.discount_percent > 0);
  assert.ok(data.products[0].cover_url);
});

test('الفلاتر والفرز: قسم وبحث وسعر', async () => {
  const r1 = await api('/api/products?category=women');
  assert.ok(r1.data.products.length >= 3);
  const r2 = await api('/api/products?q=جاكيت&sort=price_asc');
  assert.ok(r2.data.products.length >= 2);
  const prices = r2.data.products.map((p) => p.price);
  assert.deepStrictEqual(prices, [...prices].sort((a, b) => a - b));
  const r3 = await api('/api/products?min=10000&max=20000');
  assert.ok(r3.data.products.every((p) => p.price >= 10000 && p.price <= 20000));
});

test('المنتج المخفي لا يظهر للعامة (قائمة ولا صفحة)', async () => {
  await db.query("UPDATE products SET status = 'hidden' WHERE code = 'SH-00003'");
  const list = await api('/api/products?limit=50');
  assert.ok(!list.data.products.some((p) => p.code === 'SH-00003'));
  const page = await api('/api/products/SH-00003');
  assert.strictEqual(page.status, 404);
  await db.query("UPDATE products SET status = 'active' WHERE code = 'SH-00003'");
});

test('المنتج النافد لا يظهر للعامة', async () => {
  await db.query("UPDATE products SET status = 'sold_out' WHERE code = 'SH-00005'");
  const page = await api('/api/products/SH-00005');
  assert.strictEqual(page.status, 404);
  await db.query("UPDATE products SET status = 'active' WHERE code = 'SH-00005'");
});

test('صفحة المنتج: صور وألوان ومتغيرات، والسعر النافد لا يقبل old_price أقل من price لاحقاً', async () => {
  const { status, data } = await api('/api/products/SH-00001');
  assert.strictEqual(status, 200);
  assert.ok(data.product.images.length >= 1);
  assert.ok(data.product.colors.length >= 1);
  assert.ok(data.product.variants.length >= 1);
});

test('طلب بسعر مزوّر: الخادم يتجاهل سعر العميل ويحسب من القاعدة', async () => {
  const prod = await db.query("SELECT id, price FROM products WHERE code = 'SH-00002'");
  const variant = await db.query('SELECT id FROM product_variants WHERE product_id = ? LIMIT 1', [prod[0].id]);
  const { status, data } = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'اختبار', customer_phone: '777123456', area: 'مركز التربة',
      items: [{ product_code: 'SH-00002', variant_id: variant[0].id, quantity: 2, unit_price: 1, price: 1 }],
    },
  });
  assert.strictEqual(status, 201);
  assert.match(data.order_no, /^SH-10\d\d$/);
  assert.strictEqual(data.subtotal, prod[0].price * 2, 'السعر من القاعدة لا من العميل');
  assert.strictEqual(data.delivery_fee, 500, 'رسم منطقة مركز التربة');
  assert.strictEqual(data.total, data.subtotal + 500);
});

test('حقل الفخ المملوء يرفض الطلب', async () => {
  const { status } = await api('/api/orders', {
    method: 'POST',
    body: { website: 'http://spam', customer_name: 'روبوت', customer_phone: '777123456', area: 'x', items: [] },
  });
  assert.strictEqual(status, 400);
});

test('رقم جوال غير صحيح يرفض برسالة عربية', async () => {
  const { status, data } = await api('/api/orders', {
    method: 'POST',
    body: { customer_name: 'اختبار', customer_phone: 'abc', area: 'مركز التربة', items: [] },
  });
  assert.strictEqual(status, 400);
  assert.match(data.error.message, /الجوال/);
});

test('كمية أكبر من المخزون ترفض 409', async () => {
  const prod = await db.query("SELECT id FROM products WHERE code = 'SH-00010'");
  await db.query('UPDATE product_variants SET quantity = 1 WHERE product_id = ?', [prod[0].id]);
  const variant = await db.query('SELECT id FROM product_variants WHERE product_id = ? LIMIT 1', [prod[0].id]);
  const { status, data } = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'اختبار', customer_phone: '777123456', area: 'مركز التربة',
      items: [{ product_code: 'SH-00010', variant_id: variant[0].id, quantity: 2 }],
    },
  });
  assert.strictEqual(status, 409);
  assert.strictEqual(data.error.code, 'OUT_OF_STOCK');
  await db.query('UPDATE product_variants SET quantity = 3 WHERE product_id = ?', [prod[0].id]);
});

test('دخول المالك: خطأ ثم صواب، وكوكي الجلسة تفتح النقاط المحمية', async () => {
  const bad = await api('/api/admin/login', { method: 'POST', body: { password: 'wrong-password' } });
  assert.strictEqual(bad.status, 401);
  assert.match(bad.data.error.message, /كلمة السر غير صحيحة/);

  const noAuth = await api('/api/admin/products');
  assert.strictEqual(noAuth.status, 401);

  const good = await api('/api/admin/login', { method: 'POST', body: { password: 'test-admin-pass-123' } });
  assert.strictEqual(good.status, 200);
  const setCookie = good.headers.get('set-cookie');
  assert.ok(setCookie.includes('HttpOnly'));
  adminCookie = setCookie.split(';')[0];

  const ok = await api('/api/admin/products', { cookie: adminCookie });
  assert.strictEqual(ok.status, 200);
  assert.ok(ok.data.products.length >= 12);
});

test('توقيع رفع Cloudinary: يعيد التوقيع دون تسريب السر', async () => {
  const { status, data, raw } = await api('/api/admin/upload-signature', { method: 'POST', cookie: adminCookie });
  assert.strictEqual(status, 200);
  assert.ok(data.signature && data.timestamp && data.api_key && data.cloud_name);
  assert.strictEqual(data.folder, 'shein-store');
  assert.ok(!raw.includes('test-secret'));
});

test('old_price أقل من price يُرفض عند الإنشاء', async () => {
  const cats = await db.query("SELECT id FROM categories WHERE slug = 'women'");
  const { status, data } = await api('/api/admin/products', {
    method: 'POST', cookie: adminCookie,
    body: {
      name: 'منتج اختبار', category_id: cats[0].id, price: 1000, old_price: 500,
      variants: [{ size_label: 'مقاس واحد', quantity: 1 }],
      images: [{ url: 'https://placehold.co/600x800', public_id: 'ph' }],
    },
  });
  assert.strictEqual(status, 400);
  assert.match(data.error.message, /قبل الخصم/);
});

test('تأكيد الطلب يخصم الكمية ونفادها يجعل المنتج نافداً، والإلغاء يعيدها', async () => {
  // منتج جديد بكمية 2
  const cats = await db.query("SELECT id FROM categories WHERE slug = 'men'");
  const created = await api('/api/admin/products', {
    method: 'POST', cookie: adminCookie,
    body: {
      name: 'منتج المخزون', category_id: cats[0].id, price: 3000,
      variants: [{ size_label: 'مقاس واحد', quantity: 2 }],
      images: [{ url: 'https://placehold.co/600x800', public_id: 'ph' }],
    },
  });
  assert.strictEqual(created.status, 201);
  const code = created.data.code;
  const variant = await db.query('SELECT id FROM product_variants WHERE product_id = ?', [created.data.id]);

  const order = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'اختبار', customer_phone: '777123456', area: 'القحفة',
      items: [{ product_code: code, variant_id: variant[0].id, quantity: 2 }],
    },
  });
  assert.strictEqual(order.status, 201);
  assert.strictEqual(order.data.delivery_fee, 700, 'رسم منطقة القحفة');
  const orderRow = await db.query('SELECT id FROM orders WHERE order_no = ?', [order.data.order_no]);

  const conf = await api(`/api/admin/orders/${orderRow[0].id}`, { method: 'PATCH', cookie: adminCookie, body: { status: 'confirmed' } });
  assert.strictEqual(conf.status, 200);
  let v = await db.query('SELECT quantity FROM product_variants WHERE id = ?', [variant[0].id]);
  assert.strictEqual(v[0].quantity, 0, 'خصم الكمية عند التأكيد');
  let p = await db.query('SELECT status FROM products WHERE id = ?', [created.data.id]);
  assert.strictEqual(p[0].status, 'sold_out', 'صفر لكل المتغيرات = نفد تلقائياً');
  const pub = await api(`/api/products/${code}`);
  assert.strictEqual(pub.status, 404, 'النافد لا يظهر للعامة');

  const cancel = await api(`/api/admin/orders/${orderRow[0].id}`, { method: 'PATCH', cookie: adminCookie, body: { status: 'cancelled' } });
  assert.strictEqual(cancel.status, 200);
  v = await db.query('SELECT quantity FROM product_variants WHERE id = ?', [variant[0].id]);
  assert.strictEqual(v[0].quantity, 2, 'الإلغاء يعيد الكمية');
  p = await db.query('SELECT status FROM products WHERE id = ?', [created.data.id]);
  assert.strictEqual(p[0].status, 'active', 'عودة الكمية تعيد المنتج نشطاً');

  // انتقال غير مسموح
  const bad = await api(`/api/admin/orders/${orderRow[0].id}`, { method: 'PATCH', cookie: adminCookie, body: { status: 'delivered' } });
  assert.strictEqual(bad.status, 409);
});

test('تحديث الإعدادات ينعكس على العامة', async () => {
  const upd = await api('/api/admin/settings', { method: 'PUT', cookie: adminCookie, body: { announcement_text: 'توصيل مجاني هذا الأسبوع', whatsapp_number: '777000111' } });
  assert.strictEqual(upd.status, 200);
  const pub = await api('/api/settings');
  assert.strictEqual(pub.data.settings.announcement_text, 'توصيل مجاني هذا الأسبوع');
  assert.strictEqual(pub.data.settings.whatsapp_number, '777000111');
});

test('التوصيل المجاني فوق الحد', async () => {
  await api('/api/admin/settings', { method: 'PUT', cookie: adminCookie, body: { free_delivery_threshold: 10000 } });
  const prod = await db.query("SELECT id FROM products WHERE code = 'SH-00008'");
  const variant = await db.query('SELECT id FROM product_variants WHERE product_id = ? LIMIT 1', [prod[0].id]);
  const { data } = await api('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'اختبار', customer_phone: '777123456', area: 'مركز التربة',
      items: [{ product_code: 'SH-00008', variant_id: variant[0].id, quantity: 1 }],
    },
  });
  assert.strictEqual(data.delivery_fee, 0, 'فوق الحد = توصيل مجاني');
  await api('/api/admin/settings', { method: 'PUT', cookie: adminCookie, body: { free_delivery_threshold: 0 } });
});

test('التصدير الاحتياطي يشمل كل الجداول', async () => {
  const { status, data } = await api('/api/admin/export', { cookie: adminCookie });
  assert.strictEqual(status, 200);
  for (const t of ['categories', 'products', 'product_images', 'product_colors', 'product_variants', 'orders', 'settings', 'delivery_areas']) {
    assert.ok(Array.isArray(data.tables[t]), t);
  }
});

test('5 محاولات دخول فاشلة تغلق 15 دقيقة', async () => {
  for (let i = 0; i < 5; i++) {
    const r = await api('/api/admin/login', { method: 'POST', body: { password: `wrong-${i}` } });
    assert.strictEqual(r.status, 401);
  }
  const locked = await api('/api/admin/login', { method: 'POST', body: { password: 'test-admin-pass-123' } });
  assert.strictEqual(locked.status, 429);
});
