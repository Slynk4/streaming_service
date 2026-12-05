import fs from 'node:fs/promises';
import path from 'node:path';
import { basename, replaceBytes } from './php.js';
import { buildFilmDirName, buildHlsFilename } from './video-utils.js';
import { respond } from './envelope.js';
import { withTx } from './db.js';
import { VIDEO_EXTS, exists, isDir } from './streaming.js';

/** Items stay restorable for this long (the SQL uses the same 24 h via DATE_ADD(NOW(), INTERVAL 24 HOUR)). */
export const TRASH_HOURS = 24;

const SERIE_CHARS = /[a-zA-Z0-9\-_]/;
const safeSeg = (s) =>
  typeof s === 'string' && s !== '' && s !== '.' && s !== '..' && !s.includes('/') && !s.includes('\\') && !s.includes('\0');

export const trashDirOf = (config) => path.join(config.uploadRoot, '.trash');

/** Folder name of a series, identical to enrichFilmForStreaming (sanitised phath, outer underscores trimmed). */
export function serieDirNameOf(phath) {
  const s = replaceBytes(String(phath ?? '').trim(), SERIE_CHARS).replace(/^_+|_+$/g, '');
  return s === '' ? 'serie' : s;
}

const listDir = (p) => fs.readdir(p).then((l) => l, () => []);

/** Everything on disk that belongs to a film/series, as paths relative to filmsDir. */
export async function filmPaths(filmsDir, phath) {
  const name = basename(String(phath ?? ''));
  if (!safeSeg(name)) return [];
  const rels = new Set();
  // folder of a film (x.mp4 -> x) and folder of a series (x.mp4 / x_mp4 -> x_mp4): both when present
  for (const d of new Set([buildFilmDirName(name), serieDirNameOf(name)])) {
    if (safeSeg(d) && (await isDir(path.join(filmsDir, d)))) rels.add(d);
  }
  const hls = buildHlsFilename(name);
  for (const f of [name, hls]) {
    if (safeSeg(f) && (await exists(path.join(filmsDir, f)))) rels.add(f);
  }
  const stem = hls.replace(/\.m3u8$/, '') + '_';
  for (const f of await listDir(filmsDir)) if (f.startsWith(stem) && f.endsWith('.ts')) rels.add(f);
  return [...rels];
}

/** Files of one episode of a series (its own folder, or the legacy flat video + hls + segments). */
export async function episodePaths(filmsDir, serieDirName, filename) {
  const ext = filename.includes('.') ? filename.slice(filename.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!safeSeg(serieDirName) || !safeSeg(filename) || !VIDEO_EXTS.includes(ext)) return [];
  const serieDir = path.join(filmsDir, serieDirName);
  for (const entry of await listDir(serieDir)) {
    const sub = path.join(serieDir, entry);
    if ((await isDir(sub)) && (await listDir(sub)).includes(filename)) return [`${serieDirName}/${entry}`];
  }
  if (!(await exists(path.join(serieDir, filename)))) return [];
  const hls = buildHlsFilename(filename);
  const stem = hls.replace(/\.m3u8$/, '') + '_';
  const rels = [filename];
  if (await exists(path.join(serieDir, hls))) rels.push(hls);
  for (const f of await listDir(serieDir)) if (f.startsWith(stem) && f.endsWith('.ts')) rels.push(f);
  return rels.map((r) => `${serieDirName}/${r}`);
}

async function move(src, dst) {
  await fs.mkdir(path.dirname(dst), { recursive: true });
  try {
    await fs.rename(src, dst);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    await fs.cp(src, dst, { recursive: true });
    await fs.rm(src, { recursive: true, force: true });
  }
}

/** Moves the given relative paths from filmsDir into <trash>/<id>/ ; rolls back on failure. */
export async function moveToTrash(filmsDir, trashDir, cestinoId, rels) {
  const done = [];
  try {
    for (const rel of rels) {
      await move(path.join(filmsDir, rel), path.join(trashDir, String(cestinoId), rel));
      done.push(rel);
    }
  } catch (e) {
    for (const rel of done.reverse()) await move(path.join(trashDir, String(cestinoId), rel), path.join(filmsDir, rel)).catch(() => {});
    throw e;
  }
}

/** Moves them back. Refuses (409) if something already sits at a destination. */
export async function restoreFromTrash(filmsDir, trashDir, cestinoId, rels) {
  for (const rel of rels) {
    if (await exists(path.join(filmsDir, rel))) {
      respond(409, { success: false, message: 'Impossibile ripristinare: esiste già un file o una cartella con lo stesso nome.' });
    }
  }
  for (const rel of rels) {
    if (!(await exists(path.join(trashDir, String(cestinoId), rel)))) {
      respond(410, { success: false, message: 'I file nel cestino non ci sono più.' });
    }
  }
  for (const rel of rels) await move(path.join(trashDir, String(cestinoId), rel), path.join(filmsDir, rel));
  await fs.rm(path.join(trashDir, String(cestinoId)), { recursive: true, force: true });
}

/** Permanently removes everything whose 24 h are over (files first, then the rows). Returns how many items. */
export async function purgeExpired(db, config, log) {
  const rows = await db.query("SELECT cestinoId, tipo, filmId FROM cestino WHERE scade_il <= NOW()");
  const trashDir = trashDirOf(config);
  for (const r of rows) {
    try {
      await fs.rm(path.join(trashDir, String(r.cestinoId)), { recursive: true, force: true });
      await withTx(db, async (tx) => {
        if (r.tipo === 'film') {
          await tx.query('DELETE FROM watchlist WHERE filmId = ?', [r.filmId]);
          await tx.query('DELETE FROM categorie WHERE filmId = ?', [r.filmId]);
          await tx.query('DELETE FROM film WHERE filmId = ?', [r.filmId]); // cestino rows go with it (FK cascade)
        }
        await tx.query('DELETE FROM cestino WHERE cestinoId = ?', [r.cestinoId]);
      });
    } catch (e) {
      log?.error?.({ err: e, cestinoId: r.cestinoId }, 'trash purge failed');
    }
  }
  return rows.length;
}
