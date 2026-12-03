import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import { ApiResponse, buildEnvelope, parseJsonBody } from './envelope.js';
import { registerLogin } from './routes/login.js';
import { registerFilm } from './routes/film.js';
import { registerFriends } from './routes/friends.js';
import { registerRooms } from './routes/rooms.js';
import { registerImdb } from './routes/imdb.js';
import { RoomHub } from './rooms-hub.js';

export const CORS_METHODS = 'GET,POST,PUT,DELETE,OPTIONS';
export const CORS_HEADERS = 'Origin,X-Requested-With,Content-Type,Accept,Authorization';

const LOGIN_404 = {
  success: false,
  message: 'Route non trovata.',
  public_routes: ['POST /login.php/register', 'POST /login.php/login', 'POST /login.php/logout'],
  protected_routes: [
    'GET    /login.php/profile  (Authorization: Bearer <token>)',
    'DELETE /login.php/account  (Authorization: Bearer <token>)',
  ],
};
const FILM_404 = {
  success: false,
  message: 'Route non trovata.',
  routes: [
    'GET    /film.php        -> lista film  (?limit=&offset=)',
    'GET    /film.php/{id}   -> singolo film',
    'POST   /film.php        -> aggiungi film',
    'PUT    /film.php/{id}   -> modifica film',
    'DELETE /film.php/{id}   -> elimina film',
  ],
  note: 'Tutte le route richiedono: Authorization: Bearer <token>',
};

export function notFoundBody(url) {
  const p = url.split('?')[0];
  if (p === '/login.php' || p.startsWith('/login.php/')) return LOGIN_404;
  if (p === '/film.php' || p.startsWith('/film.php/')) return FILM_404;
  return { success: false, message: 'Route non trovata.' };
}

/**
 * @param {{db: {query: Function}, config: object, fetchImpl?: Function, logger?: any}} opts
 */
export async function buildApp({ db, config, fetchImpl, logger = false }) {
  const app = Fastify({ logger, bodyLimit: 1024 * 1024, routerOptions: { ignoreTrailingSlash: true } });

  const send = (reply, status, body) => {
    const { status: s, payload } = buildEnvelope(status, body);
    return reply.code(s).type('application/json; charset=utf-8').send(payload);
  };

  // JSON bodies: lenient like PHP getJsonBody() (invalid / empty / non-object -> {}); any content type
  app.addContentTypeParser('*', { parseAs: 'string' }, (req, body, done) => done(null, parseJsonBody(body)));
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => done(null, parseJsonBody(body)));
  app.addHook('preValidation', async (req) => {
    if (req.body === undefined || req.body === null || typeof req.body !== 'object') req.body = {};
  });

  // credentials-mode CORS: echo Origin; OPTIONS -> 204
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (origin) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Access-Control-Allow-Credentials', 'true');
      reply.header('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      reply.header('Access-Control-Allow-Methods', CORS_METHODS);
      reply.header('Access-Control-Allow-Headers', CORS_HEADERS);
      return reply.code(204).send();
    }
  });

  await app.register(cookie, { secret: config.cookieSecret });
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });

  const hub = new RoomHub({ db, log: app.log });
  app.decorate('hub', hub);
  app.addHook('onClose', async () => hub.closeAll());

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiResponse) return send(reply, err.status, err.body);
    if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return send(reply, 413, { success: false, message: 'Richiesta troppo grande (max 1MB).' });
    }
    if (err.statusCode && err.statusCode < 500) {
      return send(reply, err.statusCode, { success: false, message: 'Richiesta non valida.' });
    }
    req.log.error(err);
    const isDb = typeof err.code === 'string' && (err.code.startsWith('ER_') || err.code.startsWith('PROTOCOL_') || err.errno != null || err.sqlState);
    return send(reply, 500, { success: false, message: isDb ? 'Database error.' : 'Errore interno del server.' });
  });

  app.setNotFoundHandler((req, reply) => send(reply, 404, notFoundBody(req.url)));

  app.get('/healthz', async () => ({ status: 'ok' }));

  const ctx = { db, config, hub, fetchImpl };
  registerLogin(app, ctx);
  registerFilm(app, ctx);
  registerFriends(app, ctx);
  registerRooms(app, ctx);
  registerImdb(app, ctx);
  return app;
}
