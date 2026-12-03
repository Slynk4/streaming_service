// Small helpers that reproduce the PHP semantics the original API relied on.

const TRIM_RE = /^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g;

/** PHP trim() default character set. Non-scalars become ''. */
export function phpTrim(v) {
  return toStr(v).replace(TRIM_RE, '');
}

/** (string) cast for JSON-decoded values; arrays/objects/null become ''. */
export function toStr(v) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? '1' : '';
  return '';
}

const NUMERIC_RE = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;

/** PHP is_numeric() */
export function isNumeric(v) {
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return NUMERIC_RE.test(v);
  return false;
}

/** (float) cast */
export function toFloat(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    const m = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(v);
    return m ? Number(m[0]) : 0;
  }
  return 0;
}

/** (int) cast */
export function toInt(v) {
  if (typeof v === 'string') {
    const m = /^\s*[+-]?\d+/.exec(v);
    if (m) return Math.trunc(Number(m[0]));
    return Math.trunc(toFloat(v));
  }
  return Math.trunc(toFloat(v));
}

/** PHP empty() for JSON-decoded values */
export function isEmpty(v) {
  if (v === undefined || v === null || v === false || v === 0 || v === '' || v === '0') return true;
  if (Array.isArray(v) && v.length === 0) return true;
  return false;
}

/** filter_var($v, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE): true | false | null */
export function filterBool(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (v === 1) return true;
    if (v === 0) return false;
    return null;
  }
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (['1', 'true', 'on', 'yes'].includes(s)) return true;
  if (['0', 'false', 'off', 'no', ''].includes(s)) return false;
  return null;
}

/** PHP pathinfo() pieces for a path string. */
export function pathinfo(p) {
  const trimmed = p.replace(/\/+$/, '');
  const base = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot === -1) return { basename: base, extension: '', filename: base };
  return { basename: base, extension: base.slice(dot + 1), filename: base.slice(0, dot) };
}

export function basename(p) {
  return pathinfo(p).basename;
}

/** rawurlencode(): RFC 3986, unlike encodeURIComponent also escapes !'()* */
export function rawurlencode(s) {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

/**
 * preg_replace('/[^<allowed>]/', repl, s) as PHP does it without /u: byte by byte,
 * so every byte of a multibyte character is replaced.
 * `allowedByte` is a RegExp tested on single latin1 chars.
 */
export function replaceBytes(s, allowedByte, repl = '_') {
  const buf = Buffer.from(s, 'utf8');
  let out = '';
  for (const b of buf) {
    const c = String.fromCharCode(b);
    out += allowedByte.test(c) ? c : repl;
  }
  return out;
}

/** strlen() on a JS string (bytes, UTF-8). */
export function strlen(s) {
  return Buffer.byteLength(s, 'utf8');
}

/** Comma list from an int-ish JSON value, like array_filter(array_map('intval', (array)$v)) */
export function toIntList(v, max = 200) {
  let arr;
  if (Array.isArray(v)) arr = v;
  else if (v && typeof v === 'object') arr = Object.values(v);
  else if (v === undefined || v === null) arr = [];
  else arr = [v];
  const out = [];
  for (const x of arr.slice(0, max)) {
    const n = toInt(x);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** 'Y-m-d H:i:s' in server local time (PHP date()) */
export function formatDateTime(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** strtotime() for 'Y-m-d H:i:s' local time -> ms epoch (NaN if invalid) */
export function parseDateTime(s) {
  if (s instanceof Date) return s.getTime();
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(String(s));
  if (!m) return NaN;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}
