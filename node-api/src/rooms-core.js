import { respond } from './envelope.js';
import { ROOM_ONLINE_MS } from './config.js';
import { isEmpty, toFloat, toInt } from './php.js';

export const nowMs = () => Date.now();

export function displayName(u) {
  const n = String(u.userName ?? '').trim();
  return n !== '' ? n : String(u.email ?? '').split('@')[0];
}

/** Pure mapping of DB rows to the roomPayload() shape. */
export function mapRoomPayload(room, memberRows, now) {
  return {
    code: room.codice,
    hostId: Number(room.hostId),
    filmId: Number(room.filmId),
    members: memberRows.map((u) => ({
      utenteId: Number(u.utenteId),
      name: displayName(u),
      online: now - Number(u.last_seen) < ROOM_ONLINE_MS,
    })),
    serverNow: now,
    state: {
      playing: Boolean(Number(room.playing)),
      position: Number(room.posizione),
      episode: Number(room.episodio),
      seq: Number(room.seq),
      updatedAt: Number(room.aggiornato),
      updatedBy: room.aggiornatoDa != null ? Number(room.aggiornatoDa) : null,
    },
  };
}

/** Normalises a state body {playing, position, episode} as PHP did. */
export function parseStateBody(b) {
  return {
    playing: !isEmpty(b.playing) ? 1 : 0,
    position: Math.max(0, toFloat(b.position ?? 0)),
    episode: Math.max(0, toInt(b.episode ?? 0)),
  };
}

export async function findRoom(db, code) {
  const rows = await db.query('SELECT * FROM stanza WHERE codice = ? AND attiva = 1', [code]);
  return rows[0] ?? null;
}

export async function loadRoom(db, code) {
  const room = await findRoom(db, code);
  if (!room) respond(404, { success: false, message: 'Stanza non trovata o chiusa.' });
  return room;
}

export async function isMember(db, room, uid) {
  const rows = await db.query('SELECT 1 FROM stanza_membro WHERE stanzaId = ? AND utenteId = ?', [room.stanzaId, uid]);
  return rows.length > 0;
}

export async function requireMember(db, room, uid) {
  if (!(await isMember(db, room, uid))) respond(403, { success: false, message: 'Non sei in questa stanza.' });
}

export async function roomPayload(db, room, now = nowMs()) {
  const members = await db.query(
    `SELECT u.utenteId, u.userName, u.email, sm.last_seen
       FROM stanza_membro sm JOIN utente u ON u.utenteId = sm.utenteId
      WHERE sm.stanzaId = ? ORDER BY sm.last_seen DESC`,
    [room.stanzaId],
  );
  return mapRoomPayload(room, members, now);
}

export async function touchMember(db, room, uid, t = nowMs()) {
  await db.query('UPDATE stanza_membro SET last_seen = ? WHERE stanzaId = ? AND utenteId = ?', [t, room.stanzaId, uid]);
}

/** Applies shared player state; every member may drive. */
export async function applyRoomState(db, room, uid, body) {
  const s = parseStateBody(body);
  await db.query(
    `UPDATE stanza SET playing = ?, posizione = ?, episodio = ?,
            seq = seq + 1, aggiornato = ?, aggiornatoDa = ?
      WHERE stanzaId = ?`,
    [s.playing, s.position, s.episode, nowMs(), uid, room.stanzaId],
  );
}
