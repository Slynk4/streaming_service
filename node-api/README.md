# streaming node-api

Fastify (Node >= 20, ESM) port of the PHP JSON API in `../server`. Same URLs (including the `.php` names),
methods, bodies, status codes, Italian messages and `{success,message,data,errors,meta}` envelope.
`upload.php` and static `/uploads/*` are NOT ported (owned by the Rust media service).

## Run

    npm ci && npm start     # needs MySQL with ../server/dataBase/*.sql applied (incl. 09_social.sql)
    npm test                # node:test, no DB needed (db is injected / mocked)
    docker build -t streaming-node-api .
    docker run -p 3000:3000 --env-file .env -v ./uploads:/uploads streaming-node-api

## Environment

| var | default | meaning |
|---|---|---|
| `host`, `db`, `dbuser`, `dbpassword` | - | MySQL connection (same names as PHP `config.php`) |
| `dbport` | 3306 | optional |
| `PORT` | 3000 | listen port |
| `UPLOAD_ROOT` | `./uploads` | dir containing `films/` (read for enrichment/sync, deleted from on film delete) |
| `COOKIE_SECRET` | required in production | signs the session cookie (random per boot otherwise) |
| `COOKIE_SECURE` / `COOKIE_SAMESITE` | secure in production / `lax` | session cookie flags (`COOKIE_SAMESITE=none` for cross-site frontends) |
| `ALLOW_LIST_USERS` | off in production | `1` re-enables `GET /login.php` (lists emails) |
| `PUBLIC_BASE_URL` | from Host / X-Forwarded-Proto / CF-Visitor | base of `sourceUrl`/`hlsUrl` |
| `FS_CONCURRENCY` | 8 | bounded concurrency of per-film filesystem checks |
| `DB_POOL_SIZE` | 10 | mysql2 pool size |
| `NODE_ENV`, `LOG_LEVEL`, `HOST` | | |

## Routes

All except login/register/session/imdb/healthz need `Authorization: Bearer <token>`
(opaque token in `utente.token`, 48h rolling expiry).

- `GET /healthz` (new)
- `GET /login.php` (list users; 403 in production unless `ALLOW_LIST_USERS=1`), `POST /login.php/register|login|logout`,
  `GET /login.php/session`, `GET /login.php/profile`, `DELETE /login.php/account`
- `GET /film.php?limit&offset`, `GET /film.php/{id}`, `POST /film.php`, `PUT /film.php/{id}`, `DELETE /film.php/{id}`,
  `POST /film.php/sync`, `GET /film.php/genre`
- `GET /friends.php`, `GET /friends.php/link`, `POST /friends.php/accept`, `DELETE /friends.php/{id}`
- `POST /rooms.php`, `GET /rooms.php`, `GET /rooms.php/{code}`, `POST /rooms.php/{code}/join|state|invite|leave`
- `GET /rooms.php/{code}/ws?token=<bearer token>` (WebSocket, new)
- `GET /imdb.php?q=` (no envelope, same raw shape as PHP)

### WebSocket

The handshake is accepted, then token and room membership are checked (same rules as `GET /rooms.php/{code}`).
Failures close the socket with code `4401` (auth), `4403` (not a member), `4404` (room missing/closed).

Server to client messages are `{type, ...roomPayload}`:
`state` (initial, and every state change from WS or REST `POST /state`), `presence` (join/leave/disconnect and the 5s heartbeat),
`closed` (host left; socket then closed with `4410`), plus `pong` and `error`.
Client to server: `{type:'state', playing, position, episode}` (any member drives, like POST /state) and `{type:'ping'}`.

`last_seen` is refreshed on connect and every 5s per connected member; on disconnect the member is marked offline immediately.
REST polling keeps working unchanged. The token travels in the URL, so keep proxy access logs from storing query strings.
The room registry is in memory: run a single instance (or add pub/sub) for realtime fan-out.

## Differences from PHP

- Session: PHP `$_SESSION` becomes a signed httpOnly cookie `auth` (`COOKIE_SECRET`) holding `{utenteId,email,token,token_expires}`; `/session` still re-validates against the DB.
- CORS in-app: echoes `Origin`, `Allow-Credentials: true`, `OPTIONS` returns 204 for every path.
- 500s return `Database error.` / `Errore interno del server.` with `errors: null`; PHP leaked `getMessage()`.
- `GET /login.php` disabled in production by default.
- JSON bodies capped at 1MB (413); invalid JSON is treated as `{}` like `getJsonBody()`.
- SQL: positional, never-reused parameters; `VALUES()` removed from `ON DUPLICATE KEY UPDATE` (value bound again; works on MySQL and MariaDB).
- `DELETE /login.php/account` deletes the user's watchlist rows first (PHP hit a FK error for users with a watchlist).
- `categorie` inserts use `INSERT IGNORE` ("Action"/"action" no longer 500). Film create/update/sync/delete DB work runs in transactions.
- Extra validation: email <= 50 chars, password <= 72 chars (bcrypt limit), `phath` <= 100 chars (422); sync skips names > 100 chars.
- `film.php/debug` (dumped `$_SERVER` and headers) is NOT ported.
- Flat-file `sourcePath` no longer has the leading space PHP produced.
- Async filesystem; film list enrichment runs with bounded concurrency. Recursive delete never follows symlinks, and an empty `phath` no longer deletes `uploads/films/film`.
- Kept as in PHP on purpose: single-film `hlsUploaded` is true whenever a name exists (computed after the fallback path is assigned); `PUT` with `watchlist:true` and no `durataVista` resets progress to 0; episodes without a number sort last (`Number.MAX_SAFE_INTEGER` instead of `PHP_INT_MAX`).
- New password hashes are stored as `$2y$10$` so PHP `password_verify` keeps working on the same table.
- Output JSON is compact (PHP pretty-printed).
