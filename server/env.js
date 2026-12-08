'use strict';
// التحقق من متغيرات البيئة عند الإقلاع (درس CloGen رقم 2):
// يكتب أسماء الناقص بوضوح في السجل ويتوقف. لا يطبع أي قيمة أبداً.

const REQUIRED = [
  'DATABASE_URL',
  'ADMIN_PASSWORD',
  'SESSION_SECRET',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
];

function envStatus() {
  const status = {};
  for (const name of REQUIRED) status[name] = Boolean(process.env[name] && process.env[name].trim());
  status.NODE_ENV = true;
  status.PORT = true;
  return status;
}

function missingEnv() {
  return REQUIRED.filter((name) => !process.env[name] || !process.env[name].trim());
}

// يعيد { ok, missing }. عند exitOnError يكتب الأسماء ويتوقف بكود 1.
function validateEnv({ exitOnError = true, logger = console } = {}) {
  const missing = missingEnv();
  if (missing.length === 0) return { ok: true, missing: [] };
  logger.error(`[startup] متغيرات بيئة ناقصة (${missing.length}): ${missing.join(', ')}`);
  if (exitOnError) process.exit(1);
  return { ok: false, missing };
}

module.exports = { REQUIRED, envStatus, missingEnv, validateEnv };
