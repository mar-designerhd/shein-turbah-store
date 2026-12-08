'use strict';
// بذور أولية: الأقسام الخمسة الرئيسية، إعدادات افتراضية، مناطق توصيل مثالية.
// كلها غير مدمّرة: لا تُدخل إلا إذا كان الجدول فارغاً.
// منتجات تجريبية اختيارية: فقط عند SEED_DEMO=true (ولا تعمل في الإنتاج افتراضياً).

const { query, withTransaction } = require('./db');

const MAIN_CATEGORIES = [
  { slug: 'women', name_ar: 'نسائي', sort_order: 1 },
  { slug: 'girls', name_ar: 'بناتي', sort_order: 2 },
  { slug: 'boys', name_ar: 'ولادي', sort_order: 3 },
  { slug: 'men', name_ar: 'رجالي', sort_order: 4 },
  { slug: 'babies', name_ar: 'مواليد', sort_order: 5 },
];

const EXAMPLE_AREAS = [
  { name_ar: 'مركز التربة', fee: 500 },
  { name_ar: 'القحفة', fee: 700 },
  { name_ar: 'مناطق قريبة من التربة', fee: 1000 },
];

async function seedCore(logger = console) {
  const cats = await query('SELECT COUNT(*) AS n FROM categories');
  if (cats[0].n === 0) {
    for (const c of MAIN_CATEGORIES) {
      await query('INSERT INTO categories (slug, name_ar, sort_order, is_active) VALUES (?, ?, ?, 1)', [
        c.slug, c.name_ar, c.sort_order,
      ]);
    }
    logger.log(`[seed] أُدخلت ${MAIN_CATEGORIES.length} أقسام رئيسية`);
  }

  const settings = await query('SELECT COUNT(*) AS n FROM settings');
  if (settings[0].n === 0) {
    await query(
      `INSERT INTO settings (id, store_name, whatsapp_number, delivery_number,
        free_delivery_threshold, default_delivery_fee, address, working_hours,
        announcement_text, banners_json)
       VALUES (1, ?, '', '', 0, 500, ?, ?, '', '[]')`,
      [
        'شي إن التربة للتخفيضات',
        'التربة - تعز',
        'يومياً من 9 صباحاً حتى 10 مساءً',
      ]
    );
    logger.log('[seed] أُدخلت الإعدادات الافتراضية (صف id=1)');
  }

  const areas = await query('SELECT COUNT(*) AS n FROM delivery_areas');
  if (areas[0].n === 0) {
    for (const a of EXAMPLE_AREAS) {
      await query('INSERT INTO delivery_areas (name_ar, fee, is_active) VALUES (?, ?, 1)', [a.name_ar, a.fee]);
    }
    logger.log(`[seed] أُدخلت ${EXAMPLE_AREAS.length} مناطق توصيل مثالية`);
  }
}

// 12 منتجاً تجريبياً بصور placeholder. لا يعمل إلا بـ SEED_DEMO=true.
async function seedDemo(logger = console) {
  if (String(process.env.SEED_DEMO).toLowerCase() !== 'true') return false;
  const existing = await query('SELECT COUNT(*) AS n FROM products');
  if (existing[0].n > 0) return false;

  const catRows = await query('SELECT id, slug FROM categories WHERE parent_id IS NULL ORDER BY sort_order');
  const catBySlug = Object.fromEntries(catRows.map((c) => [c.slug, c.id]));

  const demo = [
    { name: 'فستان شتوي نسائي طويل', cat: 'women', price: 18000, old: 24000, featured: 1, colors: [['أسود', '#000000'], ['عنابي', '#800000']], sizes: ['S', 'M', 'L', 'XL'], qty: 6 },
    { name: 'عباية يومية بقماش مريح', cat: 'women', price: 15000, old: null, featured: 0, colors: [['أسود', '#000000']], sizes: ['M', 'L', 'XL'], qty: 8 },
    { name: 'بلوزة نسائية بأكمام واسعة', cat: 'women', price: 9500, old: 12000, featured: 0, colors: [['أبيض', '#ffffff'], ['بيج', '#f5f5dc']], sizes: ['S', 'M', 'L'], qty: 10 },
    { name: 'فستان بناتي منقط', cat: 'girls', price: 8000, old: 10000, featured: 1, colors: [['وردي', '#ffc0cb']], sizes: ['3-4 سنوات', '5-6 سنوات', '7-8 سنوات'], qty: 7 },
    { name: 'طقم بناتي قطعتين', cat: 'girls', price: 11000, old: null, featured: 0, colors: [['أصفر', '#ffd700'], ['سماوي', '#87ceeb']], sizes: ['4-5 سنوات', '6-7 سنوات'], qty: 5 },
    { name: 'جاكيت ولادي شتوي مبطن', cat: 'boys', price: 14000, old: 17500, featured: 1, colors: [['كحلي', '#000080']], sizes: ['5-6 سنوات', '7-8 سنوات', '9-10 سنوات'], qty: 4 },
    { name: 'بنطال ولادي جينز', cat: 'boys', price: 7500, old: null, featured: 0, colors: [['أزرق', '#1e90ff']], sizes: ['6-7 سنوات', '8-9 سنوات'], qty: 9 },
    { name: 'قميص رجالي قطني كلاسيك', cat: 'men', price: 12000, old: 15000, featured: 1, colors: [['أبيض', '#ffffff'], ['سماوي', '#87ceeb']], sizes: ['M', 'L', 'XL', 'XXL'], qty: 12 },
    { name: 'ثوب رجالي بقصة مريحة', cat: 'men', price: 16000, old: null, featured: 0, colors: [['أبيض', '#ffffff']], sizes: ['52', '54', '56', '58'], qty: 6 },
    { name: 'جاكيت رجالي خفيف', cat: 'men', price: 20000, old: 25000, featured: 0, colors: [['أسود', '#000000'], ['رمادي', '#808080']], sizes: ['L', 'XL'], qty: 3 },
    { name: 'طقم مواليد قطن 3 قطع', cat: 'babies', price: 6500, old: 8000, featured: 1, colors: [['أبيض', '#ffffff'], ['أصفر فاتح', '#fffacd']], sizes: ['0-3 شهور', '3-6 شهور'], qty: 10 },
    { name: 'بطانية مواليد ناعمة', cat: 'babies', price: 5500, old: null, featured: 0, colors: [['وردي', '#ffc0cb'], ['سماوي', '#87ceeb']], sizes: ['مقاس واحد'], qty: 15 },
  ];

  await withTransaction(async (conn) => {
    for (let i = 0; i < demo.length; i++) {
      const d = demo[i];
      const [res] = await conn.query(
        `INSERT INTO products (code, name, description, category_id, price, old_price, status, is_featured, tags)
         VALUES ('', ?, ?, ?, ?, ?, 'active', ?, ?)`,
        [d.name, `${d.name} - قطعة تجريبية لعرض شكل المتجر.`, catBySlug[d.cat], d.price, d.old, d.featured, 'تجريبي']
      );
      const pid = res.insertId;
      const code = 'SH-' + String(pid).padStart(5, '0');
      await conn.query('UPDATE products SET code = ? WHERE id = ?', [code, pid]);
      const [img] = await conn.query(
        'INSERT INTO product_images (product_id, url, public_id, sort_order) VALUES (?, ?, ?, 0)',
        [pid, `https://placehold.co/600x800/d00000/ffffff?text=${encodeURIComponent(code)}`, 'placeholder']
      );
      void img;
      for (const [cname, chex] of d.colors) {
        const [cres] = await conn.query('INSERT INTO product_colors (product_id, name_ar, hex) VALUES (?, ?, ?)', [pid, cname, chex]);
        for (const size of d.sizes) {
          await conn.query(
            'INSERT INTO product_variants (product_id, color_id, size_label, quantity) VALUES (?, ?, ?, ?)',
            [pid, cres.insertId, size, d.qty]
          );
        }
      }
    }
  });
  logger.log(`[seed] أُدخلت ${demo.length} منتجاً تجريبياً (SEED_DEMO=true)`);
  return true;
}

module.exports = { seedCore, seedDemo };
