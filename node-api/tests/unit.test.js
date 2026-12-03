import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { buildEnvelope, parseJsonBody } from '../src/envelope.js';
import { normalizeGenresPayload } from '../src/genres.js';
import {
  extractEpisodeNumber, computePreferenceScore, isSeriePhath, buildPublicBaseUrl, decodePrefs,
} from '../src/streaming.js';
import { buildHlsFilename, buildFilmDirName, buildFilmDirCandidates } from '../src/video-utils.js';
import { mapRoomPayload, parseStateBody, displayName } from '../src/rooms-core.js';
import { verifyPassword, hashPassword } from '../src/password.js';
import { filterBool, isNumeric, rawurlencode, toIntList, formatDateTime, parseDateTime } from '../src/php.js';
import { pLimit, mapLimit } from '../src/plimit.js';
import { imdbUrl, mapImdb } from '../src/routes/imdb.js';
import { notFoundBody } from '../src/app.js';

test('envelope: defaults and success flag', () => {
  assert.deepEqual(buildEnvelope(200, { data: 1 }).payload, { success: true, message: null, data: 1, errors: null, meta: null });
  assert.equal(buildEnvelope(404, { message: 'x' }).payload.success, false);
  assert.equal(buildEnvelope(500, { success: true }).payload.success, true);
});

test('envelope: unknown keys go to meta, error -> errors[]', () => {
  const { payload } = buildEnvelope(200, { success: true, count: 2, total: 5, data: [] });
  assert.deepEqual(payload.meta, { count: 2, total: 5 });
  assert.deepEqual(buildEnvelope(500, { error: 'boom' }).payload.errors, ['boom']);
  assert.deepEqual(buildEnvelope(422, { errors: ['a', 'b'], error: 'z' }).payload.errors, ['a', 'b']);
  assert.equal(buildEnvelope(422, { errors: 'notarray' }).payload.errors, null);
});

test('parseJsonBody is lenient like getJsonBody', () => {
  assert.deepEqual(parseJsonBody('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonBody('nope'), {});
  assert.deepEqual(parseJsonBody('[1,2]'), {});
  assert.deepEqual(parseJsonBody(''), {});
});

test('genre normalisation', () => {
  assert.deepEqual(normalizeGenresPayload({ generi: [' A ', 'A', '', 'B', 3] }), ['A', 'B', '3']);
  assert.deepEqual(normalizeGenresPayload({ genere: '  Drama ' }), ['Drama']);
  assert.deepEqual(normalizeGenresPayload({ genere: '   ' }), []);
  assert.deepEqual(normalizeGenresPayload({ generi: 'x', genere: 'Y' }), ['Y']);
  assert.deepEqual(normalizeGenresPayload({}), []);
});

test('route 404 bodies by prefix', () => {
  assert.ok(notFoundBody('/login.php/nope').public_routes);
  assert.ok(notFoundBody('/film.php/x?y=1').routes);
  assert.deepEqual(notFoundBody('/zzz'), { success: false, message: 'Route non trovata.' });
});

test('episode number extraction', () => {
  assert.equal(extractEpisodeNumber('Show.S01E07.mkv'), 7);
  assert.equal(extractEpisodeNumber('episode_12.mp4'), 12);
  assert.equal(extractEpisodeNumber('Ep 3 final.mp4'), 3);
  assert.equal(extractEpisodeNumber('05 - intro.mp4'), 5);
  assert.equal(extractEpisodeNumber('abc 42 def.mp4'), 42);
  assert.equal(extractEpisodeNumber('noNumbers.mkv'), Number.MAX_SAFE_INTEGER);
});

test('preference scoring', () => {
  const prefs = { Azione: 3, Drama: 1 };
  assert.equal(computePreferenceScore('Azione, Drama, Altro', prefs), 4);
  assert.equal(computePreferenceScore('', prefs), 0);
  assert.equal(computePreferenceScore('Azione', {}), 0);
  assert.equal(computePreferenceScore('toString', decodePrefs('{"a":1}')), 0);
  assert.deepEqual({ ...decodePrefs({ x: 2 }) }, { x: 2 });
  assert.deepEqual({ ...decodePrefs('garbage') }, {});
});

test('video utils', () => {
  assert.equal(buildHlsFilename('movie.mp4'), 'movie.m3u8');
  assert.equal(buildHlsFilename('noext'), 'noext.m3u8');
  assert.equal(buildFilmDirName('My Movie (2020).mp4'), 'My_Movie__2020_');
  assert.equal(buildFilmDirName('è.mp4'), '__'); // PHP works on bytes
  assert.equal(buildFilmDirName('.mp4'), 'film');
  assert.deepEqual(buildFilmDirCandidates('My_Movie 1.mp4'), ['My_Movie 1', 'My_Movie_1', 'My-Movie-1', 'MyMovie1']);
  assert.equal(isSeriePhath('film.mkv'), false);
  assert.equal(isSeriePhath('Breaking Bad'), true);
  assert.equal(isSeriePhath('x.ts'), true);
});

test('public base url', () => {
  assert.equal(buildPublicBaseUrl({ host: 'a.b' }), 'http://a.b/');
  assert.equal(buildPublicBaseUrl({ host: 'a.b', 'x-forwarded-proto': 'https' }), 'https://a.b/');
  assert.equal(buildPublicBaseUrl({ host: 'a.b', 'cf-visitor': '{"scheme":"https"}' }), 'https://a.b/');
  assert.equal(buildPublicBaseUrl({}, { publicBaseUrl: 'https://x/' }), 'https://x/');
});

test('room payload mapping', () => {
  const room = { codice: 'abc123ab', hostId: '1', filmId: 9, playing: 1, posizione: 12.5, episodio: 2, seq: 7, aggiornato: 1000, aggiornatoDa: null };
  const members = [
    { utenteId: 1, userName: 'Neo', email: 'n@x.it', last_seen: 99000 },
    { utenteId: 2, userName: '', email: 'trinity@x.it', last_seen: 80000 },
  ];
  const p = mapRoomPayload(room, members, 100000);
  assert.deepEqual(p, {
    code: 'abc123ab', hostId: 1, filmId: 9,
    members: [{ utenteId: 1, name: 'Neo', online: true }, { utenteId: 2, name: 'trinity', online: false }],
    serverNow: 100000,
    state: { playing: true, position: 12.5, episode: 2, seq: 7, updatedAt: 1000, updatedBy: null },
  });
  assert.equal(displayName({ userName: null, email: 'q@w.e' }), 'q');
});

test('state body parsing', () => {
  assert.deepEqual(parseStateBody({ playing: true, position: '5.5', episode: '2' }), { playing: 1, position: 5.5, episode: 2 });
  assert.deepEqual(parseStateBody({ playing: '0', position: -3, episode: -1 }), { playing: 0, position: 0, episode: 0 });
  assert.deepEqual(parseStateBody({}), { playing: 0, position: 0, episode: 0 });
});

test('password: verifies a real PHP $2y$ hash', async () => {
  // produced by PHP: password_hash('segreto123', PASSWORD_DEFAULT) equivalent ($2y$ == $2a$ algorithm)
  const phpHash = (await bcrypt.hash('segreto123', 10)).replace(/^\$2[ab]\$/, '$2y$');
  assert.match(phpHash, /^\$2y\$10\$/);
  assert.equal(await verifyPassword('segreto123', phpHash), true);
  assert.equal(await verifyPassword('sbagliata', phpHash), false);
  // well-known PHP docs hash for 'rasmuslerdorf'
  assert.equal(await verifyPassword('rasmuslerdorf', '$2y$07$BCryptRequires22Chrcte/VlQH0piJtjXl.0t1XkA8pw9dMXTpOq'), true);
  assert.equal(await verifyPassword('x', 'not-a-hash'), false);
  const mine = await hashPassword('abcdef');
  assert.match(mine, /^\$2y\$10\$/);
  assert.equal(await verifyPassword('abcdef', mine), true);
});

test('php helpers', () => {
  assert.equal(filterBool('true'), true);
  assert.equal(filterBool('off'), false);
  assert.equal(filterBool('maybe'), null);
  assert.equal(filterBool(2), null);
  assert.equal(isNumeric('1e3'), true);
  assert.equal(isNumeric('abc'), false);
  assert.equal(isNumeric(true), false);
  assert.equal(rawurlencode("a b(1)'"), 'a%20b%281%29%27');
  assert.deepEqual(toIntList(['3', 0, 'x', 3, 4]), [3, 4]);
  assert.deepEqual(toIntList('5'), [5]);
  const d = new Date(2026, 0, 2, 3, 4, 5);
  assert.equal(formatDateTime(d), '2026-01-02 03:04:05');
  assert.equal(parseDateTime('2026-01-02 03:04:05'), d.getTime());
});

test('pLimit bounds concurrency and keeps order', async () => {
  let active = 0, peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
    active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return n * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12]);
  assert.equal(peak, 2);
  assert.equal(await pLimit(1)(() => 'x'), 'x');
});

test('imdb mapping', () => {
  assert.equal(imdbUrl('Matrix Reloaded'), 'https://v3.sg.media-imdb.com/suggestion/m/matrix%20reloaded.json');
  const out = mapImdb({ d: [{ id: 'tt1', l: 'A', y: 1999, i: { imageUrl: 'u' }, s: 'x' }, { id: 'nm2', l: 'P' }, { l: 'noid' }] });
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], { '#TITLE': 'A', '#YEAR': 1999, '#IMG': 'u', '#IMG_POSTER': 'u', '#RANK': null, '#ACTORS': 'x', '#IMDB_ID': 'tt1' });
});
