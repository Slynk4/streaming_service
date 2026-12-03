// Port of shared/response.php: jsonResponse + getJsonBody

const RESERVED = new Set(['success', 'message', 'data', 'errors', 'error']);

export class ApiResponse extends Error {
  constructor(status, body) {
    super(body?.message ?? 'api response');
    this.status = status;
    this.body = body;
  }
}

/** Throw-style helper mirroring PHP's jsonResponse() (which exits). */
export function respond(status, body) {
  throw new ApiResponse(status, body);
}

/**
 * Builds {status, payload}. Unknown top-level keys go into meta.
 */
export function buildEnvelope(status, body) {
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const success = has('success') ? Boolean(body.success) : status < 400;
  const message = body.message ?? null;
  const data = body.data ?? null;

  let errors = null;
  if (has('errors') && Array.isArray(body.errors)) errors = body.errors;
  else if (has('error')) errors = [body.error];

  const meta = {};
  for (const [k, v] of Object.entries(body)) if (!RESERVED.has(k)) meta[k] = v;

  return {
    status,
    payload: {
      success,
      message,
      data,
      errors,
      meta: Object.keys(meta).length > 0 ? meta : null,
    },
  };
}

/** getJsonBody(): anything that is not a JSON object becomes {} */
export function parseJsonBody(raw) {
  if (raw === undefined || raw === null || raw === '') return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
