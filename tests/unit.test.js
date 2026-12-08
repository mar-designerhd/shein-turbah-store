'use strict';
// اختبارات وحدات لا تحتاج قاعدة بيانات
const { test } = require('node:test');
const assert = require('node:assert');

const { splitStatements } = require('../server/migrate');
const { safeEqual } = require('../server/auth');
const { ValidationError, str, int, phone } = require('../server/validate');

test('splitStatements يفصل على علامة breakpoint ويهمل الفراغ', () => {
  const sql = 'CREATE TABLE a (id INT);\n--> statement-breakpoint\nCREATE TABLE b (id INT);\n--> statement-breakpoint\n';
  const parts = splitStatements(sql);
  assert.strictEqual(parts.length, 2);
  assert.match(parts[0], /CREATE TABLE a/);
  assert.match(parts[1], /CREATE TABLE b/);
});

test('safeEqual يقارن بزمن ثابت', () => {
  assert.strictEqual(safeEqual('abc', 'abc'), true);
  assert.strictEqual(safeEqual('abc', 'abd'), false);
  assert.strictEqual(safeEqual('abc', 'abcd'), false);
});

test('التحقق: نصوص وأرقام وجوال برسائل عربية', () => {
  assert.strictEqual(str(' مرحبا ', 'f', { min: 2, max: 10, label: 'الحقل' }), 'مرحبا');
  assert.throws(() => str('', 'f', { label: 'الحقل' }), ValidationError);
  assert.throws(() => int('١٢x', 'f', { label: 'الحقل' }), ValidationError);
  assert.strictEqual(int('42', 'f', { label: 'الحقل' }), 42);
  assert.strictEqual(phone('777123456'), '777123456');
  assert.throws(() => phone('abc'), /غير صحيح/);
  assert.throws(() => phone('123'), /غير صحيح/);
});
