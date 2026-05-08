<?php
/**
 * upload.php — Chunked file upload endpoint for film/series video files
 *
 * Accepts chunked uploads from the frontend (POST multipart/form-data).
 * Each request carries one chunk of the file plus metadata:
 *
 *   film          (file)    — the raw chunk blob
 *   filename      (string)  — final target filename (e.g. "the_dark_knight.mp4" or "ep01.mp4")
 *   chunk_index   (int)     — 0-based index of this chunk
 *   total_chunks  (int)     — total number of chunks
 *   chunk_size    (int)     — nominal chunk size in bytes (informational)
 *   serie_name    (string)  — [OPTIONAL] sanitised series folder name.
 *                             When present, the episode is saved directly into
 *                             uploads/films/{serie_name}/{filename} instead of
 *                             the default per-film sub-folder.
 *
 * The last chunk (chunk_index == total_chunks - 1) triggers:
 *   1. Reassembly of all temp files into the final video file
 *   2. HLS transcode via ffmpeg (background)
 *   3. 202 response identical to the original single-upload response
 *
 * Non-final chunks return 200 { success: true, message: "Chunk N ricevuto" }.
 *
 * Protected: requires Authorization: Bearer <token>
 */

ini_set('display_errors', '0');
ini_set('html_errors', '0');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/connect.php';

// ── Helpers ───────────────────────────────────────────────────────────────────

function jsonResponse(int $code, array $body): void
{
    header('Content-Type: application/json; charset=utf-8');
    http_response_code($code);

    $success = array_key_exists('success', $body) ? (bool) $body['success'] : $code < 400;
    $message = $body['message'] ?? null;
    $data    = $body['data']    ?? null;

    $errors = null;
    if (array_key_exists('errors', $body) && is_array($body['errors'])) {
        $errors = $body['errors'];
    } elseif (array_key_exists('error', $body)) {
        $errors = [$body['error']];
    }

    $reserved = ['success', 'message', 'data', 'errors', 'error'];
    $meta = [];
    foreach ($body as $key => $value) {
        if (!in_array($key, $reserved, true)) {
            $meta[$key] = $value;
        }
    }

    echo json_encode([
        'success' => $success,
        'message' => $message,
        'data'    => $data,
        'errors'  => $errors,
        'meta'    => !empty($meta) ? $meta : null,
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}

function getBearerToken(): string
{
    $headers = function_exists('getallheaders') ? getallheaders() : [];
    foreach ($headers as $key => $value) {
        if (strtolower($key) === 'authorization') {
            if (preg_match('/Bearer\s+(.+)$/i', $value, $m)) return trim($m[1]);
        }
    }
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/Bearer\s+(.+)$/i', $header, $m)) return trim($m[1]);
    return '';
}

function requireAuth(PDO $pdo): array
{
    $token = getBearerToken();
    if ($token === '') {
        jsonResponse(401, ['success' => false, 'message' => 'Token mancante.']);
    }

    $stmt = $pdo->prepare(
        "SELECT utenteId, email, token_expires FROM utente WHERE token = :token LIMIT 1"
    );
    $stmt->execute(['token' => $token]);
    $user = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$user) {
        jsonResponse(401, ['success' => false, 'message' => 'Token non valido.']);
    }

    if ($user['token_expires'] && strtotime($user['token_expires']) < time()) {
        $pdo->prepare("UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = :id")
            ->execute(['id' => $user['utenteId']]);
        jsonResponse(401, ['success' => false, 'message' => 'Token scaduto.']);
    }

    return ['utenteId' => (int)$user['utenteId'], 'email' => $user['email']];
}

function buildHlsFilename(string $fileName): string
{
    $replaced = preg_replace('/\.[^\.\/\\\\]+$/', '.m3u8', $fileName);
    if (!is_string($replaced) || $replaced === $fileName) {
        return $fileName . '.m3u8';
    }
    return $replaced;
}

function buildFilmDirName(string $fileName): string
{
    $base      = pathinfo($fileName, PATHINFO_FILENAME);
    $sanitized = preg_replace('/[^a-zA-Z0-9\-_]/', '_', (string) $base);
    return $sanitized !== '' ? $sanitized : 'film';
}

function startHlsTranscodeInBackground(string $inputPath, string $playlistPath, string $segmentPatternPath): array
{
    $ffmpegBin = trim((string) shell_exec('command -v ffmpeg 2>/dev/null'));
    if ($ffmpegBin === '') {
        return [false, 'ffmpeg non trovato nel container/server.'];
    }

    // Resolve every path to an absolute one. The ffmpeg process is started
    // detached via `nohup sh -c '…' &`, which can run with a different
    // working directory than the PHP script. With relative paths the .ts
    // segments and the .m3u8 playlist could land in different folders (or
    // disappear entirely). dirname()+realpath() handles files that don't
    // exist yet (the playlist + segments).
    $absolutise = static function (string $p): string {
        if ($p === '') return $p;
        if ($p[0] === '/') return $p;
        $dir  = dirname($p);
        $base = basename($p);
        $absDir = realpath($dir);
        if ($absDir === false) {
            $absDir = rtrim(getcwd() ?: '', '/') . '/' . $dir;
        }
        return rtrim($absDir, '/') . '/' . $base;
    };

    $inputPath           = $absolutise($inputPath);
    $playlistPath        = $absolutise($playlistPath);
    $segmentPatternPath  = $absolutise($segmentPatternPath);

    $ffmpegCommand = implode(' ', [
        escapeshellarg($ffmpegBin),
        '-y',
        '-i',            escapeshellarg($inputPath),
        '-c:v',          'libx264',
        '-preset',       'superfast',
        '-crf',          '23',
        '-g',            '48',
        '-keyint_min',   '48',
        '-sc_threshold', '0',
        '-c:a',          'aac',
        '-b:a',          '128k',
        '-movflags',     '+faststart',
        '-f',            'hls',
        '-hls_time',     '4',
        '-hls_list_size','0',
        '-hls_playlist_type', 'vod',
        '-hls_segment_filename', escapeshellarg($segmentPatternPath),
        escapeshellarg($playlistPath),
    ]);

    $logPath = dirname($playlistPath) . '/hls_transcode.log';
    $command = 'nohup sh -c ' . escapeshellarg($ffmpegCommand)
             . ' > ' . escapeshellarg($logPath) . ' 2>&1 &';

    $output   = [];
    $exitCode = 0;
    exec($command, $output, $exitCode);

    if ($exitCode !== 0) {
        return [false, 'Impossibile avviare la conversione HLS in background.'];
    }
    return [true, null];
}

/**
 * Reassemble all chunk temp-files into the final destination file.
 * Returns [true, null] on success or [false, errorMessage].
 */
function reassembleChunks(string $tempDir, string $filename, int $totalChunks, string $destPath): array
{
    $out = fopen($destPath, 'wb');
    if (!$out) {
        return [false, 'Impossibile creare il file finale.'];
    }

    $tempDir = rtrim($tempDir, '/') . '/';
    for ($i = 0; $i < $totalChunks; $i++) {
        $chunkFile = $tempDir . 'chunk_' . $i;
        if (!file_exists($chunkFile)) {
            fclose($out);
            return [false, "Chunk mancante: $i di $totalChunks."];
        }
        $in = fopen($chunkFile, 'rb');
        if (!$in) {
            fclose($out);
            return [false, "Impossibile leggere il chunk $i."];
        }
        while (!feof($in)) {
            fwrite($out, fread($in, 8 * 1024 * 1024)); // copy in 8 MB slices
        }
        fclose($in);
        unlink($chunkFile); // free temp space immediately
    }

    fclose($out);
    return [true, null];
}

// ── Config ────────────────────────────────────────────────────────────────────

define('UPLOAD_DIR',   'uploads/films/');
define('TEMP_DIR',     'uploads/tmp/');
define('UPLOAD_URL',   'uploads/films/');
define('MAX_TOTAL',    1024 * 1024 * 1024 * 10); // 10 GB assembled
define('ALLOWED_EXT',  ['mp4', 'mkv', 'avi', 'mov', 'webm']);
define('ALLOWED_MIME', ['video/mp4', 'video/x-matroska', 'video/x-msvideo', 'video/quicktime', 'video/webm']);

// ── Only POST allowed ─────────────────────────────────────────────────────────

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(405, ['success' => false, 'message' => 'Metodo non consentito.']);
}

requireAuth($pdo);

// ── Read and validate chunk metadata ─────────────────────────────────────────

$chunkIndex  = isset($_POST['chunk_index'])  ? (int) $_POST['chunk_index']  : null;
$totalChunks = isset($_POST['total_chunks']) ? (int) $_POST['total_chunks'] : null;

// Support both single-upload (no chunk fields) and chunked upload.
$isChunked = ($chunkIndex !== null && $totalChunks !== null);

if ($isChunked) {
    if ($chunkIndex < 0 || $totalChunks < 1 || $chunkIndex >= $totalChunks) {
        jsonResponse(422, ['success' => false, 'message' => 'Metadati chunk non validi.']);
    }
}

// ── Validate file field ───────────────────────────────────────────────────────

if (!isset($_FILES['film']) || $_FILES['film']['error'] === UPLOAD_ERR_NO_FILE) {
    jsonResponse(400, ['success' => false, 'message' => 'Nessun file ricevuto. Usa il campo "film".']);
}

$file  = $_FILES['film'];
$error = $file['error'];

if ($error !== UPLOAD_ERR_OK) {
    $errors = [
        UPLOAD_ERR_INI_SIZE   => 'File troppo grande (limite php.ini).',
        UPLOAD_ERR_FORM_SIZE  => 'File troppo grande (limite form).',
        UPLOAD_ERR_PARTIAL    => 'Upload incompleto.',
        UPLOAD_ERR_NO_TMP_DIR => 'Cartella temporanea mancante.',
        UPLOAD_ERR_CANT_WRITE => 'Impossibile scrivere su disco.',
        UPLOAD_ERR_EXTENSION  => 'Upload bloccato da estensione PHP.',
    ];
    jsonResponse(500, ['success' => false, 'message' => $errors[$error] ?? "Errore upload ($error)."]);
}

// ── Determine / sanitise target filename ─────────────────────────────────────

$originalName  = $file['name'];
$requestedName = trim($_POST['filename'] ?? '');

$ext = strtolower(pathinfo(
    $requestedName !== '' ? $requestedName : $originalName,
    PATHINFO_EXTENSION
));

if (!in_array($ext, ALLOWED_EXT, true)) {
    jsonResponse(415, [
        'success' => false,
        'message' => "Tipo file non supportato (.{$ext}). Consentiti: " . implode(', ', ALLOWED_EXT),
    ]);
}

// Build the final filename exactly as the original upload.php did.
if ($requestedName !== '') {
    $unique = basename($requestedName);
    $unique = preg_replace('/[\x00-\x1F\x7F]/u', '', $unique);
    if (!is_string($unique) || trim($unique) === '' || $unique === '.' || $unique === '..') {
        jsonResponse(422, ['success' => false, 'message' => 'Nome file non valido.']);
    }
    $expectedSuffix = '.' . $ext;
    $hasSuffix = function_exists('str_ends_with')
        ? str_ends_with(strtolower($unique), $expectedSuffix)
        : substr(strtolower($unique), -strlen($expectedSuffix)) === $expectedSuffix;
    if (!$hasSuffix) $unique .= '.' . $ext;
} else {
    $base   = pathinfo($originalName, PATHINFO_FILENAME);
    $unique = strtolower(preg_replace('/[^a-z0-9\-_]/i', '_', $base)) . '_' . uniqid() . '.' . $ext;
}

// ── Serie vs Film routing ─────────────────────────────────────────────────────
//
// If the caller supplies `serie_name` we store the episode directly inside the
// series folder (uploads/films/{serie_name}/{episode.mp4}) instead of creating
// a sub-folder named after the episode file.

$rawSerieName = trim($_POST['serie_name'] ?? '');
$isSerie = $rawSerieName !== '';

// ── Create directories ────────────────────────────────────────────────────────

foreach ([UPLOAD_DIR, TEMP_DIR] as $dir) {
    if (!is_dir($dir) && !mkdir($dir, 0755, true)) {
        jsonResponse(500, ['success' => false, 'message' => "Impossibile creare la cartella: $dir"]);
    }
}

if ($isSerie) {
    // Sanitise the series name exactly like buildFilmDirName does for filenames.
    $saniSerieName = preg_replace('/[^a-zA-Z0-9\-_]/', '_', $rawSerieName);
    if (!is_string($saniSerieName) || $saniSerieName === '') {
        jsonResponse(422, ['success' => false, 'message' => 'serie_name non valido.']);
    }
    $filmDirName   = $saniSerieName;
    $filmDirPath   = UPLOAD_DIR . $filmDirName . '/';
    $publicFilmDir = UPLOAD_URL . rawurlencode($filmDirName) . '/';
} else {
    $filmDirName    = buildFilmDirName($unique);
    $filmDirPath    = UPLOAD_DIR . $filmDirName . '/';
    $publicFilmDir  = UPLOAD_URL . rawurlencode($filmDirName) . '/';
}

if (!is_dir($filmDirPath) && !mkdir($filmDirPath, 0755, true)) {
    jsonResponse(500, ['success' => false, 'message' => 'Impossibile creare la cartella del film/serie.']);
}

// For series each episode gets its own sub-folder named after the episode
// (sanitised), mirroring the per-film layout. Films keep the existing layout.
//   uploads/films/{serie_name}/{episode_basename}/{episode.mp4}
//   uploads/films/{serie_name}/{episode_basename}/{episode.m3u8}
if ($isSerie) {
    $episodeDirName = buildFilmDirName($unique);
    $episodeDirPath = $filmDirPath . $episodeDirName . '/';
    $publicEpisodeDir = $publicFilmDir . rawurlencode($episodeDirName) . '/';
    if (!is_dir($episodeDirPath) && !mkdir($episodeDirPath, 0755, true)) {
        jsonResponse(500, ['success' => false, 'message' => 'Impossibile creare la cartella dell\'episodio.']);
    }
} else {
    $episodeDirPath   = $filmDirPath;
    $publicEpisodeDir = $publicFilmDir;
}

$destPath = $episodeDirPath . $unique;

// ── MIME validation — only on chunk 0 (or single-file upload) ────────────────
// For subsequent chunks the blob has no meaningful MIME, so skip the check.

if (!$isChunked || $chunkIndex === 0) {
    $finfo    = finfo_open(FILEINFO_MIME_TYPE);
    $mimeType = finfo_file($finfo, $file['tmp_name']);
    finfo_close($finfo);

    if (!in_array($mimeType, ALLOWED_MIME, true)) {
        jsonResponse(415, ['success' => false, 'message' => "MIME type non valido: {$mimeType}"]);
    }
} else {
    // For middle/last chunks we still need a mime placeholder for the final response.
    $mimeType = 'video/' . ($ext === 'mkv' ? 'x-matroska' : ($ext === 'avi' ? 'x-msvideo' : $ext));
}

// ── Non-chunked (single file) — behave exactly like the original ──────────────

if (!$isChunked) {
    if ($file['size'] > MAX_TOTAL) {
        jsonResponse(413, ['success' => false, 'message' => 'File troppo grande. Massimo 10 GB.']);
    }

    if (file_exists($destPath)) {
        jsonResponse(409, [
            'success' => false,
            'message' => 'File già presente per questo film.',
            'errors'  => ['File già esistente: ' . $unique],
        ]);
    }

    if (!move_uploaded_file($file['tmp_name'], $destPath)) {
        jsonResponse(500, ['success' => false, 'message' => 'Errore durante il salvataggio del file.']);
    }

    // Trigger HLS
    $hlsFilename         = buildHlsFilename($unique);
    $hlsPlaylistPath     = $episodeDirPath . $hlsFilename;
    $segmentBase         = pathinfo($hlsFilename, PATHINFO_FILENAME) . '_%03d.ts';
    $hlsSegmentPatternPath = $episodeDirPath . $segmentBase;

    [$hlsOk, $hlsError] = startHlsTranscodeInBackground($destPath, $hlsPlaylistPath, $hlsSegmentPatternPath);
    if (!$hlsOk) {
        jsonResponse(503, [
            'success' => false,
            'message' => 'File caricato, ma la conversione HLS non è stata avviata.',
            'errors'  => [$hlsError],
        ]);
    }

    jsonResponse(202, [
        'success'       => true,
        'message'       => 'File MP4 caricato. Conversione HLS avviata in background.',
        'data'          => [
            'filename'      => $unique,
            'original_name' => $originalName,
            'film_dir'      => $filmDirName,
            'is_serie'      => $isSerie,
            'serie_name'    => $isSerie ? $filmDirName : null,
            'path'          => $publicEpisodeDir . rawurlencode($unique),
            'hls_filename'  => $hlsFilename,
            'hls_path'      => $publicEpisodeDir . rawurlencode($hlsFilename),
            'hls_uploaded'  => false,
            'hls_status'    => 'processing',
            'size_bytes'    => $file['size'],
            'mime_type'     => $mimeType,
        ],
    ]);
}

// ── Chunked upload ────────────────────────────────────────────────────────────

// Each film/episode gets its own temp subfolder keyed by dir+filename,
// so concurrent uploads of different films/episodes never collide.
// The filename portion is sanitised the same way as $filmDirName so that
// spaces/parens/apostrophes in the requested filename never end up on disk.
$tempFileKey = buildFilmDirName($unique);
$tempFilmDir = TEMP_DIR . $filmDirName . '_' . $tempFileKey . '/';

// Back-compat: if chunks from an earlier upload landed in the pre-series
// temp dir (TEMP_DIR . $filmDirName . '/') keep using that one so the
// in-flight upload can still complete. Films only — for series the legacy
// path would mix episodes together.
if (!$isSerie && !is_dir($tempFilmDir)) {
    $legacyTempDir = TEMP_DIR . $filmDirName . '/';
    if (is_dir($legacyTempDir) && glob($legacyTempDir . 'chunk_*')) {
        $tempFilmDir = $legacyTempDir;
    }
}

if (!is_dir($tempFilmDir) && !mkdir($tempFilmDir, 0755, true)) {
    jsonResponse(500, ['success' => false, 'message' => 'Impossibile creare la cartella temporanea.']);
}

$chunkDest = $tempFilmDir . 'chunk_' . $chunkIndex;

// Prevent duplicate chunk uploads (idempotency).
if (file_exists($chunkDest)) {
    // Idempotent: just acknowledge the chunk without re-writing it.
    // For the last chunk we still need to check if assembly already happened.
    if ($chunkIndex < $totalChunks - 1 || file_exists($destPath)) {
        jsonResponse(200, [
            'success' => true,
            'message' => "Chunk $chunkIndex già ricevuto (idempotente).",
        ]);
    }
}

if (!move_uploaded_file($file['tmp_name'], $chunkDest)) {
    jsonResponse(500, ['success' => false, 'message' => "Impossibile salvare il chunk $chunkIndex."]);
}

// ── Intermediate chunk — just acknowledge ────────────────────────────────────

if ($chunkIndex < $totalChunks - 1) {
    jsonResponse(200, [
        'success' => true,
        'message' => "Chunk $chunkIndex ricevuto ($chunkIndex/$totalChunks).",
    ]);
}

// ── Last chunk — reassemble ───────────────────────────────────────────────────

// Prevent overwrite (same guard as original).
if (file_exists($destPath)) {
    // Clean up temp dir
    array_map('unlink', glob($tempFilmDir . 'chunk_*') ?: []);
    jsonResponse(409, [
        'success' => false,
        'message' => 'File già presente per questo film. Upload consentito una sola volta.',
        'errors'  => ['File già esistente: ' . $unique],
    ]);
}

[$ok, $assembleError] = reassembleChunks($tempFilmDir, $unique, $totalChunks, $destPath);
if (!$ok) {
    jsonResponse(500, ['success' => false, 'message' => $assembleError]);
}

// Clean up temp dir
@array_map('unlink', glob($tempFilmDir . 'chunk_*') ?: []);
@rmdir($tempFilmDir);

// Validate assembled size
$totalSize = filesize($destPath);
if ($totalSize === false || $totalSize > MAX_TOTAL) {
    @unlink($destPath);
    jsonResponse(413, ['success' => false, 'message' => 'File assemblato troppo grande. Massimo 10 GB.']);
}

// ── Trigger HLS transcode ─────────────────────────────────────────────────────

$hlsFilename           = buildHlsFilename($unique);
$hlsPlaylistPath       = $episodeDirPath . $hlsFilename;
$segmentBase           = pathinfo($hlsFilename, PATHINFO_FILENAME) . '_%03d.ts';
$hlsSegmentPatternPath = $episodeDirPath . $segmentBase;

[$hlsOk, $hlsError] = startHlsTranscodeInBackground($destPath, $hlsPlaylistPath, $hlsSegmentPatternPath);
if (!$hlsOk) {
    jsonResponse(503, [
        'success' => false,
        'message' => 'File caricato, ma la conversione HLS non è stata avviata.',
        'errors'  => [$hlsError],
    ]);
}

// ── 202 — identical shape to the original single-file response ────────────────
jsonResponse(202, [
    'success'       => true,
    'message'       => 'File MP4 caricato (chunked). Conversione HLS avviata in background.',
    'data'          => [
        'filename'      => $unique,
        'original_name' => $originalName,
        'film_dir'      => $filmDirName,
        'is_serie'      => $isSerie,
        'serie_name'    => $isSerie ? $filmDirName : null,
        'path'          => $publicEpisodeDir . rawurlencode($unique),
        'hls_filename'  => $hlsFilename,
        'hls_path'      => $publicEpisodeDir . rawurlencode($hlsFilename),
        'hls_uploaded'  => false,
        'hls_status'    => 'processing',
        'size_bytes'    => $totalSize,
        'mime_type'     => $mimeType,
        'chunks'        => $totalChunks,
    ],
]);