import { phpTrim } from '../php.js';

/** Builds the IMDb suggestion URL for a query (pure). */
export function imdbUrl(q) {
  const lower = q.toLowerCase();
  const key = lower.replace(/[^a-z0-9]+/g, '_');
  const first = key !== '' ? key[0] : 'x';
  const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `https://v3.sg.media-imdb.com/suggestion/${enc(first)}/${enc(lower)}.json`;
}

export function mapImdb(data) {
  const out = [];
  for (const r of data.d) {
    if (!r || r.id == null || r.l == null || !String(r.id).startsWith('tt')) continue;
    const img = r.i?.imageUrl ?? null;
    out.push({
      '#TITLE': r.l,
      '#YEAR': r.y ?? null,
      '#IMG': img,
      '#IMG_POSTER': img,
      '#RANK': r.rank ?? null,
      '#ACTORS': r.s ?? null,
      '#IMDB_ID': r.id,
    });
  }
  return out;
}

// NOTE: imdb.php does not use the {success,message,...} envelope; same here.
export function registerImdb(app, { fetchImpl = globalThis.fetch } = {}) {
  app.get('/imdb.php', async (req, reply) => {
    const q = Array.from(phpTrim(typeof req.query.q === 'string' ? req.query.q : '')).slice(0, 100).join('');
    if (q === '') return { ok: true, description: [] };

    let data = null;
    try {
      const res = await fetchImpl(imdbUrl(q), {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      data = await res.json();
    } catch {
      data = null;
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.d)) {
      return reply.code(502).send({ ok: false, description: [], error_message: 'IMDb non raggiungibile' });
    }
    reply.header('Cache-Control', 'public, max-age=86400');
    return { ok: true, description: mapImdb(data) };
  });
}
