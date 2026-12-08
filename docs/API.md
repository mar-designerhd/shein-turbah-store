# توثيق الـAPI - متجر شي إن التربة (المرحلة 1)

الأساس: `/api`. كل الردود JSON. الأخطاء دائماً بالشكل:

```json
{ "error": { "code": "VALIDATION", "message": "رسالة عربية مفهومة", "field": "customer_phone" } }
```

| الكود | المعنى |
|---|---|
| VALIDATION (400) | حقل ناقص أو غير صحيح؛ `field` يحدد الحقل |
| BAD_JSON (400) | جسم الطلب ليس JSON سليماً |
| UNAUTHORIZED (401) | لا جلسة مالك صالحة |
| NOT_FOUND (404) | العنصر غير موجود (أو مخفي عن العامة) |
| OUT_OF_STOCK (409) | الكمية لا تكفي |
| BAD_TRANSITION / CONFLICT (409) | انتقال حالة غير مسموح أو تعارض حذف |
| TOO_MANY_ATTEMPTS (429) | تجاوز معدل الطلبات أو محاولات الدخول |
| SERVER_ERROR (500) | خطأ خادم (السبب الحقيقي في سجل الخادم فقط) |

الأسعار أعداد صحيحة بالريال اليمني. `discount_percent` يُحسب آلياً من `old_price` و`price`.

---

## عام

### GET /health
```json
{ "status": "ok", "db": "up", "env": { "DATABASE_URL": true, "...": true }, "version": "0.1.0", "uptime_seconds": 42 }
```
200 عندما القاعدة up، و503 عندما down. لا يعرض قيم المتغيرات أبداً.

### GET /api/settings
إعدادات عامة للعرض (اسم المتجر، أرقام واتساب/التوصيل، حد التوصيل المجاني، الرسم الافتراضي، العنوان، الدوام، نص الإعلان، banners كمصفوفة).

### GET /api/categories
```json
{ "categories": [ { "id": 1, "slug": "women", "name_ar": "نسائي", "parent_id": null, "sort_order": 1, "children": [] } ] }
```

### GET /api/products
فلاتر: `category` (slug أو id)، `q` (بحث)، `sort` = `new | price_asc | price_desc | popular`، `min`، `max` (سعر)، `page` (من 1)، `limit` (حتى 50، افتراضي 20).
يعرض المنتجات `active` فقط.
```json
{ "products": [ { "id": 1, "code": "SH-00001", "name": "...", "price": 18000, "old_price": 24000,
    "discount_percent": 25, "is_featured": 1, "cover_url": "https://res.cloudinary.com/...", "view_count": 3, "created_at": "..." } ],
  "page": 1, "limit": 20, "total": 12, "pages": 1 }
```

### GET /api/products/:code
منتج واحد `active` مع `images` (مرتبة، الأولى الغلاف) و`colors` و`variants` (فيها `quantity` المتاح). يزيد `view_count`. غير الموجود/المخفي/النافد: 404.

### GET /api/delivery-areas
```json
{ "areas": [ { "id": 1, "name_ar": "مركز التربة", "fee": 500 } ] }
```

### POST /api/orders
حماية: 10 طلبات/ساعة لكل IP + حقل فخ `website` يجب أن يبقى فارغاً. السعر والرسوم من القاعدة فقط؛ أي سعر يرسله العميل يُتجاهل.
الطلب الجديد لا يخصم المخزون (الخصم عند تأكيد المالك).
```json
{ "customer_name": "أحمد علي", "customer_phone": "777123456", "area": "مركز التربة", "note": "اختياري",
  "items": [ { "product_code": "SH-00001", "variant_id": 5, "quantity": 2 } ] }
```
الرد 201:
```json
{ "order_no": "SH-1001", "subtotal": 36000, "delivery_fee": 500, "total": 36500,
  "items": [ { "code": "SH-00001", "name": "...", "color": "أسود", "size": "M", "quantity": 2, "unit_price": 18000, "line_total": 36000 } ] }
```
أخطاء: 400 تحقق (اسم/جوال/منطقة/سلة)، 409 OUT_OF_STOCK مع رسالة توضح المتبقي، 429 كثرة الطلبات.
`area`: إن طابقت اسماً في مناطق التوصيل يُحسب رسمها، وإلا الرسم الافتراضي؛ فوق `free_delivery_threshold` يصبح 0.
بعد الرد تفتح الواجهة رابط wa.me برسالة منسقة (تفاصيل بناء الرسالة: القسم 7 من وثيقة المهمة).

---

## المالك (تحتاج كوكي جلسة `shein_admin`)

### POST /api/admin/login
`{ "password": "..." }` → `{ "ok": true }` + كوكي httpOnly مدته 12 ساعة.
401: `كلمة السر غير صحيحة.` — 429 بعد 5 محاولات فاشلة (إغلاق 15 دقيقة).

### POST /api/admin/logout → `{ "ok": true }`

### GET /api/admin/products
فلاتر: `status` (active|hidden|sold_out)، `q` (اسم/رمز)، `page`، `limit` (حتى 100). كل منتج معه `cover_url` و`stock_total`.

### GET /api/admin/products/:id
منتج كامل مع images/colors/variants.

### POST /api/admin/products
```json
{ "name": "فستان شتوي", "description": "اختياري", "category_id": 1, "price": 18000, "old_price": 24000,
  "status": "active", "is_featured": 0, "tags": "شتاء,جديد",
  "colors": [ { "name_ar": "أسود", "hex": "#000000" } ],
  "variants": [ { "color_id": 1, "size_label": "M", "quantity": 5 } ],
  "images": [ { "url": "https://res.cloudinary.com/CLOUD/image/upload/v.../x.jpg", "public_id": "shein-store/x", "sort_order": 0, "color_id": 1 } ] }
```
ملاحظات: `color_id` في variants/images = ترتيب اللون في مصفوفة `colors` المرسلة (1-based) أو null.
الرمز يتولد تلقائياً SH-xxxxx. يُرفض `old_price < price`، ويُرفض غياب variants/images.
الرد 201: `{ "id": 13, "code": "SH-00013" }`.

### PUT /api/admin/products/:id
تحديث جزئي لأي حقل أعلاه؛ إرسال `colors` أو `variants` أو `images` يستبدل القائمة كلها (color_id هنا معرفات حقيقية).
إن أصبح مجموع الكميات 0 تصبح الحالة `sold_out` تلقائياً، وإن عاد فوق 0 تعود `active`.

### DELETE /api/admin/products/:id
يحذف المنتج وصوره وألوانه ومتغيراته.

### POST /api/admin/upload-signature
```json
{ "signature": "...", "timestamp": 1733..., "api_key": "...", "cloud_name": "...",
  "folder": "shein-store", "allowed_formats": ["jpg", "jpeg", "png", "webp"] }
```
المتصفح يرفع مباشرة إلى `https://api.cloudinary.com/v1_1/<cloud_name>/image/upload` بالحقول: `file, api_key, timestamp, signature, folder, allowed_formats`. السر لا يصل المتصفح أبداً.

### GET /api/admin/orders
فلتر `status` (new|confirmed|delivered|cancelled)، `page`، `limit`. كل طلب معه `items` (مصفوفة).

### PATCH /api/admin/orders/:id
`{ "status": "confirmed" }` — الانتقالات المسموحة: new→confirmed (يخصم الكميات ويتحقق من كفايتها)، new→cancelled، confirmed→delivered، confirmed→cancelled (يعيد الكميات). غير المسموح: 409.

### PUT /api/admin/settings
أي من: `store_name, whatsapp_number, delivery_number, free_delivery_threshold, default_delivery_fee, address, working_hours, announcement_text`، و`banners` كمصفوفة `[{ "url": "...", "alt": "..." }]` (حتى 10).

### الأقسام
POST `/api/admin/categories` `{ "slug": "women-shoes", "name_ar": "أحذية نسائية", "parent_id": 1, "sort_order": 2 }` → 201 `{ "id": 6 }`.
PUT `/api/admin/categories/:id` (name_ar, sort_order, is_active).
DELETE `/api/admin/categories/:id` — 409 إن فيه منتجات أو أقساماً فرعية.

### مناطق التوصيل
POST `/api/admin/delivery-areas` `{ "name_ar": "الربيعي", "fee": 800 }` → 201.
PUT/DELETE `/api/admin/delivery-areas/:id` (name_ar, fee, is_active).

### GET /api/admin/export
نسخة احتياطية JSON لكل الجداول (ملف يُنزَّل).
