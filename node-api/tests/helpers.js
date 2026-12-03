import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

export function testConfig(over = {}) {
  return { ...loadConfig({ COOKIE_SECRET: 'test-secret', UPLOAD_ROOT: '/nonexistent-uploads' }), ...over };
}

/**
 * Mock db: handlers is an array of [substring|RegExp, result | fn(params, sql)].
 * First match wins. All calls are recorded in db.calls.
 */
export function mockDb(handlers = []) {
  const db = {
    calls: [],
    async query(sql, params = []) {
      db.calls.push({ sql, params });
      for (const [m, res] of handlers) {
        if (typeof m === 'string' ? sql.includes(m) : m.test(sql)) return typeof res === 'function' ? res(params, sql) : res;
      }
      return [];
    },
  };
  return db;
}

export const authRow = (id = 1, email = 'a@b.it') => ({ utenteId: id, email, token_expires: null });
export const AUTH = { authorization: 'Bearer tok' };
export const authHandlers = (id = 1) => [
  ['SELECT utenteId, email, token_expires FROM utente WHERE token', [authRow(id)]],
  ['UPDATE utente SET token_expires', { affectedRows: 1 }],
];

export async function app(db, over) {
  return buildApp({ db, config: testConfig(over) });
}
