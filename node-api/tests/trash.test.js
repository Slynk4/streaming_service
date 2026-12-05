import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { app, mockDb, authHandlers, AUTH } from './helpers.js';
import { filmPaths, episodePaths, serieDirNameOf, purgeExpired } from '../src/trash.js';

const json = (res) => JSON.parse(res.body);
const exists = (p) => fs.access(p).then(() => true, () => false);

async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trash-'));
  const films = path.join(root, 'films');
  // series folder with two episode folders (+ hls), and a film stored as x.mp4 with BOTH x/ and x_mp4/ folders
  await fs.mkdir(path.join(films, 'dandadan_mp4', 'ep_15'), { recursive: true });
  await fs.mkdir(path.join(films, 'dandadan_mp4', 'ep_16'), { recursive: true });
  for (const [d, f] of [['ep_15', 'ep_15'], ['ep_16', 'ep_16']]) {
    await fs.writeFile(path.join(films, 'dandadan_mp4', d, f + '.mp4'), 'v');
    await fs.writeFile(path.join(films, 'dandadan_mp4', d, f + '.m3u8'), 'h');
    await fs.writeFile(path.join(films, 'dandadan_mp4', d, f + '_000.ts'), 't');
  }
  await fs.mkdir(path.join(films, 'x'), { recursive: true });
  await fs.mkdir(path.join(films, 'x_mp4'), { recursive: true });
  await fs.writeFile(path.join(films, 'x', 'x.mp4'), 'v');
  await fs.writeFile(path.join(films, 'x_mp4', 'leftover.txt'), 'v');
  await fs.writeFile(path.join(films, 'x_seg_000.ts'), 't');
  return { root, films, trash: path.join(root, '.trash') };
}

/** stateful mock of the few tables the trash code touches */
function trashDb(extra = []) {
  const st = { cestino: [], nextId: 5, filmDeleted: new Set(), films: { 4: { phath: 'dandadan_mp4' }, 9: { phath: 'x.mp4' } } };
  const db = mockDb([
    ...authHandlers(),
    ['SELECT phath FROM film WHERE filmId = ?', (p) => (st.films[p[0]] && !st.filmDeleted.has(p[0]) ? [st.films[p[0]]] : [])],
    ['INSERT INTO cestino', (p, sql) => { const id = st.nextId++; st.cestino.push({ cestinoId: id, tipo: /'episodio'/.test(sql) ? 'episodio' : 'film', filmId: p[0], nome: p[1], percorsi: p[2] }); return { insertId: id }; }],
    ['UPDATE film SET eliminato_il = NOW()', (p) => { st.filmDeleted.add(p[0]); return { affectedRows: 1 }; }],
    ['UPDATE film SET eliminato_il = NULL', (p) => { st.filmDeleted.delete(p[0]); return { affectedRows: 1 }; }],
    ['SELECT tipo, filmId, percorsi FROM cestino', (p) => st.cestino.filter((c) => c.cestinoId === p[0])],
    ['DELETE FROM cestino WHERE cestinoId = ?', (p) => { st.cestino = st.cestino.filter((c) => c.cestinoId !== p[0]); return { affectedRows: 1 }; }],
    [/FROM cestino c JOIN film f/, () => st.cestino.map((c) => ({ ...c, phath: st.films[c.filmId].phath, secondi: 86000 }))],
    ...extra,
  ]);
  return { db, st };
}

test('helpers: series folder name and what belongs to a film/episode', async () => {
  const { root, films } = await setup();
  assert.equal(serieDirNameOf('dandadan.mp4'), 'dandadan_mp4');
  assert.equal(serieDirNameOf('dandadan_mp4'), 'dandadan_mp4');
  assert.deepEqual((await filmPaths(films, 'x.mp4')).sort(), ['x', 'x_mp4', 'x_seg_000.ts'].sort()); // both folders + segment
  assert.deepEqual(await filmPaths(films, '../etc'), []);
  assert.deepEqual(await episodePaths(films, 'dandadan_mp4', 'ep_15.mp4'), ['dandadan_mp4/ep_15']);
  assert.deepEqual(await episodePaths(films, 'dandadan_mp4', 'nope.mp4'), []);
  assert.deepEqual(await episodePaths(films, 'dandadan_mp4', '../../x.mp4'), []);
  assert.deepEqual(await episodePaths(films, 'dandadan_mp4', 'ep_15.txt'), []);
  await fs.rm(root, { recursive: true });
});

test('delete film moves everything to .trash (not erased) and restore puts it back', async () => {
  const { root, films, trash } = await setup();
  const { db, st } = trashDb();
  const a = await app(db, { uploadRoot: root });

  let res = await a.inject({ method: 'DELETE', url: '/film.php/9', headers: AUTH });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(json(res).data.cestinoId, 5);
  assert.equal(json(res).data.hours, 24);
  assert.equal(await exists(path.join(films, 'x')), false);
  assert.equal(await exists(path.join(films, 'x_mp4')), false);
  assert.equal(await exists(path.join(films, 'x_seg_000.ts')), false);
  assert.equal(await exists(path.join(trash, '5', 'x', 'x.mp4')), true);   // moved, not deleted
  assert.equal(await exists(path.join(trash, '5', 'x_mp4', 'leftover.txt')), true);
  assert.ok(db.calls.some((c) => c.sql.startsWith('UPDATE film SET eliminato_il = NOW()')));
  assert.ok(db.calls.some((c) => c.sql.startsWith('UPDATE stanza SET attiva = 0')));
  assert.ok(!db.calls.some((c) => /^DELETE FROM film\b/.test(c.sql)), 'rows must be kept for 24 h');

  res = await a.inject({ url: '/film.php/trash', headers: AUTH });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(json(res).data.map((r) => [r.cestinoId, r.type, r.name]), [[5, 'film', 'x.mp4']]);
  assert.equal(json(res).data[0].secondsLeft, 86000);

  res = await a.inject({ method: 'POST', url: '/film.php/trash/5/restore', headers: AUTH });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(await exists(path.join(films, 'x', 'x.mp4')), true);
  assert.equal(await exists(path.join(films, 'x_mp4', 'leftover.txt')), true);
  assert.equal(await exists(path.join(trash, '5')), false);
  assert.equal(st.filmDeleted.has(9), false);
  assert.equal(st.cestino.length, 0);
  await a.close();
  await fs.rm(root, { recursive: true });
});

test('delete one episode: only that folder moves; restore; conflict and unknown cases', async () => {
  const { root, films, trash } = await setup();
  const { db } = trashDb();
  const a = await app(db, { uploadRoot: root });

  let res = await a.inject({ method: 'DELETE', url: '/film.php/4/episodes?filename=ep_15.mp4', headers: AUTH });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(await exists(path.join(films, 'dandadan_mp4', 'ep_15')), false);
  assert.equal(await exists(path.join(films, 'dandadan_mp4', 'ep_16', 'ep_16.mp4')), true); // untouched
  assert.equal(await exists(path.join(trash, '5', 'dandadan_mp4', 'ep_15', 'ep_15.m3u8')), true);
  assert.ok(!db.calls.some((c) => c.sql.startsWith('UPDATE film SET eliminato_il = NOW()')), 'the series itself stays');

  res = await a.inject({ method: 'DELETE', url: '/film.php/4/episodes?filename=ep_15.mp4', headers: AUTH });
  assert.equal(res.statusCode, 404); // already gone
  res = await a.inject({ method: 'DELETE', url: '/film.php/4/episodes?filename=../../x.mp4', headers: AUTH });
  assert.equal(res.statusCode, 404);
  res = await a.inject({ method: 'DELETE', url: '/film.php/77/episodes?filename=ep_15.mp4', headers: AUTH });
  assert.equal(res.statusCode, 404);

  // something re-uploaded under the same name in the meantime -> restore refuses (409) and keeps the trash copy
  await fs.mkdir(path.join(films, 'dandadan_mp4', 'ep_15'));
  res = await a.inject({ method: 'POST', url: '/film.php/trash/5/restore', headers: AUTH });
  assert.equal(res.statusCode, 409);
  assert.equal(await exists(path.join(trash, '5', 'dandadan_mp4', 'ep_15', 'ep_15.mp4')), true);
  await fs.rmdir(path.join(films, 'dandadan_mp4', 'ep_15'));
  res = await a.inject({ method: 'POST', url: '/film.php/trash/5/restore', headers: AUTH });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(await exists(path.join(films, 'dandadan_mp4', 'ep_15', 'ep_15.mp4')), true);

  res = await a.inject({ method: 'POST', url: '/film.php/trash/999/restore', headers: AUTH });
  assert.equal(res.statusCode, 404);
  await a.close();
  await fs.rm(root, { recursive: true });
});

test('purge removes expired items for good (files + rows) and leaves the rest', async () => {
  const { root, trash } = await setup();
  await fs.mkdir(path.join(trash, '7', 'x'), { recursive: true });
  await fs.writeFile(path.join(trash, '7', 'x', 'x.mp4'), 'v');
  await fs.mkdir(path.join(trash, '8'), { recursive: true });
  const db = mockDb([
    ['SELECT cestinoId, tipo, filmId FROM cestino WHERE scade_il <= NOW()', [{ cestinoId: 7, tipo: 'film', filmId: 9 }]],
    [/^(DELETE|BEGIN|COMMIT|START)/, { affectedRows: 1 }],
  ]);
  db.transaction = async (fn) => fn({ query: (s, p) => db.query(s, p) });
  const n = await purgeExpired(db, { uploadRoot: root }, null);
  assert.equal(n, 1);
  assert.equal(await exists(path.join(trash, '7')), false);
  assert.equal(await exists(path.join(trash, '8')), true); // not expired -> untouched
  const sqls = db.calls.map((c) => c.sql);
  assert.ok(sqls.includes('DELETE FROM watchlist WHERE filmId = ?'));
  assert.ok(sqls.includes('DELETE FROM film WHERE filmId = ?'));
  assert.ok(sqls.includes('DELETE FROM cestino WHERE cestinoId = ?'));
  await fs.rm(root, { recursive: true });
});

test('a trashed film is hidden: list/get filter eliminato_il, rooms refuse it', async () => {
  const db = mockDb([...authHandlers(), ['SELECT COUNT(*) AS n FROM film', [{ n: 0 }]]]);
  const a = await app(db);
  await a.inject({ url: '/film.php', headers: AUTH });
  await a.inject({ url: '/film.php/9', headers: AUTH });
  await a.inject({ method: 'POST', url: '/rooms.php', headers: AUTH, payload: { filmId: 9 } });
  const sqls = db.calls.map((c) => c.sql);
  assert.ok(sqls.some((s) => s.includes('COUNT(*) AS n FROM film WHERE eliminato_il IS NULL')));
  assert.ok(sqls.some((s) => s.includes('WHERE f.eliminato_il IS NULL')));
  assert.ok(sqls.some((s) => s.includes('f.filmId = ? AND f.eliminato_il IS NULL')));
  assert.ok(sqls.some((s) => s.includes('SELECT 1 FROM film WHERE filmId = ? AND eliminato_il IS NULL')));
  await a.close();
});
