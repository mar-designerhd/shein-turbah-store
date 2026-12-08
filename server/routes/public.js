'use strict';
// نقاط الـAPI العامة (القسم 5): إعدادات، أقسام، منتجات، مناطق توصيل، إرسال طلب.
// السعر يُحسب دائماً من قاعدة البيانات، ولا يؤخذ من العميل أبداً.

const express = require('express');
const { query, withTransaction } = require('../db');
const { ValidationError, str, int, phone, oneOf } = require('../validate');
const rateLimit = require('../rateLimit');

const router = express.Router();
const orderLimiter = rateLimit.makeWindowLimiter({ max: 10, windowMs: 60 * 60 * 1000 });

const SORTS = {
  new: 'p.created_at DESC',
  price_asc: 'p.price ASC',
  price_desc: 'p.price DESC',
  popular: 'p.view_count DESC',
};

function discountPercent(p) {
  if (p.old_price && p.old_price > p.price) return Math.round(((p.old_price - p.price) / p.old_price) * 100);
  return 0;
}

function publicSettings(row) {
  if (!row) return null;
  let banners = [];
  try { banners = row.banners_json ? JSON.parse(row.banners_json) : []; } catch (_) { banners = []; }
  return {
    store_name: row.store_name,
    whatsapp_number: row.whatsapp_number,
    delivery_number: row.delivery_number,
    free_delivery_threshold: row.free_delivery_threshold,
    default_delivery_fee: row.default_delivery_fee,
    address: row.address,
    working_hours: row.working_hours,
    announcement_text: row.announcement_text,
    banners,
  };
}

router.get('/settings', async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM settings WHERE id = 1');
    res.json({ settings: publicSettings(rows[0]) });
  } catch (e) { next(e); }
});

router.get('/categories', async (req, res, next) => {
  try {
    const rows = await query('SELECT id, slug, name_ar, parent_id, sort_order FROM categories WHERE is_active = 1 ORDER BY sort_order, id');
    const mains = rows.filter((r) => r.parent_id === null);
    const children = rows.filter((r) => r.parent_id !== null);
    res.json({
      categories: mains.map((m) => ({ ...m, children: children.filter((c) => c.parent_id === m.id) })),
    });
  } catch (e) { next(e); }
});

router.get('/products', async (req, res, next) => {
  try {
    const where = ["p.status = 'active'"];
    const params = [];
    if (req.query.category) {
      const slug = str(req.query.category, 'category', { max: 100, label: 'القسم' });
      where.push('p.category_id IN (SELECT id FROM categories WHERE slug = ? OR id = ?)');
      const catId = /^\d+$/.test(slug) ? Number(slug) : -1;
      params.push(slug, catId);
    }
    if (req.query.q) {
      const q = str(req.query.q, 'q', { max: 100, label: 'البحث' });
      where.push('(p.name LIKE ? OR p.description LIKE ? OR p.tags LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    if (req.query.min !== undefined) { where.push('p.price >= ?'); params.push(int(req.query.min, 'min', { label: 'أقل سعر' })); }
    if (req.query.max !== undefined) { where.push('p.price <= ?'); params.push(int(req.query.max, 'max', { label: 'أعلى سعر' })); }

    const sort = SORTS[req.query.sort] ? req.query.sort : 'new';
    const page = int(req.query.page, 'page', { required: false, defaultValue: 1, min: 1, label: 'الصفحة' }) || 1;
    const limit = int(req.query.limit, 'limit', { required: false, defaultValue: 20, min: 1, max: 50, label: 'عدد النتائج' }) || 20;
    const offset = (page - 1) * limit;

    const countRows = await query(`SELECT COUNT(*) AS n FROM products p WHERE ${where.join(' AND ')}`, params);
    const total = countRows[0].n;
    const rows = await query(
      `SELECT p.id, p.code, p.name, p.price, p.old_price, p.is_featured, p.view_count, p.created_at,
              (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1) AS cover_url
       FROM products p WHERE ${where.join(' AND ')}
       ORDER BY ${SORTS[sort]} LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    res.json({
      products: rows.map((p) => ({ ...p, discount_percent: discountPercent(p) })),
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    });
  } catch (e) { next(e); }
});

router.get('/products/:code', async (req, res, next) => {
  try {
    const code = str(req.params.code, 'code', { max: 20, label: 'رمز المنتج' });
    const rows = await query(
      `SELECT id, code, name, description, category_id, price, old_price, is_featured, tags, view_count, created_at
       FROM products WHERE code = ? AND status = 'active'`,
      [code]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'المنتج غير موجود أو لم يعد متاحاً.' } });
    }
    const product = rows[0];
    // عدّاد المشاهدات: محاولة صامتة لا تكسر الطلب
    query('UPDATE products SET view_count = view_count + 1 WHERE id = ?', [product.id]).catch(() => {});
    const images = await query('SELECT id, url, sort_order, color_id FROM product_images WHERE product_id = ? ORDER BY sort_order, id', [product.id]);
    const colors = await query('SELECT id, name_ar, hex FROM product_colors WHERE product_id = ? ORDER BY id', [product.id]);
    const variants = await query('SELECT id, color_id, size_label, quantity FROM product_variants WHERE product_id = ? ORDER BY id', [product.id]);
    res.json({ product: { ...product, discount_percent: discountPercent(product), images, colors, variants } });
  } catch (e) { next(e); }
});

router.get('/delivery-areas', async (req, res, next) => {
  try {
    const areas = await query('SELECT id, name_ar, fee FROM delivery_areas WHERE is_active = 1 ORDER BY id');
    res.json({ areas });
  } catch (e) { next(e); }
});

// إرسال طلب: حماية من الإزعاج (تحديد معدل + حقل فخ)، تحقق كامل، وسعر من القاعدة فقط.
router.post('/orders', async (req, res, next) => {
  try {
    const body = req.body || {};
    // حقل الفخ: يجب أن يبقى فارغاً (تملؤه الروبوتات فقط)
    if (body.website) {
      return res.status(400).json({ error: { code: 'VALIDATION', message: 'تعذر إرسال الطلب. حدّث الصفحة وحاول مجدداً.' } });
    }
    const limit = orderLimiter(req.ip || 'unknown');
    if (!limit.allowed) {
      return res.status(429).json({ error: { code: 'TOO_MANY_ATTEMPTS', message: 'طلبات كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مجدداً.' } });
    }

    const customer_name = str(body.customer_name, 'customer_name', { min: 2, max: 100, label: 'الاسم' });
    const customer_phone = phone(body.customer_phone);
    const area = str(body.area, 'area', { min: 2, max: 200, label: 'المنطقة' });
    const note = str(body.note, 'note', { required: false, max: 500, label: 'الملاحظة' });
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) {
      throw new ValidationError('السلة فارغة أو فيها أكثر من 20 صنفاً.', 'items');
    }

    const result = await withTransaction(async (conn) => {
      const items = [];
      let subtotal = 0;
      for (const raw of body.items) {
        const code = str(raw.product_code, 'product_code', { max: 20, label: 'رمز المنتج' });
        const variantId = int(raw.variant_id, 'variant_id', { min: 1, label: 'المتغير' });
        const qty = int(raw.quantity, 'quantity', { min: 1, max: 10, label: 'الكمية' });

        const [prows] = await conn.query(
          "SELECT id, code, name, price, status FROM products WHERE code = ? AND status = 'active'", [code]
        );
        if (prows.length === 0) throw new ValidationError(`المنتج ${code} لم يعد متاحاً. أزلْه من السلة.`, 'items');
        const product = prows[0];

        const [vrows] = await conn.query(
          `SELECT v.id, v.size_label, v.quantity, c.name_ar AS color_name
           FROM product_variants v LEFT JOIN product_colors c ON c.id = v.color_id
           WHERE v.id = ? AND v.product_id = ?`, [variantId, product.id]
        );
        if (vrows.length === 0) throw new ValidationError(`المقاس المختار لـ«${product.name}» غير موجود.`, 'items');
        const variant = vrows[0];
        if (variant.quantity < qty) {
          const e = new ValidationError(
            variant.quantity === 0
              ? `«${product.name}» (${variant.size_label}) نفدت كميته.`
              : `المتبقي من «${product.name}» (${variant.size_label}) هو ${variant.quantity} فقط.`,
            'items'
          );
          e.status = 409;
          e.code = 'OUT_OF_STOCK';
          throw e;
        }

        const unit_price = product.price; // السعر من القاعدة فقط
        const line_total = unit_price * qty;
        subtotal += line_total;
        items.push({
          code: product.code, name: product.name,
          color: variant.color_name || null, size: variant.size_label,
          quantity: qty, unit_price, line_total,
        });
      }

      // رسوم التوصيل: منطقة معروفة أو الرسم الافتراضي، ومجاني فوق الحد
      const [srows] = await conn.query('SELECT * FROM settings WHERE id = 1');
      const settings = srows[0] || { free_delivery_threshold: 0, default_delivery_fee: 0 };
      const [arow] = await conn.query('SELECT fee FROM delivery_areas WHERE is_active = 1 AND name_ar = ?', [area]);
      let delivery_fee = arow.length > 0 ? arow[0].fee : settings.default_delivery_fee;
      if (settings.free_delivery_threshold > 0 && subtotal >= settings.free_delivery_threshold) delivery_fee = 0;
      const total = subtotal + delivery_fee;

      const [ores] = await conn.query(
        `INSERT INTO orders (order_no, customer_name, customer_phone, area, note, items_json, subtotal, delivery_fee, total, status)
         VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?, 'new')`,
        [customer_name, customer_phone, area, note || null, JSON.stringify(items), subtotal, delivery_fee, total]
      );
      const orderNo = 'SH-' + (1000 + Number(ores.insertId));
      await conn.query('UPDATE orders SET order_no = ? WHERE id = ?', [orderNo, ores.insertId]);
      return { order_no: orderNo, subtotal, delivery_fee, total, items };
    });

    res.status(201).json(result);
  } catch (e) {
    if (e instanceof ValidationError) {
      return res.status(e.status || 400).json({ error: { code: e.code, message: e.message, field: e.field } });
    }
    next(e);
  }
});

module.exports = router;
