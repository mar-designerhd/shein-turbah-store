'use strict';
const mysql = require('mysql2/promise');

let pool = null;

function getPool() {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL غير مضبوط');
  pool = mysql.createPool({
    uri: url,
    connectionLimit: 5,
    waitForConnections: true,
    enableKeepAlive: true,
    charset: 'utf8mb4',
    namedPlaceholders: false,
  });
  return pool;
}

async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch (_) { /* تجاهل */ }
    throw err;
  } finally {
    conn.release();
  }
}

async function ping() {
  try {
    await getPool().query('SELECT 1');
    return 'up';
  } catch (_) {
    return 'down';
  }
}

async function closePool() {
  if (pool) { await pool.end(); pool = null; }
}

module.exports = { getPool, query, withTransaction, ping, closePool };
