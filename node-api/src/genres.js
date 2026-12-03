import { phpTrim, toStr } from './php.js';
import { withTx } from './db.js';

function normList(list) {
  return [...new Set(list.map((g) => phpTrim(g)).filter((g) => g !== ''))];
}

/** normalizeGenresPayload(): body.generi (array) wins over body.genere (single). */
export function normalizeGenresPayload(body) {
  if ('generi' in body && Array.isArray(body.generi)) return normList(body.generi);
  if ('genere' in body) {
    const single = phpTrim(toStr(body.genere));
    return single !== '' ? [single] : [];
  }
  return [];
}

export async function listGenres(db) {
  const rows = await db.query('SELECT genere FROM genere ORDER BY genere ASC');
  return rows.map((r) => r.genere);
}

/** Replaces the genres of a film. `db` should already be a transaction handle when atomicity matters. */
export async function syncFilmGenres(db, filmId, genres) {
  const list = normList(genres);
  await db.query('DELETE FROM categorie WHERE filmId = ?', [filmId]);
  for (const genre of list) {
    const found = await db.query('SELECT genereId FROM genere WHERE LOWER(genere) = LOWER(?) LIMIT 1', [genre]);
    let genreId;
    if (found[0]) genreId = Number(found[0].genereId);
    else genreId = Number((await db.query('INSERT INTO genere (genere) VALUES (?)', [genre])).insertId);
    // IGNORE: "Action" and "action" resolve to the same genre row
    await db.query('INSERT IGNORE INTO categorie (filmId, genereId) VALUES (?, ?)', [filmId, genreId]);
  }
}

export { withTx };
