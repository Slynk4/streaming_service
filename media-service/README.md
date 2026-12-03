# media-service

Rust (axum + tokio) replacement for `server/upload.php` and Apache's static serving of `/uploads/*`.
Same on-disk layout, URLs and JSON envelope, so the PHP/Node API (`hlsUploaded` = `file_exists(<name>.m3u8)`) keeps working.

## Endpoints
- `POST /upload.php` multipart (`film`, `filename`, `chunk_index`, `total_chunks`, `chunk_size`, `serie_name`), `Authorization: Bearer <token>`.
  202 when HLS conversion is queued, 200 for intermediate chunks, 409 duplicate, 413/415/422/400/401/503 as in PHP.
  Chunks may be uploaded in parallel and in any order; the request that completes the set reassembles (once) and returns 202.
- `GET|HEAD /uploads/*` streaming with Range/ETag/Last-Modified, public (no auth, as before).
- `GET /healthz`

## Config (env)
| var | default | |
|---|---|---|
| `PORT` | 3001 | |
| `UPLOAD_ROOT` | `./uploads` | contains `films/` and `tmp/` |
| `TRANSCODE_CONCURRENCY` | max(1, cpus/2) | parallel ffmpeg processes |
| `FFMPEG_BIN` | `ffmpeg` | |
| `host`, `db`, `dbuser`, `dbpassword` | | MySQL (same names as `server/config.php`); optional `dbport` (3306) |
| `DEV_SKIP_AUTH` | unset | only the exact value `1` disables auth. Local testing only. |

## HLS
ffmpeg is run with the same arguments as upload.php. The playlist is written to `<name>.m3u8.part` and renamed to `<name>.m3u8`
only on success. On start-up, sources under `films/` without a playlist are re-queued and stale `*.part` files removed.

## Run / test
    cargo test
    UPLOAD_ROOT=./uploads DEV_SKIP_AUTH=1 cargo run --release
    docker build -t media-service . && docker run -p 3001:3001 -v uploads:/data/uploads -e host=... -e db=... -e dbuser=... -e dbpassword=... media-service

Mount the same volume that Apache/Node use for `uploads/` (UID 10001 must be able to write it). Route `/upload.php` and `/uploads/*` to this service in the gateway.
