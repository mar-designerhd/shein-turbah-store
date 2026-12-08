# متجر شي إن التربة للتخفيضات (نسخة الويب)

متجر إلكتروني صغير لمركز ملابس في التربة (تعز، اليمن). الزبون يتصفح من الجوال،
يضيف للسلة، ويرسل الطلب عبر واتساب، والدفع عند الاستلام. المالك يرفع الملابس
من جواله عبر لوحة تحكم بسيطة.

## البنية

- `server/` خادم Node.js 20 + Express + mysql2 (قاعدة TiDB Serverless)، يقدّم الـAPI والواجهة معاً.
- `client/` واجهة React + Vite (تُبنى إلى `client/dist` ويقدّمها الخادم).
- `server/migrations/` ملفات SQL مرقمة تُطبَّق تلقائياً عند الإقلاع.
- `docs/API.md` توثيق نقاط الـAPI. `docs/SETUP_AR.md` خطوات النشر نقرة بنقرة.
- `COORDINATION.md` سجل المهام الحي بين المساعدين. `DECISIONS.md` القرارات التقنية.

## التشغيل محلياً

```bash
cp .env.example .env   # املأ القيم
npm install
npm run build          # يبني الواجهة إلى client/dist
npm start              # يشغّل الخادم على المنفذ PORT
npm test               # الاختبارات الآلية (تحتاج DATABASE_URL لقاعدة اختبار فارغة)
```

## النشر (Render)

خدمة Web Service واحدة باسم `shein-turbah-store` (منطقة Singapore):
- Build: `npm install && npm run build`
- Start: `npm start`
- المتغيرات في لوحة Environment (انظر `.env.example` و `docs/SETUP_AR.md`).

## قواعد صارمة

- لا أسرار في المستودع أبداً؛ الأسرار في متغيرات بيئة Render فقط.
- لا دمج في `main` إلا بقرار المشرف وموافقة مروان. فرع لكل مهمة: `roleX/<المهمة>`.
- لا تُعطَّل أي اختبارات أو فحوص أمان؛ يُصلَح السبب.
