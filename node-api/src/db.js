import mysql from 'mysql2/promise';

/**
 * Wraps a mysql2 pool into the tiny interface handlers depend on:
 *   db.query(sql, params) -> rows[] for SELECT, {insertId, affectedRows} for writes
 *   db.transaction(async (tx) => ...) -> tx has the same query()
 * All values are bound as parameters (positional ?).
 */
export function createDb(dbConfig) {
  const pool = mysql.createPool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
    charset: 'utf8mb4',
    allowPublicKeyRetrieval: !!dbConfig.allowPublicKeyRetrieval,
    waitForConnections: true,
    connectionLimit: dbConfig.connectionLimit,
    dateStrings: true,
  });
  return {
    async query(sql, params = []) {
      const [res] = await pool.query(sql, params);
      return res;
    },
    async transaction(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const tx = {
          async query(sql, params = []) {
            const [res] = await conn.query(sql, params);
            return res;
          },
        };
        const out = await fn(tx);
        await conn.commit();
        return out;
      } catch (e) {
        try { await conn.rollback(); } catch { /* ignore */ }
        throw e;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Runs fn in a transaction when the db supports it (mocks may not). */
export function withTx(db, fn) {
  return typeof db.transaction === 'function' ? db.transaction(fn) : fn(db);
}
