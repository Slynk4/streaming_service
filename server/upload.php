<?php
/**
 * upload.php — File upload endpoint for film video files
 *
 * POST /upload.php   (multipart/form-data, field: "film")
 *   -> Saves the file to /uploads/films/ and returns the path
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
    $data    = $body['data'] ?? null;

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

    $payload = [
        'success' => $success,
        'message' => $message,
        'data'    => $data,
        'errors'  => $errors,
        'meta'    => !empty($meta) ? $meta : null,
    ];

    echo json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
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
    $base = pathinfo($fileName, PATHINFO_FILENAME);
    $sanitized = preg_replace('/[^a-zA-Z0-9\-_]/', '_', (string) $base);
    return $sanitized !== '' ? $sanitized : 'film';
}

function startHlsTranscodeInBackground(string $inputPath, string $playlistPath, string $segmentPatternPath): array
{
    $ffmpegBin = trim((string) shell_exec('command -v ffmpeg 2>/dev/null'));
    if ($ffmpegBin === '') {
        return [false, 'ffmpeg non trovato nel container/server.'];
    }

    $ffmpegCommand = implode(' ', [
        escapeshellarg($ffmpegBin),
        '-y',
        '-i', escapeshellarg($inputPath),
        '-c:v', 'libx264',
        '-preset', 'superfast',
        '-crf', '23',
        '-g', '48',
        '-keyint_min', '48',
        '-sc_threshold', '0',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        '-f', 'hls',
        '-hls_time', '4',
        '-hls_list_size', '0',
        '-hls_playlist_type', 'vod',
        '-hls_segment_filename', escapeshellarg($segmentPatternPath),
        escapeshellarg($playlistPath)
    ]);
    $logPath = dirname($playlistPath) . '/hls_transcode.log';
    $command = 'nohup sh -c ' . escapeshellarg($ffmpegCommand) . ' > ' . escapeshellarg($logPath) . ' 2>&1 &';

    $output = [];
    $exitCode = 0;
    exec($command, $output, $exitCode);
    if ($exitCode !== 0) {
        return [false, 'Impossibile avviare la conversione HLS in background.'];
    }

    return [true, null];
}

// ── Config ────────────────────────────────────────────────────────────────────
define('UPLOAD_DIR',  __DIR__ . '/uploads/films/');
define('UPLOAD_URL',  '/uploads/films/');
define('MAX_SIZE',    1024 * 1024 * 1024 * 10); // 10 GB
define('ALLOWED_EXT', ['mp4', 'mkv', 'avi', 'mov', 'webm']);

// ── Only POST allowed ─────────────────────────────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(405, ['success' => false, 'message' => 'Metodo non consentito.']);
}

requireAuth($pdo);

// ── Validate file ─────────────────────────────────────────────────────────────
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

// Size check
if ($file['size'] > MAX_SIZE) {
    jsonResponse(413, ['success' => false, 'message' => 'File troppo grande. Massimo 10 GB.']);
}

// Extension check
$originalName = $file['name'];
$ext          = strtolower(pathinfo($originalName, PATHINFO_EXTENSION));

if (!in_array($ext, ALLOWED_EXT, true)) {
    jsonResponse(415, [
        'success' => false,
        'message' => "Tipo file non supportato (.{$ext}). Consentiti: " . implode(', ', ALLOWED_EXT),
    ]);
}

// MIME type check
$finfo    = finfo_open(FILEINFO_MIME_TYPE);
$mimeType = finfo_file($finfo, $file['tmp_name']);
finfo_close($finfo);

$allowedMimes = ['video/mp4','video/x-matroska','video/x-msvideo','video/quicktime','video/webm'];
if (!in_array($mimeType, $allowedMimes, true)) {
    jsonResponse(415, ['success' => false, 'message' => "MIME type non valido: {$mimeType}"]);
}

// ── Create upload dir if needed ───────────────────────────────────────────────
if (!is_dir(UPLOAD_DIR)) {
    if (!mkdir(UPLOAD_DIR, 0755, true)) {
        jsonResponse(500, ['success' => false, 'message' => 'Impossibile creare la cartella uploads.']);
    }
}

// ── Build filename ────────────────────────────────────────────────────────────
// Use filename sent by frontend (matches phath in DB), or sanitise the original.
$requestedName = trim($_POST["filename"] ?? "");
if ($requestedName !== "") {
    $unique = basename($requestedName);
    $unique = preg_replace('/[\x00-\x1F\x7F]/u', '', $unique);
    if (!is_string($unique) || trim($unique) === '' || $unique === '.' || $unique === '..') {
        jsonResponse(422, ['success' => false, 'message' => 'Nome file non valido.']);
    }
    $expectedSuffix = "." . $ext;
    $hasSuffix = function_exists('str_ends_with')
        ? str_ends_with(strtolower($unique), $expectedSuffix)
        : substr(strtolower($unique), -strlen($expectedSuffix)) === $expectedSuffix;
    if (!$hasSuffix) $unique .= "." . $ext;
} else {
    $base   = pathinfo($originalName, PATHINFO_FILENAME);
    $unique = strtolower(preg_replace("/[^a-z0-9\-_]/i", "_", $base)) . "_" . uniqid() . "." . $ext;
}
$destPath = UPLOAD_DIR . $unique;
$filmDirName = buildFilmDirName($unique);
$filmDirPath = UPLOAD_DIR . $filmDirName . '/';
$publicFilmDir = UPLOAD_URL . rawurlencode($filmDirName) . '/';

if (!is_dir($filmDirPath) && !mkdir($filmDirPath, 0755, true)) {
    jsonResponse(500, ['success' => false, 'message' => 'Impossibile creare la cartella del film.']);
}
$destPath = $filmDirPath . $unique;

// Prevent re-upload/overwrite: one upload per film filename.
if (file_exists($destPath)) {
    jsonResponse(409, [
        'success' => false,
        'message' => 'File gia presente per questo film. Upload consentito una sola volta.',
        'errors'  => ['File gia esistente: ' . $unique],
    ]);
}

// ── Move file ─────────────────────────────────────────────────────────────────
if (!move_uploaded_file($file['tmp_name'], $destPath)) {
    jsonResponse(500, ['success' => false, 'message' => 'Errore durante il salvataggio del file.']);
}

// ── Queue HLS generation (.m3u8 + .ts) in background ─────────────────────────
$hlsFilename = buildHlsFilename($unique);
$hlsPlaylistPath = $filmDirPath . $hlsFilename;
$segmentBase = pathinfo($hlsFilename, PATHINFO_FILENAME) . '_%03d.ts';
$hlsSegmentPatternPath = $filmDirPath . $segmentBase;

[$hlsOk, $hlsError] = startHlsTranscodeInBackground($destPath, $hlsPlaylistPath, $hlsSegmentPatternPath);
if (!$hlsOk) {
    jsonResponse(503, [
        'success' => false,
        'message' => 'File caricato, ma la conversione HLS non e stata avviata.',
        'errors'  => [$hlsError],
    ]);
}

// ── Success ───────────────────────────────────────────────────────────────────
jsonResponse(202, [
    'success'       => true,
    'message'       => 'File MP4 caricato. Conversione HLS avviata in background.',
    'data'          => [
        'filename'      => $unique,
        'original_name' => $originalName,
        'film_dir'      => $filmDirName,
        'path'          => $publicFilmDir . rawurlencode($unique),
        'hls_filename'  => $hlsFilename,
        'hls_path'      => $publicFilmDir . rawurlencode($hlsFilename),
        'hls_uploaded'  => false,
        'hls_status'    => 'processing',
        'size_bytes'    => $file['size'],
        'mime_type'     => $mimeType,
    ],
]);