'use strict';
// مشغّل migrations (درس CloGen رقم 4): ملفات SQL مرقمة في server/migrations،
// كل جملة مفصولة بسطر "--> statement-breakpoint" (TiDB يرفض الجمل المتعددة)،
// تُطبَّق تلقائياً عند الإقلاع وتُسجل في جدول _migrations. آمن على قاعدة فارغة
// ولا يعيد ما طُبق.

const fs = require('fs');
const path = require('path');
const { getPool } = require('./db');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const BREAKPOINT = /^\s*-->\s*statement-breakpoint\s*$/m;

function splitStatements(sql) {
  return sql
    .split(BREAKPOINT)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

async function ensureMigrationsTable(conn) {
  await conn.query(
    `CREATE TABLE IF NOT EXISTS _migrations (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
}

async function runMigrations(logger = console) {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await ensureMigrationsTable(conn);
    const [appliedRows] = await conn.query('SELECT name FROM _migrations');
    const applied = new Set(appliedRows.map((r) => r.name));
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const ran = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      const statements = splitStatements(sql);
      for (const stmt of statements) {
        await conn.query(stmt);
      }
      await conn.query('INSERT INTO _migrations (name) VALUES (?)', [file]);
      ran.push(file);
      logger.log(`[migrate] طُبق: ${file} (${statements.length} جملة)`);
    }
    if (ran.length === 0) logger.log('[migrate] لا جديد؛ القاعدة محدثة');
    return ran;
  } finally {
    conn.release();
  }
}

module.exports = { runMigrations, splitStatements };
