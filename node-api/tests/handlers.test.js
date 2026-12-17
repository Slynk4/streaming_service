import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { app, mockDb, authHandlers, AUTH } from './helpers.js';

const json = (res) => JSON.parse(res.body);

test('401 without token / invalid token', async () => {
  const a = await app(mockDb());
  let res = await a.inject('/film.php');
  assert.equal(res.statusCode, 401);
  assert.equal(json(res).message, 'Token mancante. Header richiesto: Authorization: Bearer <token>');
  res = await a.inject({ url: '/friends.php', headers: AUTH });
  assert.equal(res.statusCode, 401);
  assert.equal(json(res).message, 'Token non valido.');
  await a.close();
});

test('expired token is cleared and rejected', async () => {
  const db = mockDb([['SELECT utenteId, email, token_expires', [{ utenteId: 1, email: 'a@b.it', token_expires: '2000-01-01 00:00:00' }]]]);
  const a = await app(db);
  const res = await a.inject({ url: '/login.php/profile', headers: AUTH });
  assert.equal(res.statusCode, 401);
  assert.match(json(res).message, /scaduto/);
  assert.ok(db.calls.some((c) => c.sql.startsWith('UPDATE utente SET token = NULL')));
  await a.close();
});

test('rolling expiry + profile', async () => {
  const db = mockDb(authHandlers(5));
  const a = await app(db);
  const res = await a.inject({ url: '/login.php/profile', headers: AUTH });
  assert.deepEqual(json(res).data, { utenteId: 5, email: 'a@b.it', userName: null });
  const upd = db.calls.find((c) => c.sql.startsWith('UPDATE utente SET token_expires'));
  assert.match(upd.params[0], /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  assert.equal(upd.params[1], 5);
  await a.close();
});

test('register: validation, conflict, success stores $2y$ hash', async () => {
  let db = mockDb();
  let a = await app(db);
  let res = await a.inject({ method: 'POST', url: '/login.php/register', payload: { email: 'bad', pass: '123' } });
  assert.equal(res.statusCode, 422);
  assert.deepEqual(json(res).errors, ['email non valida.', 'pass deve avere almeno 6 caratteri.']);
  await a.close();

  db = mockDb([['COUNT(*)', [{ n: 1 }]]]);
  a = await app(db);
  res = await a.inject({ method: 'POST', url: '/login.php/register', payload: { email: 'a@b.it', pass: 'secret1' } });
  assert.equal(res.statusCode, 409);
  await a.close();

  db = mockDb([['COUNT(*)', [{ n: 0 }]], ['INSERT INTO utente', { insertId: 42 }]]);
  a = await app(db);
  res = await a.inject({ method: 'POST', url: '/login.php/register', payload: { email: 'a@b.it', pass: 'secret1' } });
  assert.equal(res.statusCode, 201);
  assert.deepEqual(json(res).data, { utenteId: 42, email: 'a@b.it' });
  assert.match(db.calls.at(-1).params[1], /^\$2y\$10\$/);
  await a.close();
});

test('login: success sets signed httpOnly cookie, session restores it, wrong password 401', async () => {
  const hash = (await bcrypt.hash('secret1', 4)).replace('$2b$', '$2y$');
  let stored = null;
  const db = mockDb([
    ['SELECT utenteId, email, passwoard', [{ utenteId: 3, email: 'a@b.it', passwoard: hash }]],
    ['UPDATE utente SET token = ?', (p) => { stored = { token: p[0], token_expires: p[1] }; return {}; }],
    ['SELECT utenteId, email, token, token_expires', () => [{ utenteId: 3, email: 'a@b.it', ...stored }]],
  ]);
  const a = await app(db);

  let res = await a.inject({ method: 'POST', url: '/login.php/login', payload: { email: 'a@b.it', pass: 'wrong' } });
  assert.equal(res.statusCode, 401);

  res = await a.inject({ method: 'POST', url: '/login.php/login', payload: { email: ' a@b.it ', pass: 'secret1' } });
  assert.equal(res.statusCode, 200);
  const body = json(res);
  assert.equal(body.data.token.length, 64);
  const setCookie = res.headers['set-cookie'];
  assert.match(setCookie, /^auth=/);
  assert.match(setCookie, /HttpOnly/);

  const cookie = setCookie.split(';')[0];
  res = await a.inject({ url: '/login.php/session', headers: { cookie } });
  assert.equal(res.statusCode, 200);
  assert.equal(json(res).data.token, body.data.token);

  // tampered cookie
  res = await a.inject({ url: '/login.php/session', headers: { cookie: cookie.slice(0, -3) + 'xyz' } });
  assert.equal(res.statusCode, 401);
  res = await a.inject('/login.php/session');
  assert.equal(res.statusCode, 401);
  assert.equal(json(res).message, 'Sessione non valida o scaduta.');
  await a.close();
});

test('list users is disabled in production unless ALLOW_LIST_USERS', async () => {
  const rows = [{ utenteId: 1, email: 'a@b.it' }];
  let a = await app(mockDb([['FROM utente ORDER', rows]]), { allowListUsers: false });
  let res = await a.inject('/login.php');
  assert.equal(res.statusCode, 403);
  assert.equal(json(res).data, null);
  await a.close();
  a = await app(mockDb([['FROM utente ORDER', rows]]), { allowListUsers: true });
  res = await a.inject('/login.php/');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(json(res).meta, { count: 1 });
  assert.deepEqual(json(res).data, rows);
  await a.close();
});

test('CORS: echo origin with credentials, OPTIONS 204', async () => {
  const a = await app(mockDb());
  const res = await a.inject({ method: 'OPTIONS', url: '/film.php', headers: { origin: 'https://x.test' } });
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['access-control-allow-origin'], 'https://x.test');
  assert.equal(res.headers['access-control-allow-credentials'], 'true');
  assert.equal(res.headers['access-control-allow-methods'], 'GET,POST,PUT,DELETE,OPTIONS');
  assert.equal(res.headers['access-control-allow-headers'], 'Origin,X-Requested-With,Content-Type,Accept,Authorization');
  await a.close();
});

test('unknown routes and db errors map to envelopes without leaks', async () => {
  const boom = Object.assign(new Error('secret SQL detail'), { code: 'ER_BAD_FIELD_ERROR', errno: 1054 });
  const a = await app(mockDb([['SELECT genere', () => { throw boom; }], ...authHandlers()]));
  let res = await a.inject({ url: '/film.php/nope', headers: AUTH });
  assert.equal(res.statusCode, 404);
  assert.ok(json(res).meta.routes);
  res = await a.inject({ url: '/film.php/genre', headers: AUTH });
  assert.equal(res.statusCode, 500);
  assert.equal(json(res).message, 'Database error.');
  assert.ok(!res.body.includes('secret'));
  res = await a.inject({ method: 'POST', url: '/login.php/login', headers: { 'content-type': 'application/json' }, payload: '{bad json' });
  assert.equal(res.statusCode, 400);
  await a.close();
});

test('body limit 1MB -> 413', async () => {
  const a = await app(mockDb());
  const res = await a.inject({ method: 'POST', url: '/login.php/login', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ email: 'x'.repeat(1_100_000) }) });
  assert.equal(res.statusCode, 413);
  await a.close();
});

test('film list: enrichment from disk, pagination params, preference sort', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'up-'));
  const films = path.join(root, 'films');
  await fs.mkdir(path.join(films, 'Matrix'), { recursive: true });
  await fs.writeFile(path.join(films, 'Matrix', 'Matrix.mp4'), 'x');
  await fs.writeFile(path.join(films, 'Matrix', 'Matrix.m3u8'), 'x');
  await fs.mkdir(path.join(films, 'Show', 'ep2'), { recursive: true });
  await fs.mkdir(path.join(films, 'Show', 'ep10'), { recursive: true });
  await fs.writeFile(path.join(films, 'Show', 'ep2', 'S01E02.mkv'), 'x');
  await fs.writeFile(path.join(films, 'Show', 'ep10', 'S01E10.mkv'), 'x');

  let listSql;
  const db = mockDb([
    ...authHandlers(),
    ['SELECT COUNT(*) AS n FROM film', [{ n: 3 }]],
    ['LIMIT ? OFFSET ?', (p, sql) => { listSql = p; return [
      { filmId: 1, durataFilm: 100, phath: 'Matrix.mp4', watchlist: 1, durataVista: 5, genere: 'Azione, Drama' },
      { filmId: 2, durataFilm: 50, phath: 'Show', watchlist: 0, durataVista: 0, genere: 'Comico' },
      { filmId: 3, durataFilm: 50, phath: 'Missing.mp4', watchlist: 0, durataVista: 0, genere: null },
    ]; }],
    ['SELECT preferenze', [{ preferenze: { Comico: 5 } }]],
  ]);
  const a = await app(db, { uploadRoot: root });
  const res = await a.inject({ url: '/film.php?limit=500&offset=-4', headers: { ...AUTH, host: 'h.test' } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(listSql, [1, 100, 0]);
  const b = json(res);
  assert.deepEqual(b.meta, { total: 3, limit: 100, offset: 0, count: 3 });
  assert.deepEqual(b.data.map((f) => f.filmId), [2, 1, 3]); // Comico preferred
  const show = b.data[0];
  assert.equal(show.isSerie, true);
  assert.deepEqual(show.episodes.map((e) => [e.index, e.filename]), [[0, 'S01E02.mkv'], [1, 'S01E10.mkv']]);
  assert.equal(show.episodes[0].sourceUrl, 'http://h.test/uploads/films/Show/ep2/S01E02.mkv');
  const matrix = b.data[1];
  assert.equal(matrix.uploaded, true);
  assert.equal(matrix.hlsUrl, 'http://h.test/uploads/films/Matrix/Matrix.m3u8');
  assert.equal(matrix.watchlist, true);
  assert.deepEqual(matrix.generi, ['Azione', 'Drama']);
  const missing = b.data[2];
  assert.equal(missing.uploaded, false);
  assert.equal(missing.sourceUrl, null);
  await a.close();
  await fs.rm(root, { recursive: true });
});

test('sync inserts new entries and skips known folders', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'up-'));
  const films = path.join(root, 'films');
  await fs.mkdir(path.join(films, 'Old'), { recursive: true });
  await fs.writeFile(path.join(films, 'Old', 'Old.mp4'), 'x');
  await fs.writeFile(path.join(films, 'Old_seg_0.ts'), 'x');
  await fs.writeFile(path.join(films, 'Old_0.ts'), 'x');
  await fs.mkdir(path.join(films, 'NewFilm'));
  await fs.mkdir(path.join(films, 'dandadan_mp4')); // serie folder of the film stored as dandadan.mp4
  await fs.writeFile(path.join(films, 'new.mp4'), 'x');
  await fs.writeFile(path.join(films, 'junk.ts'), 'x');
  await fs.writeFile(path.join(films, '.hidden'), 'x');

  const db = mockDb([...authHandlers(), ['SELECT phath FROM film WHERE', [{ phath: 'Old.mp4' }]], ['SELECT phath FROM film', [{ phath: 'Old.mp4' }, { phath: 'x/NewFilm/' }, { phath: 'dandadan.mp4' }]]]);
  const a = await app(db, { uploadRoot: root });
  let res = await a.inject({ method: 'POST', url: '/film.php/sync', headers: AUTH });
  assert.equal(res.statusCode, 200);
  assert.equal(json(res).meta.added, 1); // new.mp4 only: Old is the upload dir of Old.mp4, NewFilm known by basename
  const ins = db.calls.filter((c) => c.sql.startsWith('INSERT INTO film'));
  assert.deepEqual(ins.map((c) => c.params), [['new.mp4']]);

  await a.close();
  await fs.rm(root, { recursive: true });
});

test('film create validation and success; update uses positional params', async () => {
  const db = mockDb([...authHandlers(), ['INSERT INTO film', { insertId: 9 }], ['SELECT genereId', []], ['INSERT INTO genere', { insertId: 4 }], ['COUNT(*)', [{ n: 1 }]]]);
  const a = await app(db);
  let res = await a.inject({ method: 'POST', url: '/film.php', headers: AUTH, payload: { durataFilm: -1, watchlist: 'maybe' } });
  assert.equal(res.statusCode, 422);
  assert.deepEqual(json(res).errors, ['durataFilm deve essere un numero positivo.', 'phath e obbligatorio.', 'watchlist deve essere true o false.']);

  res = await a.inject({ method: 'POST', url: '/film.php', headers: AUTH, payload: { durataFilm: '90.5', phath: 'a b.mp4', watchlist: true, durataVista: 3, generi: ['Azione'] } });
  assert.equal(res.statusCode, 201);
  const d = json(res).data;
  assert.equal(d.filmId, 9);
  assert.equal(d.durataFilm, 90.5);
  assert.equal(d.sourcePath, 'uploads/films/a_b/a%20b.mp4');
  assert.equal(d.hlsFilename, 'a b.m3u8');
  assert.equal(d.genere, 'Azione');
  assert.ok(db.calls.some((c) => c.sql.startsWith('INSERT INTO watchlist')));

  res = await a.inject({ method: 'PUT', url: '/film.php/9', headers: AUTH, payload: {} });
  assert.equal(res.statusCode, 400);
  res = await a.inject({ method: 'PUT', url: '/film.php/9', headers: AUTH, payload: { durataVista: 12, watchlist: true } });
  assert.equal(res.statusCode, 200);
  const up = db.calls.find((c) => c.sql.includes('ON DUPLICATE KEY UPDATE durataVista = ?'));
  assert.deepEqual(up.params, [1, 9, 12, 12]);
  assert.ok(!db.calls.some((c) => c.sql.includes('VALUES(')));
  await a.close();
});

test('rooms REST: create, state broadcasts, 403 for non members, bad code 404', async () => {
  const room = { stanzaId: 1, codice: 'aaaaaaaaaaaaaaaa', hostId: 1, filmId: 2, playing: 0, posizione: 0, episodio: 0, seq: 0, aggiornato: 1, aggiornatoDa: 1 };
  let member = true;
  const db = mockDb([
    ...authHandlers(1),
    ['SELECT 1 FROM film', [{ 1: 1 }]],
    ['SELECT codice FROM stanza WHERE hostId', []],
    ['SELECT * FROM stanza', [room]],
    ['SELECT 1 FROM stanza_membro', () => (member ? [{ 1: 1 }] : [])],
    ['SELECT u.utenteId, u.userName', [{ utenteId: 1, userName: 'Neo', email: 'n@x', last_seen: Date.now() }]],
    ['SELECT 1 FROM amicizia', [{ 1: 1 }]],
  ]);
  const a = await app(db);
  let res = await a.inject({ method: 'POST', url: '/rooms.php', headers: AUTH, payload: { filmId: 2, friendIds: [7, 'x'] } });
  assert.equal(res.statusCode, 201);
  assert.equal(json(res).data.members[0].online, true);
  assert.ok(db.calls.some((c) => c.sql.startsWith('INSERT IGNORE INTO stanza_invito') && c.params[1] === 7));

  res = await a.inject({ method: 'POST', url: '/rooms.php/aaaaaaaaaaaaaaaa/state', headers: AUTH, payload: { playing: true, position: 3.5, episode: 1 } });
  assert.equal(res.statusCode, 200);
  const upd = db.calls.find((c) => c.sql.includes('seq = seq + 1'));
  assert.deepEqual([upd.params[0], upd.params[1], upd.params[2], upd.params[4], upd.params[5]], [1, 3.5, 1, 1, 1]);

  member = false;
  res = await a.inject({ url: '/rooms.php/aaaaaaaaaaaaaaaa', headers: AUTH });
  assert.equal(res.statusCode, 403);
  assert.equal(json(res).message, 'Non sei in questa stanza.');
  res = await a.inject({ url: '/rooms.php/ZZZ', headers: AUTH });
  assert.equal(res.statusCode, 404);
  assert.equal(json(res).message, 'Route non trovata.');
  await a.close();
});

test('friends: link, accept self -> 422, delete', async () => {
  const db = mockDb([
    ...authHandlers(1),
    ['SELECT codice FROM invito_amico', [{ codice: 'abc' }]],
    ['FROM invito_amico i', (p) => (p[0] === 'me' ? [{ utenteId: 1, userName: null, email: 'a@b' }] : [{ utenteId: 2, userName: 'Zed', email: 'z@b' }])],
  ]);
  const a = await app(db);
  let res = await a.inject({ url: '/friends.php/link', headers: AUTH });
  assert.deepEqual(json(res).data, { code: 'abc' });
  res = await a.inject({ method: 'POST', url: '/friends.php/accept', headers: AUTH, payload: { code: 'me' } });
  assert.equal(res.statusCode, 422);
  res = await a.inject({ method: 'POST', url: '/friends.php/accept', headers: AUTH, payload: { code: 'x' } });
  assert.deepEqual(json(res).data, { utenteId: 2, name: 'Zed' });
  res = await a.inject({ method: 'DELETE', url: '/friends.php/2', headers: AUTH });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(db.calls.at(-1).params, [1, 2, 2, 1]);
  await a.close();
});

test('imdb proxy with injected fetch (no envelope)', async () => {
  const fetchImpl = async () => ({ json: async () => ({ d: [{ id: 'tt9', l: 'Film' }] }) });
  const a = await buildAppWithFetch(fetchImpl);
  let res = await a.inject('/imdb.php?q=film');
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'public, max-age=86400');
  assert.equal(json(res).ok, true);
  assert.equal(json(res).description[0]['#IMDB_ID'], 'tt9');
  res = await a.inject('/imdb.php?q=');
  assert.deepEqual(json(res), { ok: true, description: [] });
  await a.close();
  const bad = await buildAppWithFetch(async () => { throw new Error('net'); });
  res = await bad.inject('/imdb.php?q=x');
  assert.equal(res.statusCode, 502);
  assert.equal(json(res).error_message, 'IMDb non raggiungibile');
  await bad.close();
});

import { buildApp } from '../src/app.js';
import { testConfig } from './helpers.js';
const buildAppWithFetch = (fetchImpl) => buildApp({ db: mockDb(), config: testConfig(), fetchImpl });

test('profile: update username validates and stores', async () => {
  const db = mockDb(authHandlers(5));
  const a = await app(db);
  let res = await a.inject({ method: 'PUT', url: '/login.php/profile', headers: AUTH, payload: { userName: '  ' } });
  assert.equal(res.statusCode, 422);
  res = await a.inject({ method: 'PUT', url: '/login.php/profile', headers: AUTH, payload: { userName: 'x'.repeat(21) } });
  assert.equal(res.statusCode, 422);
  res = await a.inject({ method: 'PUT', url: '/login.php/profile', headers: AUTH, payload: { userName: ' Mario ' } });
  assert.equal(res.statusCode, 200);
  assert.equal(json(res).data.userName, 'Mario');
  const upd = db.calls.find((c) => c.sql.startsWith('UPDATE utente SET userName'));
  assert.deepEqual(upd.params, ['Mario', 5]);
  await a.close();
});

test('password change: wrong current -> 403, ok -> stores $2y$ hash', async () => {
  const hash = await bcrypt.hash('oldpass1', 4);
  const db = mockDb([...authHandlers(5), ['SELECT passwoard', [{ passwoard: hash }]]]);
  const a = await app(db);
  const url = '/login.php/password';
  let res = await a.inject({ method: 'POST', url, headers: AUTH, payload: { current: 'nope', next: 'newpass1' } });
  assert.equal(res.statusCode, 403);
  res = await a.inject({ method: 'POST', url, headers: AUTH, payload: { current: 'oldpass1', next: '123' } });
  assert.equal(res.statusCode, 422);
  res = await a.inject({ method: 'POST', url, headers: AUTH, payload: { current: 'oldpass1', next: 'newpass1' } });
  assert.equal(res.statusCode, 200);
  const upd = db.calls.find((c) => c.sql.startsWith('UPDATE utente SET passwoard'));
  assert.match(upd.params[0], /^\$2y\$10\$/);
  assert.equal(upd.params[1], 5);
  await a.close();
});
