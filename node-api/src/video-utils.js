import { pathinfo, replaceBytes } from './php.js';

const SAFE_NAME = /[a-zA-Z0-9\-_]/;
const SAFE_DASH = /[a-zA-Z0-9-]/;
const ALNUM = /[a-zA-Z0-9]/;

export function buildHlsFilename(fileName) {
  const replaced = fileName.replace(/\.[^./\\]+$/, '.m3u8');
  return replaced === fileName ? fileName + '.m3u8' : replaced;
}

export function buildFilmDirName(fileName) {
  const sanitized = replaceBytes(pathinfo(fileName).filename, SAFE_NAME);
  return sanitized !== '' ? sanitized : 'film';
}

export function buildFilmDirCandidates(fileName) {
  const safeBase = pathinfo(fileName).filename.replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');
  const underscore = replaceBytes(safeBase, SAFE_NAME);
  const dash = replaceBytes(safeBase.replaceAll('_', '-'), SAFE_DASH, '-');
  const compact = replaceBytes(safeBase, ALNUM, '');
  const cands = [...new Set([safeBase, underscore, dash, compact])].filter((v) => v !== '');
  return cands.length ? cands : ['film'];
}
