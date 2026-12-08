'use strict';
// نقطة الإقلاع: تحقق المتغيرات أولاً (درس CloGen رقم 2)، ثم migrations، ثم البذور، ثم الإصغاء.

const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');

const { validateEnv, envStatus } = require('./env');
const { runMigrations } = require('./migrate');
const { seedCore, seedDemo } = require('./seed');
const db = require('./db');
const { ValidationError } = require('./validate');

const pkg = require('../package.json');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // خلف بروكسي Render

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https://res.cloudinary.com', 'https://placehold.co'],
        connectSrc: ["'self'", 'https://api.cloudinary.com'],
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // فحص الصحة: حالة القاعدة + المتغيرات (true/false فقط دون قيم) + نسخة البناء
  app.get('/health', async (req, res) => {
    const dbState = await db.ping();
    const payload = {
      status: dbState === 'up' ? 'ok' : 'degraded',
      db: dbState,
      env: envStatus(),
      version: process.env.RENDER_GIT_COMMIT || pkg.version,
      uptime_seconds: Math.floor(process.uptime()),
    };
    res.status(dbState === 'up' ? 200 : 503).json(payload);
  });

  app.use('/api', require('./routes/public'));
  app.use('/api/admin', require('./routes/admin'));

  // أي مسار API غير معروف
  app.use('/api', (req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'هذا المسار غير موجود.' } });
  });

  // الواجهة المبنية + fallback لمسارات SPA
  const distDir = path.join(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, {
      index: 'index.html',
      setHeaders(res, filePath) {
        if (/[.-][a-f0-9]{8,}\.(js|css|png|jpg|webp|woff2?)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    }));
    app.get('*', (req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => {
      res.status(503).send('<html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font-family:sans-serif;text-align:center;padding:3rem">الواجهة غير مبنية بعد. شغّل: npm run build</body></html>');
    });
  }

  // معالج الأخطاء: الخادم يسجل السبب الحقيقي، والعميل يقرأ عربية مفهومة
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ValidationError) {
      return res.status(err.status || 400).json({ error: { code: err.code, message: err.message, field: err.field } });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'BAD_JSON', message: 'صيغة البيانات المرسلة غير صحيحة.' } });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'حجم البيانات المرسلة أكبر من المسموح.' } });
    }
    console.error('[error]', req.method, req.path, err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'حدث خطأ في الخادم. حاول مجدداً بعد قليل.' } });
  });

  return app;
}

async function start() {
  validateEnv({ exitOnError: true });
  await runMigrations();
  await seedCore();
  await seedDemo();
  const port = Number(process.env.PORT) || 3000;
  const app = createApp();
  const server = app.listen(port, () => {
    console.log(`[startup] متجر شي إن التربة يعمل على المنفذ ${port} (نسخة ${pkg.version})`);
  });
  return server;
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[startup] فشل الإقلاع:', err);
    process.exit(1);
  });
}

module.exports = { createApp, start };
