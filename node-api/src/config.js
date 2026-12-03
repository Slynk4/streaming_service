import path from 'node:path';
import crypto from 'node:crypto';

export const TOKEN_TTL_HOURS = 48;
export const ROOM_ONLINE_MS = 12000;

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  let cookieSecret = env.COOKIE_SECRET;
  if (!cookieSecret) {
    if (production) throw new Error('COOKIE_SECRET is required when NODE_ENV=production');
    cookieSecret = crypto.randomBytes(32).toString('hex'); // dev only: sessions die on restart
  }
  return {
    production,
    port: Number(env.PORT) || 3000,
    host: env.HOST || '0.0.0.0',
    uploadRoot: path.resolve(env.UPLOAD_ROOT || './uploads'),
    publicBaseUrl: env.PUBLIC_BASE_URL ? env.PUBLIC_BASE_URL.replace(/\/*$/, '/') : null,
    cookieSecret,
    cookieSecure: env.COOKIE_SECURE === '1' || production,
    cookieSameSite: env.COOKIE_SAMESITE || 'lax',
    allowListUsers: env.ALLOW_LIST_USERS === '1' || !production,
    fsConcurrency: Number(env.FS_CONCURRENCY) || 8,
    db: {
      host: env.host,
      database: env.db,
      user: env.dbuser,
      password: env.dbpassword,
      port: env.dbport ? Number(env.dbport) : 3306,
      // MySQL 8 caching_sha2_password needs the server RSA key after a DB restart; mysql2 refuses to
      // fetch it without TLS unless allowed. Only enable on a private network (docker-compose does).
      allowPublicKeyRetrieval: env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === '1',
      connectionLimit: Number(env.DB_POOL_SIZE) || 10,
    },
  };
}
