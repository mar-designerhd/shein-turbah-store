'use strict';
// دخول المالك: كلمة سر من ADMIN_PASSWORD (لا تُخزن في القاعدة)، مقارنة بزمن ثابت،
// جلسة بكوكي HMAC موقّع httpOnly، وتحديد محاولات الدخول (5 فاشلة = إغلاق 15 دقيقة).

const crypto = require('crypto');
const rateLimit = require('./rateLimit');

const COOKIE_NAME = 'shein_admin';
const SESSION_HOURS = 12;
const loginLimiter = rateLimit.makeLimiter({ maxFails: 5, windowMs: 15 * 60 * 1000 });

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest();
}

function safeEqual(a, b) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function sign(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

function makeSessionToken(secret) {
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ a: 1, iat: now, exp: now + SESSION_HOURS * 3600 })).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

function verifySessionToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEqual(sign(payload, secret), sig)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (_) { return null; }
  if (!data || typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) return null;
  return data;
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_HOURS * 3600 * 1000,
    path: '/',
  };
}

// رسائل خطأ مختلفة ومفهومة (درس CloGen رقم 3)
function loginHandler(req, res) {
  const ip = req.ip || 'unknown';
  const lock = loginLimiter.check(ip);
  if (!lock.allowed) {
    return res.status(429).json({ error: { code: 'TOO_MANY_ATTEMPTS', message: 'محاولات دخول كثيرة. انتظر 15 دقيقة ثم حاول مجدداً.' } });
  }
  const { password } = req.body || {};
  if (typeof password !== 'string' || password.length === 0 || password.length > 200) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'أدخل كلمة السر.' } });
  }
  const expected = process.env.ADMIN_PASSWORD || '';
  const ok = safeEqual(sha256(password), sha256(expected));
  if (!ok) {
    loginLimiter.fail(ip);
    return res.status(401).json({ error: { code: 'BAD_CREDENTIALS', message: 'كلمة السر غير صحيحة.' } });
  }
  loginLimiter.reset(ip);
  res.cookie(COOKIE_NAME, makeSessionToken(process.env.SESSION_SECRET), cookieOptions());
  return res.json({ ok: true });
}

function logoutHandler(req, res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  return res.json({ ok: true });
}

function requireAdmin(req, res, next) {
  const token = req.cookies ? req.cookies[COOKIE_NAME] : null;
  const session = token && verifySessionToken(token, process.env.SESSION_SECRET || '');
  if (!session) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'الجلسة منتهية أو غير موجودة. سجّل الدخول من جديد.' } });
  }
  req.admin = session;
  return next();
}

module.exports = { loginHandler, logoutHandler, requireAdmin, makeSessionToken, verifySessionToken, safeEqual, COOKIE_NAME };
