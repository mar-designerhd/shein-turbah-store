'use strict';
// تحقق من المدخلات برسائل عربية محددة لكل حقل (درس CloGen رقم 3)

class ValidationError extends Error {
  constructor(message, field) {
    super(message);
    this.code = 'VALIDATION';
    this.field = field || null;
    this.status = 400;
  }
}

function str(v, field, { min = 0, max = 255, label, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ValidationError(`${label} مطلوب.`, field);
    return '';
  }
  if (typeof v !== 'string') throw new ValidationError(`${label} يجب أن يكون نصاً.`, field);
  const t = v.trim();
  if (required && t.length < min) throw new ValidationError(`${label} قصير جداً (الحد الأدنى ${min}).`, field);
  if (t.length > max) throw new ValidationError(`${label} طويل جداً (الحد الأقصى ${max} حرف).`, field);
  return t;
}

function int(v, field, { min = 0, max = Number.MAX_SAFE_INTEGER, label, required = true, defaultValue } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ValidationError(`${label} مطلوب.`, field);
    return defaultValue;
  }
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  if (!Number.isInteger(n)) throw new ValidationError(`${label} يجب أن يكون رقماً صحيحاً.`, field);
  if (n < min) throw new ValidationError(`${label} لا يمكن أن يكون أقل من ${min}.`, field);
  if (n > max) throw new ValidationError(`${label} أكبر من الحد المسموح (${max}).`, field);
  return n;
}

function phone(v, field = 'customer_phone', label = 'رقم الجوال') {
  if (v === undefined || v === null || String(v).trim() === '') throw new ValidationError(`${label} مطلوب.`, field);
  const t = String(v).trim();
  if (!/^\+?\d+$/.test(t)) throw new ValidationError(`${label} غير صحيح؛ أرقام فقط.`, field);
  const digits = t.replace(/\D/g, '').length;
  if (digits < 7 || digits > 15) throw new ValidationError(`${label} غير صحيح؛ من 7 إلى 15 خانة.`, field);
  return t;
}

function oneOf(v, allowed, field, label) {
  if (!allowed.includes(v)) throw new ValidationError(`${label} غير معروف. القيم المسموحة: ${allowed.join('، ')}.`, field);
  return v;
}

module.exports = { ValidationError, str, int, phone, oneOf };
