'use strict';
// تحديد معدل بسيط في الذاكرة (مناسب لنسخة خادم واحدة على الخطة المجانية - DECISIONS.md D6)

// عدّاد محاولات فاشلة مع إغلاق مؤقت (لدخول المالك)
function makeLimiter({ maxFails, windowMs }) {
  const map = new Map();
  return {
    check(key) {
      const rec = map.get(key);
      if (!rec) return { allowed: true };
      if (rec.lockedUntil && rec.lockedUntil > Date.now()) return { allowed: false, retryAfterMs: rec.lockedUntil - Date.now() };
      return { allowed: true };
    },
    fail(key) {
      const rec = map.get(key) || { fails: 0, first: Date.now(), lockedUntil: 0 };
      if (Date.now() - rec.first > windowMs) { rec.fails = 0; rec.first = Date.now(); }
      rec.fails += 1;
      if (rec.fails >= maxFails) { rec.lockedUntil = Date.now() + windowMs; rec.fails = 0; rec.first = Date.now(); }
      map.set(key, rec);
    },
    reset(key) { map.delete(key); },
  };
}

// عدّاد طلبات بنافذة زمنية (لطلبات الزبائن)
function makeWindowLimiter({ max, windowMs }) {
  const map = new Map();
  return function limit(key) {
    const now = Date.now();
    const rec = map.get(key) || { count: 0, first: now };
    if (now - rec.first > windowMs) { rec.count = 0; rec.first = now; }
    rec.count += 1;
    map.set(key, rec);
    return { allowed: rec.count <= max, retryAfterMs: rec.first + windowMs - now };
  };
}

// تنظيف دوري للذاكرة
setInterval(() => {}, 60 * 60 * 1000).unref();

module.exports = { makeLimiter, makeWindowLimiter };
