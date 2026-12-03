import bcrypt from 'bcryptjs';

/** PHP password_hash() emits $2y$; bcryptjs understands $2a$/$2b$ (same algorithm). */
export function normalizeForBcryptjs(hash) {
  return hash.replace(/^\$2[xy]\$/, '$2a$');
}

export async function verifyPassword(password, hash) {
  if (typeof hash !== 'string' || !/^\$2[abxy]\$/.test(hash)) return false;
  try {
    return await bcrypt.compare(password, normalizeForBcryptjs(hash));
  } catch {
    return false;
  }
}

/** Produces a $2y$10$ hash so PHP's password_verify keeps working on the same rows. */
export async function hashPassword(password) {
  const h = await bcrypt.hash(password, 10);
  return h.replace(/^\$2[ab]\$/, '$2y$');
}
