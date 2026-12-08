# خطوات النشر - نقرة بنقرة من الجوال (لمروان)

كل ما تحتاجه: متصفح الجوال فقط. لا ترمينال ولا حاسوب. الحسابات الأربعة كلها مجانية.

المطلوب منك: 3 خطوات إعداد (TiDB ثم Cloudinary ثم Render) ثم UptimeRobot. كل خطوة مرة واحدة فقط.

---

## 1) قاعدة البيانات TiDB Serverless (مجانية)

1. افتح https://tidbcloud.com واضغط **Sign up** وسجّل بحساب Google (mar.designerhd أو أي حساب تختاره).
2. اضغط **Create Cluster** واختر **Serverless** (المجاني).
3. الاسم: `shein-turbah-store` والمنطقة: أي منطقة متاحة مجانية. اضغط **Create** وانتظر دقيقة.
4. افتح الـcluster واضغط **Connect** (زر أعلى اليمين).
5. اضغط **Generate password** أو **Create password** واحفظه عندك (لا ترسله لأحد في واتساب؛ ستحتاجه في خطوة Render).
6. من نافذة Connect اختر **MySQL CLI** أو **General** لتظهر لك: HOST (مثل `gateway01.xxxx.tidbcloud.com`) والمنفذ `4000` واسم المستخدم.
7. أنشئ قاعدة باسم `shein_store`: من تبويب **Chat2Query** (أو SQL Editor) داخل اللوحة اكتب:
   `CREATE DATABASE shein_store;` ثم **Run**.
8. كوّن رابط القاعدة بهذا الشكل (سطر واحد، بدون فراغات، واستبدل الأجزاء الأربعة):

   `mysql://USER:PASSWORD@HOST:4000/shein_store?ssl={"rejectUnauthorized":true}`

---

## 2) Cloudinary (مجاني) - لتخزين صور الملابس

1. افتح https://cloudinary.com/users/register_free وسجّل.
2. من لوحة **Dashboard** انسخ ثلاث قيم: **Cloud Name** و**API Key** و**API Secret** (اضغط أيقونة العين لإظهار السر).

---

## 3) Render (مجاني) - تشغيل المتجر

1. افتح https://dashboard.render.com وسجّل بحساب GitHub (زر **Sign in with GitHub**) ووافق على الصلاحيات.
2. اضغط **New +** ثم **Web Service**.
3. اختر مستودع `shein-turbah-store` (إن لم يظهر اضغط **Configure account** وأعطِ Render إذن الوصول للمستودع).
4. املأ:
   - **Name:** `shein-turbah-store`
   - **Region:** `Singapore`
   - **Branch:** `main`
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
5. افتح قسم **Environment Variables** وأضف هذه المتغيرات الثمانية (القيم من الخطوتين 1 و2):

   | المتغير | ما يوضع فيه |
   |---|---|
   | `DATABASE_URL` | الرابط الذي كونته في نهاية خطوة TiDB |
   | `ADMIN_PASSWORD` | كلمة سر قوية من اختيارك لدخول لوحة المالك |
   | `SESSION_SECRET` | سلسلة عشوائية طويلة (30+ حرفاً، أي خلطة حروف وأرقام) |
   | `CLOUDINARY_CLOUD_NAME` | من لوحة Cloudinary |
   | `CLOUDINARY_API_KEY` | من لوحة Cloudinary |
   | `CLOUDINARY_API_SECRET` | من لوحة Cloudinary |
   | `NODE_ENV` | `production` |
   | `SEED_DEMO` | `true` لعرض منتجات تجريبية أول مرة، وبعد التجربة غيّرها إلى `false` |

6. اضغط **Create Web Service** وانتظر 3-5 دقائق.
7. إن فشل النشر افتح تبويب **Logs**: الخادم يكتب اسم أي متغير ناقص بالضبط. أصلحه من Environment وأعد Deploy.
8. بعد النجاح يظهر رابط متجرك مثل `https://shein-turbah-store.onrender.com`. افتح `/health` فيه: يجب أن ترى `"status":"ok"` و`"db":"up"`.

## 4) UptimeRobot (مجاني) - إبقاء المتجر مستيقظاً

الخطة المجانية في Render تنام بعد 15 دقيقة خمول؛ هذا يوقظها كل 5 دقائق.

1. افتح https://uptimerobot.com وسجّل مجاناً.
2. **Add New Monitor** → النوع **HTTP(s)**.
3. الاسم: `shein-store` والرابط: `https://YOUR-APP.onrender.com/health` والفترة: **5 minutes** → **Create Monitor**.

## 5) أول دخول للوحة المالك

افتح `https://YOUR-APP.onrender.com/admin` (الدور 3 يبني صفحتها؛ الرابط سيعمل بعد مرحلته) وسجّل بكلمة `ADMIN_PASSWORD`.

---

### قواعد ذهبية
- لا ترسل كلمة سر قاعدة البيانات ولا API Secret في واتساب ولا تضعها في أي ملف. تُكتب فقط في خانات Render.
- أي تغيير في المتغيرات يحتاج **Manual Deploy → Deploy latest commit** من لوحة Render ليأخذ أثره.
- النسخة الاحتياطية: من لوحة المالك زر التصدير (GET /api/admin/export) ينزّل كل البيانات JSON.
