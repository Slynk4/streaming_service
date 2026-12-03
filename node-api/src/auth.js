import crypto from 'node:crypto';
import { respond } from './envelope.js';
import { TOKEN_TTL_HOURS } from './config.js';
import { formatDateTime, parseDateTime } from './php.js';

export function getBearerToken(headers) {
  const h = headers.authorization;
  if (typeof h !== 'string') return '';
  const m = /Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : '';
}

export function newToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function expiryFromNow(now = Date.now()) {
  return formatDateTime(new Date(now + TOKEN_TTL_HOURS * 3600 * 1000));
}

/**
 * Validates an opaque token against utente.token with a rolling 48h expiry.
 * Throws ApiResponse(401) on failure. Returns {utenteId, email}.
 */
export async function authenticateToken(db, token, now = Date.now()) {
  if (!token) {
    respond(401, { success: false, message: 'Token mancante. Header richiesto: Authorization: Bearer <token>' });
  }
  const rows = await db.query('SELECT utenteId, email, token_expires FROM utente WHERE token = ? LIMIT 1', [token]);
  const user = rows[0];
  if (!user) respond(401, { success: false, message: 'Token non valido.' });

  if (user.token_expires != null && parseDateTime(user.token_expires) < now) {
    await db.query('UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = ?', [user.utenteId]);
    respond(401, { success: false, message: 'Token scaduto. Effettua nuovamente il login.' });
  }

  await db.query('UPDATE utente SET token_expires = ? WHERE utenteId = ?', [expiryFromNow(now), user.utenteId]);
  return { utenteId: Number(user.utenteId), email: user.email };
}

export function requireAuth(db, req) {
  return authenticateToken(db, getBearerToken(req.headers));
}
