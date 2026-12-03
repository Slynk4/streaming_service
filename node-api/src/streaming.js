import fs from 'node:fs/promises';
import path from 'node:path';
import { basename, pathinfo, rawurlencode, replaceBytes } from './php.js';
import { buildHlsFilename, buildFilmDirName, buildFilmDirCandidates } from './video-utils.js';
import { mapLimit } from './plimit.js';
import { parseGenreList } from './film-model.js';

export const VIDEO_EXTS = ['mp4', 'mkv', 'avi', 'mov', 'webm'];
const SERIE_NAME = /[a-zA-Z0-9\-_]/;
const FILE_NAME = /[a-zA-Z0-9.\-_]/;
const PREFIX = 'uploads/films/';

/* ---------- pure helpers ---------- */

export function buildPublicBaseUrl(headers = {}, config = {}) {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  const proto = String(headers['x-forwarded-proto'] ?? '');
  const cf = String(headers['cf-visitor'] ?? '');
  const https = proto.toLowerCase() === 'https' || cf.toLowerCase().includes('"scheme":"https"');
  const host = headers.host || 'localhost';
  return `${https ? 'https' : 'http'}://${host}/`;
}

export function isSeriePhath(phath) {
  const ext = pathinfo(phath).extension.toLowerCase();
  return ext === '' || !VIDEO_EXTS.includes(ext);
}

export function extractEpisodeNumber(filename) {
  let m;
  if ((m = /s\d+e(\d+)/i.exec(filename))) return parseInt(m[1], 10);
  if ((m = /(?:ep?isode?[_\-\s]?)(\d+)/i.exec(filename))) return parseInt(m[1], 10);
  if ((m = /^(\d+)[^0-9]/.exec(filename))) return parseInt(m[1], 10);
  if ((m = /(\d+)/.exec(filename))) return parseInt(m[1], 10);
  return Number.MAX_SAFE_INTEGER; // PHP_INT_MAX
}

export function computePreferenceScore(genereStr, prefs) {
  if (!genereStr || !prefs || Object.keys(prefs).length === 0) return 0;
  let score = 0;
  for (const g of genereStr.split(',').map((x) => x.trim())) {
    if (g !== '' && Object.hasOwn(prefs, g)) {
      const n = Number(prefs[g]);
      if (Number.isFinite(n)) score += n;
    }
  }
  return score;
}

/** Decodes utente.preferenze (JSON column: mysql2 may give an object or a string). */
export function decodePrefs(raw) {
  if (!raw) return {};
  let v = raw;
  if (Buffer.isBuffer(v)) v = v.toString('utf8');
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return {}; }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return Object.assign(Object.create(null), v);
}

/* ---------- filesystem (async, non-blocking) ---------- */

const exists = (p) => fs.access(p).then(() => true, () => false);
const isDir = (p) => fs.stat(p).then((s) => s.isDirectory(), () => false);
const scandir = (p) => fs.readdir(p).then((l) => l.sort(), () => null);
const badSegment = (s) => s === '' || s === '.' || s === '..' || s.includes('/') || s.includes('\0');

/** first candidate (in priority order) whose file exists; all checks run concurrently */
async function firstExisting(cands) {
  const hits = await Promise.all(cands.map((c) => (badSegment(c.name) ? false : exists(c.abs))));
  const i = hits.indexOf(true);
  return i === -1 ? null : cands[i];
}

async function episodeFromFiles(base, relBase, baseUrl, dirAbs, videoFile, entry) {
  const hlsName = buildHlsFilename(videoFile);
  const hlsUploaded = await exists(path.join(dirAbs, hlsName));
  const seg = entry === null ? '' : rawurlencode(entry) + '/';
  const hlsPath = `${PREFIX}${rawurlencode(relBase)}/${seg}${rawurlencode(hlsName)}`;
  const srcPath = `${PREFIX}${rawurlencode(relBase)}/${seg}${rawurlencode(videoFile)}`;
  return {
    filename: videoFile,
    episodeNum: extractEpisodeNumber(videoFile),
    sourcePath: srcPath,
    sourceUrl: baseUrl + srcPath,
    hlsFilename: hlsName,
    hlsPath,
    hlsUrl: baseUrl + hlsPath,
    hlsUploaded,
  };
}

export async function buildEpisodesArray(filmsDir, serieDirName, baseUrl, concurrency = 8) {
  const serieDir = path.join(filmsDir, serieDirName);
  const files = await scandir(serieDir);
  if (!files) return [];

  const perEntry = await mapLimit(files, concurrency, async (entry) => {
    const full = path.join(serieDir, entry);
    if (await isDir(full)) {
      const epFiles = await scandir(full);
      if (!epFiles) return null;
      const video = epFiles.find((f) => VIDEO_EXTS.includes(pathinfo(f).extension.toLowerCase()));
      if (video === undefined) return null;
      return episodeFromFiles(filmsDir, serieDirName, baseUrl, full, video, entry);
    }
    // legacy flat layout
    if (!VIDEO_EXTS.includes(pathinfo(entry).extension.toLowerCase())) return null;
    return episodeFromFiles(filmsDir, serieDirName, baseUrl, serieDir, entry, null);
  });

  const episodes = perEntry.filter(Boolean);
  episodes.sort((a, b) => {
    if (a.episodeNum !== b.episodeNum) return a.episodeNum < b.episodeNum ? -1 : 1;
    return a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0;
  });
  return episodes.map(({ episodeNum, ...ep }, index) => ({ ...ep, index }));
}

function finishFilm(film, extra) {
  const genere = film.genere != null && String(film.genere).trim() !== '' ? String(film.genere) : null;
  return {
    ...film,
    ...extra,
    watchlist: Number(film.watchlist ?? 0) === 1,
    durataVista: Number(film.durataVista ?? 0),
    genere,
    generi: parseGenreList(genere),
  };
}

/**
 * Adds streaming info (series episodes / source / hls) to a DB row by inspecting
 * <filmsDir> (UPLOAD_ROOT/films). Never throws on missing files.
 */
export async function enrichFilmForStreaming(film, filmsDir, baseUrl, { concurrency = 8 } = {}) {
  const phath = film.phath != null ? String(film.phath).trim() : '';
  let saniName = phath !== '' ? replaceBytes(phath, SERIE_NAME) : '';
  saniName = saniName.replace(/^_+|_+$/g, '');

  const isSerieByPhath = phath !== '' && isSeriePhath(phath);
  let isSerieByDisk = false;
  if (!isSerieByPhath && saniName !== '') {
    const serieDir = path.join(filmsDir, saniName);
    if (await isDir(serieDir)) {
      const entries = (await scandir(serieDir)) ?? [];
      const flags = await Promise.all(entries.map((e) => isDir(path.join(serieDir, e))));
      isSerieByDisk = flags.some(Boolean);
    }
  }

  if (isSerieByPhath || isSerieByDisk) {
    if (saniName === '') saniName = 'serie';
    const episodes = await buildEpisodesArray(filmsDir, saniName, baseUrl, concurrency);
    const first = episodes[0] ?? null;
    return finishFilm(film, {
      isSerie: true,
      episodes,
      filmDir: saniName,
      uploaded: episodes.length > 0,
      hlsUploaded: episodes.length > 0 && Boolean(first?.hlsUploaded),
      hlsUrl: first ? first.hlsUrl : null,
      hlsPath: first ? first.hlsPath : null,
      hlsFilename: first ? first.hlsFilename : null,
      sourcePath: first ? first.sourcePath : null,
      sourceUrl: first ? first.sourceUrl : null,
    });
  }

  const name = phath !== '' ? basename(phath) : '';
  const sanitized = name !== '' ? replaceBytes(name, FILE_NAME) : '';
  const hlsName = name !== '' ? buildHlsFilename(name) : '';
  const hlsSanitized = sanitized !== '' ? buildHlsFilename(sanitized) : '';
  const filmDirName = name !== '' ? buildFilmDirName(name) : '';
  const dirCands = name !== '' ? buildFilmDirCandidates(name) : [];

  // Priority order identical to the PHP nested loops: per name -> each dir, then flat.
  const candsFor = (names) => {
    const out = [];
    for (const n of [...new Set(names.filter(Boolean))]) {
      for (const d of dirCands) {
        out.push({ name: n, abs: path.join(filmsDir, d, n), rel: `${PREFIX}${rawurlencode(d)}/${rawurlencode(n)}`, dir: d });
      }
      out.push({ name: n, abs: path.join(filmsDir, n), rel: `${PREFIX}${rawurlencode(n)}`, dir: null });
    }
    return out;
  };
  // The PHP checks `dir` candidates with the dir names; guard dir segments too.
  const guard = (list) => list.filter((c) => !badSegment(c.dir ?? 'x'));

  const [srcHit, hlsHit] = await Promise.all([
    firstExisting(guard(candsFor([name, sanitized]))),
    firstExisting(guard(candsFor([hlsName, hlsSanitized]))),
  ]);

  const sourcePath = srcHit ? srcHit.rel : null;
  let hlsPath = hlsHit ? hlsHit.rel : null;
  if (hlsPath === null && hlsName !== '') hlsPath = `${PREFIX}${rawurlencode(filmDirName)}/${rawurlencode(hlsName)}`;

  return finishFilm(film, {
    isSerie: false,
    episodes: [],
    uploaded: sourcePath !== null,
    sourcePath,
    sourceUrl: sourcePath !== null ? baseUrl + sourcePath : null,
    filmDir: filmDirName !== '' ? filmDirName : null,
    hlsFilename: hlsName !== '' ? hlsName : null,
    // Kept exactly as PHP: computed AFTER the fallback path is assigned, so it is true
    // whenever a name exists.
    hlsUploaded: hlsPath !== null,
    hlsPath,
    hlsUrl: hlsPath !== null ? baseUrl + hlsPath : null,
  });
}

/** Safe recursive delete (does not follow symlinks). Returns true when gone. */
export async function deleteDirRecursive(dir) {
  try {
    await fs.rm(dir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

/** Removes every file of a film from disk: its dir, legacy flat video/hls/segments. */
export async function deleteFilmFiles(filmsDir, phath) {
  const name = basename(String(phath ?? ''));
  if (badSegment(name)) return; // PHP would have deleted uploads/films/film for an empty name
  const hls = buildHlsFilename(name);
  await deleteDirRecursive(path.join(filmsDir, buildFilmDirName(name)));
  await fs.unlink(path.join(filmsDir, name)).catch(() => {});
  await fs.unlink(path.join(filmsDir, hls)).catch(() => {});
  const stem = pathinfo(hls).filename + '_';
  const all = (await fs.readdir(filmsDir).catch(() => [])) ?? [];
  await Promise.all(
    all.filter((f) => f.startsWith(stem) && f.endsWith('.ts')).map((f) => fs.unlink(path.join(filmsDir, f)).catch(() => {})),
  );
}

export { exists, isDir };
