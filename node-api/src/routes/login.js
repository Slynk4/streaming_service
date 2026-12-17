import bcrypt from 'bcryptjs';
import { respond } from '../envelope.js';
import { requireAuth, newToken, expiryFromNow } from '../auth.js';
import { hashPassword, verifyPassword } from '../password.js';
import { phpTrim, toStr, strlen, parseDateTime } from '../php.js';
import { withTx } from '../db.js';

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
// real bcrypt hash used to equalise timing for unknown users
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 10);

export const COOKIE_NAME = 'auth';

export function registerLogin(app, { db, config }) {
  const cookieOpts = () => ({
    path: '/',
    httpOnly: true,
    signed: true,
    sameSite: config.cookieSameSite,
    secure: config.cookieSecure,
  });
  const setSession = (reply, auth) =>
    reply.setCookie(COOKIE_NAME, JSON.stringify(auth), { ...cookieOpts(), maxAge: 48 * 3600 });
  const clearSession = (reply) => reply.clearCookie(COOKIE_NAME, cookieOpts());

  const readSession = (req) => {
    const raw = req.cookies?.[COOKIE_NAME];
    if (!raw) return null;
    const u = req.unsignCookie(raw);
    if (!u.valid) return null;
    try {
      const v = JSON.parse(u.value);
      return v && typeof v === 'object' && v.token ? v : null;
    } catch {
      return null;
    }
  };

  // GET /login.php -> list users (disabled in production unless ALLOW_LIST_USERS=1)
  app.get('/login.php', async () => {
    if (!config.allowListUsers) respond(403, { success: false, message: 'Operazione non consentita.' });
    const users = await db.query('SELECT utenteId, email FROM utente ORDER BY utenteId ASC');
    respond(200, { success: true, count: users.length, data: users });
  });

  app.post('/login.php/register', async (req) => {
    const body = req.body;
    const email = phpTrim(body.email);
    const password = toStr(body.pass);

    const errors = [];
    if (email === '') errors.push('email e obbligatoria.');
    else if (!EMAIL_RE.test(email) || email.length > 50) errors.push('email non valida.');
    if (password === '') errors.push('pass e obbligatoria.');
    else if (strlen(password) < 6) errors.push('pass deve avere almeno 6 caratteri.');
    else if (strlen(password) > 72) errors.push('pass deve avere al massimo 72 caratteri.');
    if (errors.length) respond(422, { success: false, message: 'Validazione fallita.', errors });

    const rows = await db.query('SELECT COUNT(*) AS n FROM utente WHERE email = ?', [email]);
    if (Number(rows[0].n) > 0) respond(409, { success: false, message: 'Email gia registrata.' });

    const hash = await hashPassword(password);
    const res = await db.query('INSERT INTO utente (email, passwoard) VALUES (?, ?)', [email, hash]);
    respond(201, {
      success: true,
      message: 'Utente registrato con successo.',
      data: { utenteId: Number(res.insertId), email },
    });
  });

  app.post('/login.php/login', async (req, reply) => {
    const body = req.body;
    const email = phpTrim(body.email);
    const password = toStr(body.pass);
    if (email === '' || password === '') {
      respond(400, { success: false, message: 'email e pass sono obbligatorie.' });
    }

    const rows = await db.query('SELECT utenteId, email, passwoard FROM utente WHERE email = ? LIMIT 1', [email]);
    const user = rows[0];
    const ok = await verifyPassword(password, user ? user.passwoard : DUMMY_HASH);
    if (!user || !ok) respond(401, { success: false, message: 'Credenziali non valide.' });

    const token = newToken();
    const expiresAt = expiryFromNow();
    await db.query('UPDATE utente SET token = ?, token_expires = ? WHERE utenteId = ?', [token, expiresAt, user.utenteId]);

    const auth = { utenteId: Number(user.utenteId), email: user.email, token, token_expires: expiresAt };
    setSession(reply, auth);
    respond(200, { success: true, message: 'Login effettuato.', data: { token, token_expires: expiresAt, utenteId: auth.utenteId, email: auth.email } });
  });

  // GET /login.php/session -> restores the login from the signed httpOnly cookie
  app.get('/login.php/session', async (req, reply) => {
    const invalid = () => respond(401, { success: false, message: 'Sessione non valida o scaduta.' });
    const sess = readSession(req);
    if (!sess) invalid();

    const rows = await db.query('SELECT utenteId, email, token, token_expires FROM utente WHERE utenteId = ? LIMIT 1', [Number(sess.utenteId)]);
    const user = rows[0];
    if (!user || !user.token || user.token !== String(sess.token) ||
        (user.token_expires != null && parseDateTime(user.token_expires) < Date.now())) {
      clearSession(reply);
      invalid();
    }
    const auth = { utenteId: Number(user.utenteId), email: user.email, token: user.token, token_expires: user.token_expires };
    setSession(reply, auth);
    respond(200, { success: true, message: 'Sessione attiva.', data: auth });
  });

  app.post('/login.php/logout', async (req, reply) => {
    const me = await requireAuth(db, req);
    await db.query('UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = ?', [me.utenteId]);
    clearSession(reply);
    respond(200, { success: true, message: 'Logout effettuato.' });
  });

  app.get('/login.php/profile', async (req) => {
    const me = await requireAuth(db, req);
    const rows = await db.query('SELECT userName FROM utente WHERE utenteId = ? LIMIT 1', [me.utenteId]);
    respond(200, { success: true, data: { utenteId: me.utenteId, email: me.email, userName: rows[0]?.userName ?? null } });
  });

  // PUT /login.php/profile { userName } -> change display name (max 20 chars)
  app.put('/login.php/profile', async (req) => {
    const me = await requireAuth(db, req);
    const userName = phpTrim(req.body?.userName);
    if (userName === '') respond(422, { success: false, message: 'Validazione fallita.', errors: ['userName e obbligatorio.'] });
    if (strlen(userName) > 20) respond(422, { success: false, message: 'Validazione fallita.', errors: ['userName deve avere al massimo 20 caratteri.'] });
    await db.query('UPDATE utente SET userName = ? WHERE utenteId = ?', [userName, me.utenteId]);
    respond(200, { success: true, message: 'Username aggiornato.', data: { utenteId: me.utenteId, email: me.email, userName } });
  });

  // POST /login.php/password { current, next } -> change password (keeps current session)
  app.post('/login.php/password', async (req) => {
    const me = await requireAuth(db, req);
    const current = toStr(req.body?.current);
    const next = toStr(req.body?.next);
    const errors = [];
    if (current === '') errors.push('current e obbligatoria.');
    if (next === '') errors.push('next e obbligatoria.');
    else if (strlen(next) < 6) errors.push('La nuova password deve avere almeno 6 caratteri.');
    else if (strlen(next) > 72) errors.push('La nuova password deve avere al massimo 72 caratteri.');
    if (errors.length) respond(422, { success: false, message: 'Validazione fallita.', errors });
    const rows = await db.query('SELECT passwoard FROM utente WHERE utenteId = ? LIMIT 1', [me.utenteId]);
    if (!(await verifyPassword(current, rows[0]?.passwoard))) {
      respond(403, { success: false, message: 'Password attuale errata.' });
    }
    await db.query('UPDATE utente SET passwoard = ? WHERE utenteId = ?', [await hashPassword(next), me.utenteId]);
    respond(200, { success: true, message: 'Password aggiornata.' });
  });

  app.delete('/login.php/account', async (req, reply) => {
    const me = await requireAuth(db, req);
    // watchlist has no ON DELETE CASCADE: the PHP version failed with 500 for users with a watchlist
    await withTx(db, async (tx) => {
      await tx.query('DELETE FROM watchlist WHERE utenteId = ?', [me.utenteId]);
      await tx.query('DELETE FROM utente WHERE utenteId = ?', [me.utenteId]);
    });
    clearSession(reply);
    respond(200, { success: true, message: 'Account eliminato.' });
  });
}
