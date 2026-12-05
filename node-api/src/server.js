import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { purgeExpired } from './trash.js';

const config = loadConfig();
const db = createDb(config.db);
const app = await buildApp({ db, config, logger: { level: process.env.LOG_LEVEL || 'info' } });

const shutdown = async (sig) => {
  app.log.info({ sig }, 'shutting down');
  try { await app.close(); await db.close(); } finally { process.exit(0); }
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

await app.listen({ port: config.port, host: config.host });

// 24 h trash: permanently remove what expired (also done lazily when the trash is listed)
const purge = () => purgeExpired(db, config, app.log).catch((err) => app.log.error({ err }, 'trash purge failed'));
setTimeout(purge, 15_000).unref();
setInterval(purge, 60 * 60 * 1000).unref();
