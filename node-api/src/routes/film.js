import path from 'node:path';
import fs from 'node:fs/promises';
import { respond } from '../envelope.js';
import { requireAuth } from '../auth.js';
import { withTx } from '../db.js';
import { filterBool, isNumeric, phpTrim, toFloat, toInt, toStr, strlen, basename, rawurlencode } from '../php.js';
import { normalizeGenresPayload, listGenres, syncFilmGenres } from '../genres.js';
import {
  buildPublicBaseUrl, enrichFilmForStreaming, computePreferenceScore, decodePrefs,
  deleteFilmFiles, exists, isDir,
} from '../streaming.js';
import { buildFilmDirName, buildHlsFilename } from '../video-utils.js';
import { mapLimit } from '../plimit.js';

const FILM_SELECT = `SELECT
    f.filmId, f.durataFilm, f.phath,
    IF(w.filmId IS NULL, 0, 1) AS watchlist,
    COALESCE(w.durataVista, 0) AS durataVista,
    GROUP_CONCAT(DISTINCT g.genere ORDER BY g.genere SEPARATOR ', ') AS genere
 FROM film f
 LEFT JOIN watchlist w ON w.filmId = f.filmId AND w.utenteId = ?
 LEFT JOIN categorie c ON c.filmId = f.filmId
 LEFT JOIN genere g    ON g.genereId = c.genereId`;

const GROUP = 'GROUP BY f.filmId, f.durataFilm, f.phath, watchlist, durataVista';

/** Bumps the genre counters in utente.preferenze for a film the user watched. */
export async function updateUserPreferences(db, utenteId, filmId) {
  const rows = await db.query(
    `SELECT GROUP_CONCAT(g.genere SEPARATOR ',') AS generi
       FROM categorie c JOIN genere g ON g.genereId = c.genereId
      WHERE c.filmId = ?`,
    [filmId],
  );
  const raw = rows[0]?.generi;
  if (!raw) return;
  const generi = String(raw).split(',').map((g) => g.trim()).filter(Boolean);
  if (!generi.length) return;

  const pr = await db.query('SELECT preferenze FROM utente WHERE utenteId = ?', [utenteId]);
  const prefs = decodePrefs(pr[0]?.preferenze);
  for (const g of generi) prefs[g] = (Object.hasOwn(prefs, g) ? Number(prefs[g]) || 0 : 0) + 1;
  await db.query('UPDATE utente SET preferenze = ? WHERE utenteId = ?', [JSON.stringify(prefs), utenteId]);
}

export function registerFilm(app, { db, config }) {
  const filmsDir = path.join(config.uploadRoot, 'films');
  const enrich = (film, req) =>
    enrichFilmForStreaming(film, filmsDir, buildPublicBaseUrl(req.headers, config), { concurrency: config.fsConcurrency });

  // POST /film.php/sync -> registers folders/files found in uploads/films that are not in the DB
  app.post('/film.php/sync', async (req) => {
    await requireAuth(db, req);
    if (!(await isDir(filmsDir))) respond(200, { success: true, added: 0, message: 'Upload dir not found' });

    let items;
    try {
      items = (await fs.readdir(filmsDir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch {
      respond(500, { success: false, message: 'Cannot read upload dir' });
    }
    const existingRows = await db.query('SELECT phath FROM film');
    const existing = existingRows.map((r) => String(r.phath).replace(/\/+$/, ''));

    const toAdd = [];
    for (const it of items) {
      const name = it.name;
      let isFile = it.isFile();
      if (it.isSymbolicLink()) isFile = await fs.stat(path.join(filmsDir, name)).then((s) => s.isFile(), () => false);
      if (isFile) {
        const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
        if (ext === 'ts' || ext === 'm3u8' || name.startsWith('.')) continue;
      }
      if (Array.from(name).length > 100) continue; // film.phath is VARCHAR(100)
      // also match the folder created for an upload: dandadan.mp4 -> dandadan (film) or dandadan_mp4 (serie)
      if (existing.some((ex) => basename(ex) === name || ex === name || buildFilmDirName(basename(ex)) === name
        || basename(ex).replace(/[^a-zA-Z0-9\-_]/g, '_') === name)) continue;
      existing.push(name);
      toAdd.push(name);
    }
    await withTx(db, async (tx) => {
      for (const name of toAdd) await tx.query('INSERT INTO film (phath, durataFilm) VALUES (?, 0)', [name]);
    });
    respond(200, { success: true, added: toAdd.length });
  });

  app.get('/film.php/genre', async (req) => {
    await requireAuth(db, req);
    respond(200, { success: true, data: await listGenres(db) });
  });

  app.get('/film.php', async (req) => {
    const me = await requireAuth(db, req);
    const limit = Math.max(Math.min(toInt(req.query.limit ?? 20), 100), 0);
    const offset = Math.max(toInt(req.query.offset ?? 0), 0);

    const total = Number((await db.query('SELECT COUNT(*) AS n FROM film'))[0].n);
    const rows = await db.query(`${FILM_SELECT} ${GROUP} ORDER BY f.filmId ASC LIMIT ? OFFSET ?`, [me.utenteId, limit, offset]);

    // independent per-film filesystem checks, bounded concurrency
    let films = await mapLimit(rows, config.fsConcurrency, (film) => enrich(film, req));

    const pr = await db.query('SELECT preferenze FROM utente WHERE utenteId = ?', [me.utenteId]);
    const prefs = decodePrefs(pr[0]?.preferenze);
    if (Object.keys(prefs).length > 0) {
      const scored = films.map((f) => ({ f, s: computePreferenceScore(f.genere ?? '', prefs) }));
      scored.sort((a, b) => b.s - a.s); // stable
      films = scored.map((x) => x.f);
    }
    respond(200, { success: true, total, limit, offset, count: films.length, data: films });
  });

  app.get('/film.php/:id(\\d+)', async (req) => {
    const me = await requireAuth(db, req);
    const filmId = Number(req.params.id);
    const rows = await db.query(`${FILM_SELECT} WHERE f.filmId = ? ${GROUP} LIMIT 1`, [me.utenteId, filmId]);
    if (!rows[0]) respond(404, { success: false, message: `Film con ID ${filmId} non trovato.` });
    respond(200, { success: true, data: await enrich(rows[0], req) });
  });

  app.post('/film.php', async (req) => {
    const me = await requireAuth(db, req);
    const body = req.body;
    const durataFilm = body.durataFilm ?? null;
    const phath = phpTrim(body.phath);
    const watchlist = filterBool(body.watchlist ?? false);
    const durataVista = body.durataVista ?? 0;
    const generi = normalizeGenresPayload(body);

    const errors = [];
    if (durataFilm === null) errors.push('durataFilm e obbligatorio.');
    else if (!isNumeric(durataFilm) || toFloat(durataFilm) <= 0) errors.push('durataFilm deve essere un numero positivo.');
    if (phath === '') errors.push('phath e obbligatorio.');
    else if (Array.from(phath).length > 100) errors.push('phath puo avere massimo 100 caratteri.');
    if (watchlist === null) errors.push('watchlist deve essere true o false.');
    if (!isNumeric(durataVista) || toFloat(durataVista) < 0) errors.push('durataVista deve essere un numero >= 0.');
    if (generi.some((g) => strlen(g) > 20)) errors.push('Ogni genere puo avere massimo 20 caratteri.');
    if (errors.length) respond(422, { success: false, message: 'Validazione fallita.', errors });

    const dur = toFloat(durataFilm);
    const seen = toFloat(durataVista);
    const newId = await withTx(db, async (tx) => {
      const res = await tx.query('INSERT INTO film (durataFilm, phath) VALUES (?, ?)', [dur, phath]);
      const id = Number(res.insertId);
      await syncFilmGenres(tx, id, generi);
      if (watchlist) {
        await tx.query('INSERT INTO watchlist (utenteId, filmId, durataVista) VALUES (?, ?, ?)', [me.utenteId, id, seen]);
      }
      return id;
    });

    const baseName = basename(phath);
    const filmDirName = buildFilmDirName(baseName);
    const baseUrl = buildPublicBaseUrl(req.headers, config);
    const hlsFilename = buildHlsFilename(baseName);
    const enc = rawurlencode;
    const [uploaded, hlsUploaded] = await Promise.all([
      Promise.all([exists(path.join(filmsDir, filmDirName, baseName)), exists(path.join(filmsDir, baseName))]).then((r) => r.some(Boolean)),
      Promise.all([exists(path.join(filmsDir, filmDirName, hlsFilename)), exists(path.join(filmsDir, hlsFilename))]).then((r) => r.some(Boolean)),
    ]);
    const sourcePath = `uploads/films/${enc(filmDirName)}/${enc(baseName)}`;
    const hlsPath = `uploads/films/${enc(filmDirName)}/${enc(hlsFilename)}`;

    respond(201, {
      success: true,
      message: 'Film aggiunto con successo.',
      data: {
        filmId: newId,
        durataFilm: dur,
        phath,
        filmDir: filmDirName,
        uploaded,
        sourcePath,
        sourceUrl: baseUrl + sourcePath,
        hlsFilename,
        hlsUploaded,
        hlsPath,
        hlsUrl: baseUrl + hlsPath,
        watchlist: Boolean(watchlist),
        durataVista: seen,
        genere: generi.length ? generi.join(', ') : null,
        generi,
      },
    });
  });

  app.put('/film.php/:id(\\d+)', async (req) => {
    const me = await requireAuth(db, req);
    const filmId = Number(req.params.id);
    const body = req.body;
    const has = (k) => Object.hasOwn(body, k);
    const set = [];
    const params = [];

    const watchlistProvided = has('watchlist');
    const watchlist = watchlistProvided ? filterBool(body.watchlist) : null;
    const durataVistaProvided = has('durataVista');
    const durataVista = durataVistaProvided ? body.durataVista : 0;
    const genreProvided = has('genere') || has('generi');
    const generi = genreProvided ? normalizeGenresPayload(body) : [];

    if (has('durataFilm')) {
      if (!isNumeric(body.durataFilm) || toFloat(body.durataFilm) <= 0) {
        respond(422, { success: false, message: 'durataFilm deve essere un numero positivo.' });
      }
      set.push('durataFilm = ?');
      params.push(toFloat(body.durataFilm));
    }
    if (has('phath')) {
      const p = phpTrim(body.phath);
      if (p === '') respond(422, { success: false, message: 'phath non puo essere vuoto.' });
      if (Array.from(p).length > 100) respond(422, { success: false, message: 'phath puo avere massimo 100 caratteri.' });
      set.push('phath = ?');
      params.push(p);
    }
    if (watchlistProvided && watchlist === null) respond(422, { success: false, message: 'watchlist deve essere true o false.' });
    if (durataVistaProvided && (!isNumeric(durataVista) || toFloat(durataVista) < 0)) {
      respond(422, { success: false, message: 'durataVista deve essere un numero >= 0.' });
    }
    if (genreProvided && generi.some((g) => strlen(g) > 20)) {
      respond(422, { success: false, message: 'Ogni genere puo avere massimo 20 caratteri.' });
    }
    if (set.length === 0 && !watchlistProvided && !durataVistaProvided && !genreProvided) {
      respond(400, { success: false, message: 'Nessun campo da aggiornare. Campi validi: durataFilm, phath, watchlist, durataVista, genere' });
    }

    const check = await db.query('SELECT COUNT(*) AS n FROM film WHERE filmId = ?', [filmId]);
    if (Number(check[0].n) === 0) respond(404, { success: false, message: `Film con ID ${filmId} non trovato.` });

    let bumpPrefs = false;
    await withTx(db, async (tx) => {
      if (set.length) await tx.query(`UPDATE film SET ${set.join(', ')} WHERE filmId = ?`, [...params, filmId]);
      if (genreProvided) await syncFilmGenres(tx, filmId, generi);

      if (watchlistProvided || durataVistaProvided) {
        if (watchlistProvided && !watchlist) {
          await tx.query('DELETE FROM watchlist WHERE utenteId = ? AND filmId = ?', [me.utenteId, filmId]);
        } else {
          const vista = durataVistaProvided ? toFloat(durataVista) : 0;
          // positional params: the value is simply bound twice, no VALUES() needed
          await tx.query(
            'INSERT INTO watchlist (utenteId, filmId, durataVista) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE durataVista = ?',
            [me.utenteId, filmId, vista, vista],
          );
          bumpPrefs = vista > 0;
        }
      }
    });
    if (bumpPrefs) await updateUserPreferences(db, me.utenteId, filmId);
    respond(200, { success: true, message: `Film ${filmId} aggiornato con successo.` });
  });

  app.delete('/film.php/:id(\\d+)', async (req) => {
    await requireAuth(db, req);
    const filmId = Number(req.params.id);
    const rows = await db.query('SELECT phath FROM film WHERE filmId = ? LIMIT 1', [filmId]);
    if (!rows[0]) respond(404, { success: false, message: `Film con ID ${filmId} non trovato.` });

    await withTx(db, async (tx) => {
      await tx.query('DELETE FROM watchlist WHERE filmId = ?', [filmId]);
      await tx.query('DELETE FROM categorie WHERE filmId = ?', [filmId]);
      await tx.query('DELETE FROM film WHERE filmId = ?', [filmId]);
    });
    await deleteFilmFiles(filmsDir, rows[0].phath);
    respond(200, { success: true, message: `Film ${filmId} eliminato con successo.` });
  });
}
