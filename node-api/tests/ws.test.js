import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import { mockDb, testConfig } from './helpers.js';

// tiny in-memory model of the room tables behind the mock db
function roomDb() {
  const room = { stanzaId: 1, codice: 'bbbbbbbbbbbbbbbb', hostId: 1, filmId: 2, attiva: 1, playing: 0, posizione: 0, episodio: 0, seq: 0, aggiornato: 1, aggiornatoDa: 1 };
  const seen = { 1: Date.now(), 2: Date.now() };
  const tokens = { t1: 1, t2: 2, t3: 3 };
  const users = { 1: { utenteId: 1, userName: 'Neo', email: 'n@x' }, 2: { utenteId: 2, userName: '', email: 'tri@x' } };
  const db = mockDb([
    ['SELECT utenteId, email, token_expires', (p) => (tokens[p[0]] ? [{ utenteId: tokens[p[0]], email: 'e@x', token_expires: null }] : [])],
    ['UPDATE utente SET token_expires', {}],
    ['SELECT * FROM stanza', () => (room.attiva ? [{ ...room }] : [])],
    ['SELECT 1 FROM stanza_membro', (p) => (p[1] in seen ? [{ 1: 1 }] : [])],
    ['UPDATE stanza_membro SET last_seen', (p) => { seen[p[2]] = p[0]; return {}; }],
    ['seq = seq + 1', (p) => { Object.assign(room, { playing: p[0], posizione: p[1], episodio: p[2], seq: room.seq + 1, aggiornato: p[3], aggiornatoDa: p[4] }); return {}; }],
    ['FROM stanza_membro sm', () => Object.entries(seen).map(([id, ls]) => ({ ...users[id], last_seen: ls }))],
  ]);
  return { db, room, seen };
}

const open = (url) => new Promise((resolve, reject) => {
  const ws = new WebSocket(url);
  const msgs = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    const w = waiters.findIndex((x) => x.pred(m));
    if (w >= 0) waiters.splice(w, 1)[0].res(m); else msgs.push(m);
  });
  ws.next = (pred = () => true) => new Promise((res) => {
    const i = msgs.findIndex(pred);
    if (i >= 0) res(msgs.splice(i, 1)[0]); else waiters.push({ pred, res });
  });
  ws.on('open', () => resolve(ws));
  ws.on('error', reject);
  ws.on('unexpected-response', (_, r) => reject(new Error('http ' + r.statusCode)));
  ws.closed = new Promise((r) => ws.on('close', (code) => r(code)));
});

test('websocket rooms: auth, membership, state broadcast, presence, REST->WS', async () => {
  const { db, room } = roomDb();
  const app = await buildApp({ db, config: testConfig() });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `ws://127.0.0.1:${app.server.address().port}/rooms.php/${room.codice}/ws`;

  // bad token / non member -> closed with app codes
  const bad = await open(`${base}?token=nope`);
  assert.equal(await bad.closed, 4401);
  const outsider = await open(`${base}?token=t3`);
  assert.equal(await outsider.closed, 4403);

  const a = await open(`${base}?token=t1`);
  const first = await a.next((m) => m.type === 'state');
  assert.equal(first.code, room.codice);
  assert.equal(first.members.length, 2);
  const b = await open(`${base}?token=t2`);
  await b.next((m) => m.type === 'state');

  // client message drives everyone
  a.send(JSON.stringify({ type: 'state', playing: true, position: 42.5, episode: 3 }));
  const gotB = await b.next((m) => m.type === 'state' && m.state.seq === 1);
  assert.deepEqual([gotB.state.playing, gotB.state.position, gotB.state.episode, gotB.state.updatedBy], [true, 42.5, 3, 1]);
  const gotA = await a.next((m) => m.type === 'state' && m.state.seq === 1);
  assert.equal(gotA.state.seq, 1);

  // REST POST /state also reaches sockets
  const res = await app.inject({ method: 'POST', url: `/rooms.php/${room.codice}/state`, headers: { authorization: 'Bearer t2' }, payload: { playing: false, position: 50, episode: 3 } });
  assert.equal(res.statusCode, 200);
  const viaRest = await a.next((m) => m.type === 'state' && m.state.seq === 2);
  assert.equal(viaRest.state.playing, false);

  // invalid message + ping
  a.send('not json');
  assert.equal((await a.next((m) => m.type === 'error')).type, 'error');
  a.send(JSON.stringify({ type: 'ping' }));
  assert.equal((await a.next((m) => m.type === 'pong')).type, 'pong');

  // disconnect -> presence marks the user offline immediately
  b.close();
  const p = await a.next((m) => m.type === 'presence' && m.members.find((x) => x.utenteId === 2)?.online === false);
  assert.equal(p.members.find((x) => x.utenteId === 1).online, true);

  // host leaves via REST -> sockets get 'closed'
  const left = await app.inject({ method: 'POST', url: `/rooms.php/${room.codice}/leave`, headers: { authorization: 'Bearer t1' } });
  assert.equal(left.statusCode, 200);
  assert.equal((await a.next((m) => m.type === 'closed')).code, room.codice);
  assert.equal(await a.closed, 4410);
  await app.close();
});

test('smoke over real HTTP: /healthz and 401', async () => {
  const app = await buildApp({ db: { query: async () => [] }, config: testConfig() });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  assert.equal((await fetch(base + '/healthz')).status, 200);
  const r = await fetch(base + '/film.php');
  assert.equal(r.status, 401);
  assert.equal((await r.json()).success, false);
  assert.equal((await fetch(base + '/rooms.php/abcdef12', { headers: { authorization: 'Bearer x' } })).status, 401);
  assert.equal((await fetch(base + '/nothing')).status, 404);
  await app.close();
});
