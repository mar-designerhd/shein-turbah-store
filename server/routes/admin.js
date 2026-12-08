'use strict';
// نقاط المالك (كلها خلف requireAdmin): منتجات، توقيع رفع، طلبات، إعدادات،
// أقسام، مناطق توصيل، وتصدير نسخة احتياطية JSON.

const express = require('express');
const { query, withTransaction } = require('../db');
const { requireAdmin, loginHandler, logoutHandler } = require('../auth');
const { buildUploadSignature } = require('../cloudinary');
const { ValidationError, str, int, oneOf } = require('../validate');

const router = express.Router();

router.post('/login', loginHandler);
router.post('/logout', logoutHandler);
router.use(requireAdmin);

const PRODUCT_STATUSES = ['active', 'hidden', 'sold_out'];
const ORDER_STATUSES = ['new', 'confirmed', 'delivered', 'cancelled'];

function asyncH(fn) {
  return (req, res, next) => fn(req, res, next).catch(next);
}

// ---------- المنتجات ----------

function validateProductBody(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.name !== undefined) out.name = str(body.name, 'name', { min: 2, max: 300, label: 'اسم المنتج' });
  if (!partial || body.description !== undefined) out.description = str(body.description, 'description', { required: false, max: 5000, label: 'الوصف' });
  if (!partial || body.category_id !== undefined) out.category_id = int(body.category_id, 'category_id', { min: 1, label: 'القسم' });
  if (!partial || body.price !== undefined) out.price = int(body.price, 'price', { min: 1, max: 100000000, label: 'السعر' });
  if (!partial || body.old_price !== undefined) {
    out.old_price = body.old_price === null ? null : int(body.old_price, 'old_price', { min: 1, max: 100000000, label: 'السعر قبل الخصم', required: false, defaultValue: null });
  }
  if (body.status !== undefined) out.status = oneOf(body.status, PRODUCT_STATUSES, 'status', 'حالة المنتج');
  if (body.is_featured !== undefined) out.is_featured = body.is_featured ? 1 : 0;
  if (!partial || body.tags !== undefined) out.tags = str(body.tags, 'tags', { required: false, max: 500, label: 'الوسوم' });
  // old_price لا يجوز أن يكون أقل من price
  const price = out.price;
  const oldp = out.old_price;
  if (price !== undefined && oldp !== undefined && oldp !== null && oldp < price) {
    throw new ValidationError('السعر قبل الخصم لا يمكن أن يكون أقل من السعر الحالي.', 'old_price');
  }
  return out;
}

function validateColors(colors) {
  if (colors === undefined) return undefined;
  if (!Array.isArray(colors) || colors.length > 20) throw new ValidationError('الألوان يجب أن تكون قائمة لا تتجاوز 20 لوناً.', 'colors');
  return colors.map((c, i) => ({
    name_ar: str(c.name_ar, `colors[${i}].name_ar`, { min: 1, max: 100, label: `اسم اللون ${i + 1}` }),
    hex: str(c.hex, `colors[${i}].hex`, { required: false, max: 9, label: `كود اللون ${i + 1}` }) || null,
  }));
}

function validateVariants(variants) {
  if (variants === undefined) return undefined;
  if (!Array.isArray(variants) || variants.length === 0 || variants.length > 200) {
    throw new ValidationError('المتغيرات (المقاسات/الكميات) يجب أن تكون قائمة من 1 إلى 200.', 'variants');
  }
  return variants.map((v, i) => ({
    color_id: v.color_id === null || v.color_id === undefined ? null : int(v.color_id, `variants[${i}].color_id`, { min: 1, label: `لون المتغير ${i + 1}` }),
    size_label: str(v.size_label, `variants[${i}].size_label`, { min: 1, max: 50, label: `مقاس المتغير ${i + 1}` }),
    quantity: int(v.quantity, `variants[${i}].quantity`, { min: 0, max: 100000, label: `كمية المتغير ${i + 1}` }),
  }));
}

function validateImages(images) {
  if (images === undefined) return undefined;
  if (!Array.isArray(images) || images.length < 1 || images.length > 6) {
    throw new ValidationError('الصور يجب أن تكون من 1 إلى 6 صور.', 'images');
  }
  return images.map((im, i) => ({
    url: str(im.url, `images[${i}].url`, { min: 10, max: 1000, label: `رابط الصورة ${i + 1}` }),
    public_id: str(im.public_id, `images[${i}].public_id`, { min: 1, max: 300, label: `معرف الصورة ${i + 1}` }),
    sort_order: int(im.sort_order, `images[${i}].sort_order`, { required: false, defaultValue: i, min: 0, max: 99, label: `ترتيب الصورة ${i + 1}` }),
    color_id: im.color_id === null || im.color_id === undefined ? null : int(im.color_id, `images[${i}].color_id`, { min: 1, label: `لون الصورة ${i + 1}` }),
  }));
}

// تحديث حالة المنتج آلياً حسب مجموع الكميات (العقد: صفر لكل المتغيرات = نفد)
async function syncStockStatus(conn, productId) {
  const [rows] = await conn.query('SELECT COALESCE(SUM(quantity),0) AS total FROM product_variants WHERE product_id = ?', [productId]);
  const total = Number(rows[0].total);
  const [prows] = await conn.query('SELECT status FROM products WHERE id = ?', [productId]);
  if (prows.length === 0) return;
  const status = prows[0].status;
  if (total === 0 && status === 'active') {
    await conn.query("UPDATE products SET status = 'sold_out' WHERE id = ?", [productId]);
  } else if (total > 0 && status === 'sold_out') {
    await conn.query("UPDATE products SET status = 'active' WHERE id = ?", [productId]);
  }
}

router.get('/products', asyncH(async (req, res) => {
  const where = ['1=1'];
  const params = [];
  if (req.query.status) { where.push('p.status = ?'); params.push(oneOf(req.query.status, PRODUCT_STATUSES, 'status', 'حالة المنتج')); }
  if (req.query.q) {
    const q = str(req.query.q, 'q', { max: 100, label: 'البحث' });
    where.push('(p.name LIKE ? OR p.code LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  const page = int(req.query.page, 'page', { required: false, defaultValue: 1, min: 1, label: 'الصفحة' }) || 1;
  const limit = int(req.query.limit, 'limit', { required: false, defaultValue: 20, min: 1, max: 100, label: 'عدد النتائج' }) || 20;
  const countRows = await query(`SELECT COUNT(*) AS n FROM products p WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT p.*, (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1) AS cover_url,
            (SELECT COALESCE(SUM(v.quantity),0) FROM product_variants v WHERE v.product_id = p.id) AS stock_total
     FROM products p WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]
  );
  res.json({ products: rows, page, limit, total: countRows[0].n });
}));

router.get('/products/:id', asyncH(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1, label: 'معرف المنتج' });
  const rows = await query('SELECT * FROM products WHERE id = ?', [id]);
  if (rows.length === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'المنتج غير موجود.' } });
  const images = await query('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order, id', [id]);
  const colors = await query('SELECT * FROM product_colors WHERE product_id = ? ORDER BY id', [id]);
  const variants = await query('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id', [id]);
  res.json({ product: { ...rows[0], images, colors, variants } });
}));

router.post('/products', asyncH(async (req, res) => {
  const body = req.body || {};
  const data = validateProductBody(body);
  const colors = validateColors(body.colors) || [];
  const variants = validateVariants(body.variants);
  if (!variants) throw new ValidationError('أضف مقاساً واحداً على الأقل مع الكمية.', 'variants');
  const images = validateImages(body.images);
  if (!images) throw new ValidationError('أضف صورة واحدة على الأقل (حتى 6).', 'images');

  const created = await withTransaction(async (conn) => {
    const [cats] = await conn.query('SELECT id FROM categories WHERE id = ?', [data.category_id]);
    if (cats.length === 0) throw new ValidationError('القسم المختار غير موجود.', 'category_id');
    const [pres] = await conn.query(
      `INSERT INTO products (code, name, description, category_id, price, old_price, status, is_featured, tags)
       VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.name, data.description || '', data.category_id, data.price, data.old_price ?? null,
       data.status || 'active', data.is_featured || 0, data.tags || null]
    );
    const pid = pres.insertId;
    const code = 'SH-' + String(pid).padStart(5, '0');
    await conn.query('UPDATE products SET code = ? WHERE id = ?', [code, pid]);

    const colorIdMap = new Map();
    for (let i = 0; i < colors.length; i++) {
      const [cres] = await conn.query('INSERT INTO product_colors (product_id, name_ar, hex) VALUES (?, ?, ?)', [pid, colors[i].name_ar, colors[i].hex]);
      colorIdMap.set(i + 1, cres.insertId); // color_id في الطلب = ترتيب اللون (1-based)
    }
    for (const v of variants) {
      const cid = v.color_id === null ? null : colorIdMap.get(v.color_id);
      if (v.color_id !== null && !cid) throw new ValidationError('أحد المتغيرات يشير إلى لون غير موجود في الطلب.', 'variants');
      await conn.query('INSERT INTO product_variants (product_id, color_id, size_label, quantity) VALUES (?, ?, ?, ?)', [pid, cid, v.size_label, v.quantity]);
    }
    for (const im of images) {
      const cid = im.color_id === null ? null : colorIdMap.get(im.color_id);
      if (im.color_id !== null && !cid) throw new ValidationError('إحدى الصور تشير إلى لون غير موجود في الطلب.', 'images');
      await conn.query('INSERT INTO product_images (product_id, url, public_id, sort_order, color_id) VALUES (?, ?, ?, ?, ?)', [pid, im.url, im.public_id, im.sort_order, cid]);
    }
    await syncStockStatus(conn, pid);
    return { id: pid, code };
  });
  res.status(201).json(created);
}));

router.put('/products/:id', asyncH(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1, label: 'معرف المنتج' });
  const body = req.body || {};
  const data = validateProductBody(body, { partial: true });
  const colors = validateColors(body.colors);
  const variants = validateVariants(body.variants);
  const images = validateImages(body.images);

  await withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT id FROM products WHERE id = ?', [id]);
    if (rows.length === 0) { const e = new ValidationError('المنتج غير موجود.', 'id'); e.status = 404; e.code = 'NOT_FOUND'; throw e; }
    if (data.category_id !== undefined) {
      const [cats] = await conn.query('SELECT id FROM categories WHERE id = ?', [data.category_id]);
      if (cats.length === 0) throw new ValidationError('القسم المختار غير موجود.', 'category_id');
    }
    const fields = [];
    const params = [];
    for (const [k, v] of Object.entries(data)) { fields.push(`${k} = ?`); params.push(v); }
    if (fields.length > 0) {
      // منع old_price < price مع القيمة المخزنة إن لم تُرسل كلتاهما
      const [cur] = await conn.query('SELECT price, old_price FROM products WHERE id = ?', [id]);
      const newPrice = data.price !== undefined ? data.price : cur[0].price;
      const newOld = data.old_price !== undefined ? data.old_price : cur[0].old_price;
      if (newOld !== null && newOld < newPrice) throw new ValidationError('السعر قبل الخصم لا يمكن أن يكون أقل من السعر الحالي.', 'old_price');
      params.push(id);
      await conn.query(`UPDATE products SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    if (colors !== undefined) {
      await conn.query('DELETE FROM product_colors WHERE product_id = ?', [id]);
      for (const c of colors) await conn.query('INSERT INTO product_colors (product_id, name_ar, hex) VALUES (?, ?, ?)', [id, c.name_ar, c.hex]);
    }
    if (variants !== undefined) {
      await conn.query('DELETE FROM product_variants WHERE product_id = ?', [id]);
      for (const v of variants) await conn.query('INSERT INTO product_variants (product_id, color_id, size_label, quantity) VALUES (?, ?, ?, ?)', [id, v.color_id, v.size_label, v.quantity]);
    }
    if (images !== undefined) {
      await conn.query('DELETE FROM product_images WHERE product_id = ?', [id]);
      for (const im of images) await conn.query('INSERT INTO product_images (product_id, url, public_id, sort_order, color_id) VALUES (?, ?, ?, ?, ?)', [id, im.url, im.public_id, im.sort_order, im.color_id]);
    }
    await syncStockStatus(conn, id);
  });
  res.json({ ok: true });
}));

router.delete('/products/:id', asyncH(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1, label: 'معرف المنتج' });
  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM product_images WHERE product_id = ?', [id]);
    await conn.query('DELETE FROM product_colors WHERE product_id = ?', [id]);
    await conn.query('DELETE FROM product_variants WHERE product_id = ?', [id]);
    const [r] = await conn.query('DELETE FROM products WHERE id = ?', [id]);
    if (r.affectedRows === 0) { const e = new ValidationError('المنتج غير موجود.', 'id'); e.status = 404; e.code = 'NOT_FOUND'; throw e; }
  });
  res.json({ ok: true });
}));

// ---------- توقيع رفع Cloudinary ----------
router.post('/upload-signature', asyncH(async (req, res) => {
  res.json(buildUploadSignature());
}));

// ---------- الطلبات ----------
router.get('/orders', asyncH(async (req, res) => {
  const where = ['1=1'];
  const params = [];
  if (req.query.status) { where.push('status = ?'); params.push(oneOf(req.query.status, ORDER_STATUSES, 'status', 'حالة الطلب')); }
  const page = int(req.query.page, 'page', { required: false, defaultValue: 1, min: 1, label: 'الصفحة' }) || 1;
  const limit = int(req.query.limit, 'limit', { required: false, defaultValue: 20, min: 1, max: 100, label: 'عدد النتائج' }) || 20;
  const countRows = await query(`SELECT COUNT(*) AS n FROM orders WHERE ${where.join(' AND ')}`, params);
  const rows = await query(`SELECT * FROM orders WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  res.json({
    orders: rows.map((o) => ({ ...o, items: safeParse(o.items_json), items_json: undefined })),
    page, limit, total: countRows[0].n,
  });
}));

function safeParse(s) { try { return JSON.parse(s); } catch (_) { return []; } }

// تغيير حالة الطلب: التأكيد يخصم الكميات، والإلغاء بعد التأكيد يعيدها - داخل transaction
router.patch('/orders/:id', asyncH(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1, label: 'معرف الطلب' });
  const nextStatus = oneOf((req.body || {}).status, ORDER_STATUSES, 'status', 'حالة الطلب');

  const result = await withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) { const e = new ValidationError('الطلب غير موجود.', 'id'); e.status = 404; e.code = 'NOT_FOUND'; throw e; }
    const order = rows[0];
    const from = order.status;
    const allowed = {
      new: ['confirmed', 'cancelled'],
      confirmed: ['delivered', 'cancelled'],
      delivered: [],
      cancelled: [],
    };
    if (!allowed[from].includes(nextStatus)) {
      const e = new ValidationError(`لا يمكن نقل الطلب من «${from}» إلى «${nextStatus}».`, 'status');
      e.status = 409; e.code = 'BAD_TRANSITION'; throw e;
    }

    if (from === 'new' && nextStatus === 'confirmed') {
      const items = safeParse(order.items_json);
      for (const item of items) {
        const [vrows] = await conn.query(
          `SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id
           WHERE p.code = ? AND v.size_label = ?`, [item.code, item.size]
        );
        if (vrows.length === 0) { const e = new ValidationError(`متغير المنتج ${item.code} (${item.size}) لم يعد موجوداً.`, 'items'); e.status = 409; e.code = 'CONFLICT'; throw e; }
        const [upd] = await conn.query(
          'UPDATE product_variants SET quantity = quantity - ? WHERE id = ? AND quantity >= ?',
          [item.quantity, vrows[0].id, item.quantity]
        );
        if (upd.affectedRows === 0) {
          const e = new ValidationError(`الكمية المتبقية من ${item.code} (${item.size}) لا تكفي لتأكيد الطلب.`, 'items');
          e.status = 409; e.code = 'OUT_OF_STOCK'; throw e;
        }
      }
      const productIds = new Set();
      for (const item of items) {
        const [p] = await conn.query('SELECT id FROM products WHERE code = ?', [item.code]);
        if (p.length) productIds.add(p[0].id);
      }
      for (const pid of productIds) await syncStockStatus(conn, pid);
    }

    if (from === 'confirmed' && nextStatus === 'cancelled') {
      const items = safeParse(order.items_json);
      const productIds = new Set();
      for (const item of items) {
        const [vrows] = await conn.query(
          `SELECT v.id, v.product_id FROM product_variants v JOIN products p ON p.id = v.product_id
           WHERE p.code = ? AND v.size_label = ?`, [item.code, item.size]
        );
        if (vrows.length > 0) {
          await conn.query('UPDATE product_variants SET quantity = quantity + ? WHERE id = ?', [item.quantity, vrows[0].id]);
          productIds.add(vrows[0].product_id);
        }
      }
      for (const pid of productIds) await syncStockStatus(conn, pid);
    }

    await conn.query('UPDATE orders SET status = ? WHERE id = ?', [nextStatus, id]);
    return { id, from, to: nextStatus };
  });
  res.json({ ok: true, ...result });
}));

// ---------- الإعدادات ----------
const SETTINGS_KEYS = {
  store_name: (v) => str(v, 'store_name', { min: 1, max: 200, label: 'اسم المتجر' }),
  whatsapp_number: (v) => str(v, 'whatsapp_number', { max: 20, label: 'رقم الواتساب' }),
  delivery_number: (v) => str(v, 'delivery_number', { max: 20, label: 'رقم التوصيل' }),
  free_delivery_threshold: (v) => int(v, 'free_delivery_threshold', { min: 0, max: 100000000, label: 'حد التوصيل المجاني' }),
  default_delivery_fee: (v) => int(v, 'default_delivery_fee', { min: 0, max: 1000000, label: 'رسم التوصيل الافتراضي' }),
  address: (v) => str(v, 'address', { max: 300, label: 'العنوان' }),
  working_hours: (v) => str(v, 'working_hours', { max: 200, label: 'أوقات الدوام' }),
  announcement_text: (v) => str(v, 'announcement_text', { required: false, max: 500, label: 'نص الإعلان' }),
};

router.put('/settings', asyncH(async (req, res) => {
  const body = req.body || {};
  const fields = [];
  const params = [];
  for (const [key, coerce] of Object.entries(SETTINGS_KEYS)) {
    if (body[key] !== undefined) { fields.push(`${key} = ?`); params.push(coerce(body[key])); }
  }
  if (body.banners !== undefined) {
    if (!Array.isArray(body.banners) || body.banners.length > 10) throw new ValidationError('البانرات يجب أن تكون قائمة حتى 10 عناصر.', 'banners');
    for (const b of body.banners) {
      str(b.url, 'banners.url', { min: 10, max: 1000, label: 'رابط البانر' });
      str(b.alt || '', 'banners.alt', { required: false, max: 200, label: 'وصف البانر' });
    }
    fields.push('banners_json = ?');
    params.push(JSON.stringify(body.banners));
  }
  if (fields.length === 0) throw new ValidationError('لم ترسل أي حقل للتحديث.', 'settings');
  params.push(1);
  await query(`UPDATE settings SET ${fields.join(', ')} WHERE id = ?`, params);
  res.json({ ok: true });
}));

// ---------- الأقسام ----------
router.post('/categories', asyncH(async (req, res) => {
  const body = req.body || {};
  const slug = str(body.slug, 'slug', { min: 1, max: 100, label: 'المعرف اللاتيني' });
  if (!/^[a-z0-9-]+$/.test(slug)) throw new ValidationError('المعرف اللاتيني: حروف إنجليزية صغيرة وأرقام وشرطات فقط.', 'slug');
  const name_ar = str(body.name_ar, 'name_ar', { min: 1, max: 200, label: 'اسم القسم' });
  const parent_id = body.parent_id ? int(body.parent_id, 'parent_id', { min: 1, label: 'القسم الأب' }) : null;
  const sort_order = int(body.sort_order, 'sort_order', { required: false, defaultValue: 0, min: 0, label: 'الترتيب' }) || 0;
  try {
    const r = await query('INSERT INTO categories (slug, name_ar, parent_id, sort_order, is_active) VALUES (?, ?, ?, ?, 1)', [slug, name_ar, parent_id, sort_order]);
    res.status(201).json({ id: r.insertId });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') throw new ValidationError('المعرف اللاتيني مستخدم من قبل.', 'slug');
    throw e;
  }
}));

router.put('/categories/:id', asyncH(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1, label: 'معرف القسم' });
  const body = req.body || {};
  const fields = [];
  const params = [];
  if (body.name_ar !== undefined) { fields.push('name_ar = ?'); params.push(str(body.name_ar, 'name_ar', { min: 1, max: 200, label: 'اسم القسم' })); }
  if (body.sort_order !== undefined) { fields.push('sort_order = ?'); params.push(int(body.sort_order, 'sort_order', { min: 0, label: 'الترتيب' })); }
  if (body.is_active !== undefined) { fields.push('is_active = ?'); params.push(body.is_active ? 1 : 0); }
  if (fields.length === 0) throw new ValidationError('لم ترسل أي حقل للتحديث.', 'categories');
  params.push(id);
  const r = await query('UPDATE categories SET ' + fields.join(', ') + ' WHERE id = ?', params);
  if (r.affectedRows === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'القسم غير موجود.' } });
  res.json({ ok: true });
}));

router.delete('/categories/:id', asyncH(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1, label: 'معرف القسم' });
  const [prows] = await query('SELECT COUNT(*) AS n FROM products WHERE category_id = ?', [id]);
  if (prows[0].n > 0) return res.status(409).json({ error: { code: 'CONFLICT', message: 'لا يمكن حذف قسم فيه منتجات. انقل المنتجات أولاً.' } });
  const [crows] = await query('SELECT COUNT(*) AS n FROM categories WHERE parent_id = ?', [id]);
  if (crows[0].n > 0) return res.status(409).json({ error: { code: 'CONFLICT', message: 'احذف الأقسام الفرعية أولاً.' } });
  const r = await query('DELETE FROM categories WHERE id = ?', [id]);
  if (r.affectedRows === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'القسم غير موجود.' } });
  res.json({ ok: true });
}));

// ---------- مناطق التوصيل ----------
router.post('/delivery-areas', asyncH(async (req, res) => {
  const name_ar = str((req.body || {}).name_ar, 'name_ar', { min: 2, max: 200, label: 'اسم المنطقة' });
  const fee = int((req.body || {}).fee, 'fee', { min: 0, max: 1000000, label: 'رسم التوصيل' });
  const r = await query('INSERT INTO delivery_areas (name_ar, fee, is_active) VALUES (?, ?, 1)', [name_ar, fee]);
  res.status(201).json({ id: r.insertId });
}));

router.put('/delivery-areas/:id', asyncH(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1, label: 'معرف المنطقة' });
  const body = req.body || {};
  const fields = [];
  const params = [];
  if (body.name_ar !== undefined) { fields.push('name_ar = ?'); params.push(str(body.name_ar, 'name_ar', { min: 2, max: 200, label: 'اسم المنطقة' })); }
  if (body.fee !== undefined) { fields.push('fee = ?'); params.push(int(body.fee, 'fee', { min: 0, max: 1000000, label: 'رسم التوصيل' })); }
  if (body.is_active !== undefined) { fields.push('is_active = ?'); params.push(body.is_active ? 1 : 0); }
  if (fields.length === 0) throw new ValidationError('لم ترسل أي حقل للتحديث.', 'delivery_areas');
  params.push(id);
  const r = await query('UPDATE delivery_areas SET ' + fields.join(', ') + ' WHERE id = ?', params);
  if (r.affectedRows === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'المنطقة غير موجودة.' } });
  res.json({ ok: true });
}));

router.delete('/delivery-areas/:id', asyncH(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1, label: 'معرف المنطقة' });
  const r = await query('DELETE FROM delivery_areas WHERE id = ?', [id]);
  if (r.affectedRows === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'المنطقة غير موجودة.' } });
  res.json({ ok: true });
}));

// ---------- تصدير احتياطي ----------
router.get('/export', asyncH(async (req, res) => {
  const tables = ['categories', 'products', 'product_images', 'product_colors', 'product_variants', 'orders', 'settings', 'delivery_areas'];
  const dump = { exported_at: new Date().toISOString(), tables: {} };
  for (const t of tables) dump.tables[t] = await query(`SELECT * FROM ${t}`);
  res.setHeader('Content-Disposition', `attachment; filename="shein-store-backup-${Date.now()}.json"`);
  res.json(dump);
}));

module.exports = router;
