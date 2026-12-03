import crypto from 'node:crypto';
import { respond } from '../envelope.js';
import { requireAuth } from '../auth.js';
import { phpTrim } from '../php.js';
import { displayName } from '../rooms-core.js';
import { withTx } from '../db.js';

export async function ensureFriendCode(db, uid) {
  const rows = await db.query('SELECT codice FROM invito_amico WHERE utenteId = ?', [uid]);
  if (rows[0]) return rows[0].codice;
  const code = crypto.randomBytes(10).toString('hex');
  await db.query('INSERT IGNORE INTO invito_amico (utenteId, codice) VALUES (?, ?)', [uid, code]);
  const again = await db.query('SELECT codice FROM invito_amico WHERE utenteId = ?', [uid]);
  return again[0]?.codice ?? code;
}

export function registerFriends(app, { db }) {
  app.get('/friends.php', async (req) => {
    const me = await requireAuth(db, req);
    const rows = await db.query(
      `SELECT u.utenteId, u.userName, u.email,
              (SELECT st.codice FROM stanza st
                WHERE st.hostId = u.utenteId AND st.attiva = 1
                ORDER BY st.stanzaId DESC LIMIT 1) AS roomCode,
              (SELECT st.filmId FROM stanza st
                WHERE st.hostId = u.utenteId AND st.attiva = 1
                ORDER BY st.stanzaId DESC LIMIT 1) AS roomFilmId
         FROM amicizia a JOIN utente u ON u.utenteId = a.amicoId
        WHERE a.utenteId = ? ORDER BY u.userName, u.email`,
      [me.utenteId],
    );
    respond(200, {
      success: true,
      data: rows.map((u) => ({
        utenteId: Number(u.utenteId),
        name: displayName(u),
        roomCode: u.roomCode ?? null,
        roomFilmId: u.roomFilmId != null ? Number(u.roomFilmId) : null,
      })),
    });
  });

  app.get('/friends.php/link', async (req) => {
    const me = await requireAuth(db, req);
    respond(200, { success: true, data: { code: await ensureFriendCode(db, me.utenteId) } });
  });

  app.post('/friends.php/accept', async (req) => {
    const me = await requireAuth(db, req);
    const code = phpTrim(req.body.code);
    const rows = await db.query(
      `SELECT u.utenteId, u.userName, u.email FROM invito_amico i
         JOIN utente u ON u.utenteId = i.utenteId WHERE i.codice = ?`,
      [code],
    );
    const friend = rows[0];
    if (!friend) respond(404, { success: false, message: 'Link amico non valido.' });
    const fid = Number(friend.utenteId);
    if (fid === me.utenteId) respond(422, { success: false, message: 'Non puoi aggiungere te stesso.' });

    await withTx(db, async (tx) => {
      await tx.query('INSERT IGNORE INTO amicizia (utenteId, amicoId) VALUES (?, ?)', [me.utenteId, fid]);
      await tx.query('INSERT IGNORE INTO amicizia (utenteId, amicoId) VALUES (?, ?)', [fid, me.utenteId]);
    });
    respond(200, { success: true, message: 'Amico aggiunto.', data: { utenteId: fid, name: displayName(friend) } });
  });

  app.delete('/friends.php/:id(\\d+)', async (req) => {
    const me = await requireAuth(db, req);
    const fid = Number(req.params.id);
    await db.query(
      'DELETE FROM amicizia WHERE (utenteId = ? AND amicoId = ?) OR (utenteId = ? AND amicoId = ?)',
      [me.utenteId, fid, fid, me.utenteId],
    );
    respond(200, { success: true, message: 'Amico rimosso.' });
  });
}
