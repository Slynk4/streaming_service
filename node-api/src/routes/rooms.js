import crypto from 'node:crypto';
import { respond } from '../envelope.js';
import { authenticateToken, requireAuth } from '../auth.js';
import { toInt, toIntList } from '../php.js';
import {
  displayName, findRoom, loadRoom, requireMember, isMember, roomPayload, touchMember,
  applyRoomState, parseStateBody, nowMs,
} from '../rooms-core.js';

const CODE = '([a-f0-9]{8,32})';

async function inviteFriends(db, room, uid, ids) {
  for (const fid of ids) {
    const ok = await db.query('SELECT 1 FROM amicizia WHERE utenteId = ? AND amicoId = ?', [uid, fid]);
    if (ok.length) await db.query('INSERT IGNORE INTO stanza_invito (stanzaId, utenteId) VALUES (?, ?)', [room.stanzaId, fid]);
  }
}

export function registerRooms(app, { db, hub }) {
  // POST /rooms.php {filmId, friendIds?}
  app.post('/rooms.php', async (req) => {
    const me = await requireAuth(db, req);
    const body = req.body;
    const filmId = toInt(body.filmId ?? 0);
    const f = await db.query('SELECT 1 FROM film WHERE filmId = ? AND eliminato_il IS NULL', [filmId]);
    if (!f.length) respond(404, { success: false, message: 'Film non trovato.' });

    // One active room per host: close the previous ones
    const old = await db.query('SELECT codice FROM stanza WHERE hostId = ? AND attiva = 1', [me.utenteId]);
    await db.query('UPDATE stanza SET attiva = 0 WHERE hostId = ?', [me.utenteId]);
    for (const o of old) hub.closeRoom(o.codice);

    const code = crypto.randomBytes(8).toString('hex');
    const s = parseStateBody(body);
    await db.query(
      `INSERT INTO stanza (codice, hostId, filmId, playing, posizione, episodio, aggiornato, aggiornatoDa)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, me.utenteId, filmId, s.playing, s.position, s.episode, nowMs(), me.utenteId],
    );
    const room = await loadRoom(db, code);
    await db.query('INSERT INTO stanza_membro (stanzaId, utenteId, last_seen) VALUES (?, ?, ?)', [room.stanzaId, me.utenteId, nowMs()]);
    await inviteFriends(db, room, me.utenteId, toIntList(body.friendIds));
    respond(201, { success: true, data: await roomPayload(db, room) });
  });

  // GET /rooms.php -> rooms of mine / friends / where I'm invited
  app.get('/rooms.php', async (req) => {
    const me = await requireAuth(db, req);
    const u = me.utenteId;
    const rows = await db.query(
      `SELECT st.codice, st.filmId, st.hostId, u.userName, u.email,
              (st.hostId = ?) AS mine,
              EXISTS(SELECT 1 FROM stanza_invito si WHERE si.stanzaId = st.stanzaId AND si.utenteId = ?) AS invited
         FROM stanza st JOIN utente u ON u.utenteId = st.hostId
        WHERE st.attiva = 1 AND (
              st.hostId = ?
           OR EXISTS(SELECT 1 FROM stanza_invito si WHERE si.stanzaId = st.stanzaId AND si.utenteId = ?)
           OR st.hostId IN (SELECT amicoId FROM amicizia WHERE utenteId = ?))
        ORDER BY st.stanzaId DESC`,
      [u, u, u, u, u],
    );
    respond(200, {
      success: true,
      data: rows.map((r) => ({
        code: r.codice,
        filmId: Number(r.filmId),
        hostId: Number(r.hostId),
        hostName: displayName(r),
        mine: Boolean(Number(r.mine)),
        invited: Boolean(Number(r.invited)),
      })),
    });
  });

  app.get(`/rooms.php/:code${CODE}`, async (req) => {
    const me = await requireAuth(db, req);
    const room = await loadRoom(db, req.params.code);
    await requireMember(db, room, me.utenteId);
    await touchMember(db, room, me.utenteId);
    respond(200, { success: true, data: await roomPayload(db, room) });
  });

  // the code is the secret: whoever has the link may join
  app.post(`/rooms.php/:code${CODE}/join`, async (req) => {
    const me = await requireAuth(db, req);
    const room = await loadRoom(db, req.params.code);
    const t = nowMs();
    await db.query(
      'INSERT INTO stanza_membro (stanzaId, utenteId, last_seen) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE last_seen = ?',
      [room.stanzaId, me.utenteId, t, t],
    );
    hub.presence(room.codice);
    respond(200, { success: true, data: await roomPayload(db, room) });
  });

  // every member can drive the player
  app.post(`/rooms.php/:code${CODE}/state`, async (req) => {
    const me = await requireAuth(db, req);
    const room = await loadRoom(db, req.params.code);
    await requireMember(db, room, me.utenteId);
    await applyRoomState(db, room, me.utenteId, req.body);
    const payload = await roomPayload(db, await loadRoom(db, req.params.code));
    hub.broadcastRaw(room.codice, { type: 'state', ...payload });
    respond(200, { success: true, data: payload });
  });

  app.post(`/rooms.php/:code${CODE}/invite`, async (req) => {
    const me = await requireAuth(db, req);
    const room = await loadRoom(db, req.params.code);
    await requireMember(db, room, me.utenteId);
    await inviteFriends(db, room, me.utenteId, toIntList(req.body.friendIds));
    respond(200, { success: true, message: 'Inviti inviati.' });
  });

  // host leaving closes the room
  app.post(`/rooms.php/:code${CODE}/leave`, async (req) => {
    const me = await requireAuth(db, req);
    const room = await loadRoom(db, req.params.code);
    if (Number(room.hostId) === me.utenteId) {
      await db.query('UPDATE stanza SET attiva = 0 WHERE stanzaId = ?', [room.stanzaId]);
      hub.closeRoom(room.codice);
    } else {
      await db.query('DELETE FROM stanza_membro WHERE stanzaId = ? AND utenteId = ?', [room.stanzaId, me.utenteId]);
      hub.presence(room.codice);
    }
    respond(200, { success: true, message: 'Hai lasciato la stanza.' });
  });

  // WebSocket: GET /rooms.php/{code}/ws?token=<bearer token>
  app.get(`/rooms.php/:code${CODE}/ws`, { websocket: true }, async (socket, req) => {
    const code = req.params.code;
    const fail = (c, reason) => socket.close(c, reason);
    try {
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const me = await authenticateToken(db, token);
      const room = await findRoom(db, code);
      if (!room) return fail(4404, 'Stanza non trovata o chiusa.');
      if (!(await isMember(db, room, me.utenteId))) return fail(4403, 'Non sei in questa stanza.');
      await hub.attach(code, room, { utenteId: me.utenteId }, socket);
    } catch (e) {
      if (e?.status === 401) return fail(4401, e.body?.message ?? 'Non autorizzato.');
      req.log.error(e);
      fail(1011, 'Errore interno.');
    }
  });
}
