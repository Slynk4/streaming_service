<?php
/**
 * upload.php — Chunked file upload endpoint for film/series video files
 *
 * POST multipart/form-data fields:
 *   film          (file)   — raw chunk blob
 *   filename      (string) — final target filename (e.g. "movie.mp4" or "ep01.mp4")
 *   chunk_index   (int)    — 0-based chunk index
 *   total_chunks  (int)    — total number of chunks
 *   chunk_size    (int)    — nominal chunk size in bytes (informational)
 *   serie_name    (string) — [optional] sanitised series folder name
 *
 * Last chunk triggers reassembly and background HLS transcode (ffmpeg).
 * Non-final chunks return 200 { success: true, message: "Chunk N ricevuto" }.
 *
 * Protected: requires Authorization: Bearer <token>
 */

ini_set('display_errors', '0');
ini_set('html_errors',    '0');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/connect.php';
require_once __DIR__ . '/shared/response.php';
require_once __DIR__ . '/shared/auth.php';
require_once __DIR__ . '/shared/video_utils.php';

// ── Config ────────────────────────────────────────────────────────────────────

define('UPLOAD_DIR',   'uploads/films/');
define('TEMP_DIR',     'uploads/tmp/');
define('UPLOAD_URL',   'uploads/films/');
define('MAX_TOTAL',    1024 * 1024 * 1024 * 10);
define('ALLOWED_EXT',  ['mp4', 'mkv', 'avi', 'mov', 'webm']);
define('ALLOWED_MIME', ['video/mp4', 'video/x-matroska', 'video/x-msvideo', 'video/quicktime', 'video/webm']);

// ── Helpers ───────────────────────────────────────────────────────────────────

function startHlsTranscodeInBackground(string $inputPath, string $playlistPath, string $segmentPatternPath): array
{
    $ffmpegBin = trim((string) shell_exec('command -v ffmpeg 2>/dev/null'));
    if ($ffmpegBin === '') {
        return [false, 'ffmpeg non trovato nel container/server.'];
    }

    $absolutise = static function (string $p): string {
        if ($p === '' || $p[0] === '/') return $p;
        $absDir = realpath(dirname($p)) ?: rtrim(getcwd() ?: '', '/') . '/' . dirname($p);
        return rtrim($absDir, '/') . '/' . basename($p);
    };

    $inputPath          = $absolutise($inputPath);
    $playlistPath       = $absolutise($playlistPath);
    $segmentPatternPath = $absolutise($segmentPatternPath);

    $ffmpegCommand = implode(' ', [
        escapeshellarg($ffmpegBin),
        '-y',
        '-i',                    escapeshellarg($inputPath),
        '-c:v',                  'libx264',
        '-preset',               'superfast',
        '-crf',                  '23',
        '-g',                    '48',
        '-keyint_min',           '48',
        '-sc_threshold',         '0',
        '-c:a',                  'aac',
        '-b:a',                  '128k',
        '-movflags',             '+faststart',
        '-f',                    'hls',
        '-hls_time',             '4',
        '-hls_list_size',        '0',
        '-hls_playlist_type',    'vod',
        '-hls_segment_filename', escapeshellarg($segmentPatternPath),
        escapeshellarg($playlistPath),
    ]);

    $logPath  = dirname($playlistPath) . '/hls_transcode.log';
    $command  = 'nohup sh -c ' . escapeshellarg($ffmpegCommand) . ' > ' . escapeshellarg($logPath) . ' 2>&1 &';
    $exitCode = 0;
    exec($command, $output, $exitCode);

    return $exitCode === 0
        ? [true,  null]
        : [false, 'Impossibile avviare la conversione HLS in background.'];
}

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
        while (!feof($in)) fwrite($out, fread($in, 8 * 1024 * 1024));
        fclose($in);
        unlink($chunkFile);
    }

    fclose($out);
    return [true, null];
}

// ── Validate method & auth ────────────────────────────────────────────────────

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(405, ['success' => false, 'message' => 'Metodo non consentito.']);
}

requireAuth($pdo);

// ── Read and validate chunk metadata ─────────────────────────────────────────

$chunkIndex  = isset($_POST['chunk_index'])  ? (int) $_POST['chunk_index']  : null;
$totalChunks = isset($_POST['total_chunks']) ? (int) $_POST['total_chunks'] : null;
$isChunked   = ($chunkIndex !== null && $totalChunks !== null);

if ($isChunked && ($chunkIndex < 0 || $totalChunks < 1 || $chunkIndex >= $totalChunks)) {
    jsonResponse(422, ['success' => false, 'message' => 'Metadati chunk non validi.']);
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

// ── Sanitise target filename ──────────────────────────────────────────────────

$originalName  = $file['name'];
$requestedName = trim($_POST['filename'] ?? '');
$ext           = strtolower(pathinfo($requestedName !== '' ? $requestedName : $originalName, PATHINFO_EXTENSION));

if (!in_array($ext, ALLOWED_EXT, true)) {
    jsonResponse(415, [
        'success' => false,
        'message' => "Tipo file non supportato (.{$ext}). Consentiti: " . implode(', ', ALLOWED_EXT),
    ]);
}

if ($requestedName !== '') {
    $unique = basename($requestedName);
    $unique = preg_replace('/[\x00-\x1F\x7F]/u', '', $unique);
    if (!is_string($unique) || trim($unique) === '' || $unique === '.' || $unique === '..') {
        jsonResponse(422, ['success' => false, 'message' => 'Nome file non valido.']);
    }
    $expectedSuffix = '.' . $ext;
    $hasSuffix = str_ends_with(strtolower($unique), $expectedSuffix);
    if (!$hasSuffix) $unique .= '.' . $ext;
} else {
    $base   = pathinfo($originalName, PATHINFO_FILENAME);
    $unique = strtolower(preg_replace('/[^a-z0-9\-_]/i', '_', $base)) . '_' . uniqid() . '.' . $ext;
}

// ── Series vs Film routing ────────────────────────────────────────────────────

$rawSerieName = trim($_POST['serie_name'] ?? '');
$isSerie      = $rawSerieName !== '';

// ── Create directories ────────────────────────────────────────────────────────

foreach ([UPLOAD_DIR, TEMP_DIR] as $dir) {
    if (!is_dir($dir) && !mkdir($dir, 0755, true)) {
        jsonResponse(500, ['success' => false, 'message' => "Impossibile creare la cartella: $dir"]);
    }
}

if ($isSerie) {
    $saniSerieName = preg_replace('/[^a-zA-Z0-9\-_]/', '_', $rawSerieName);
    if (!is_string($saniSerieName) || $saniSerieName === '') {
        jsonResponse(422, ['success' => false, 'message' => 'serie_name non valido.']);
    }
    $filmDirName   = $saniSerieName;
    $filmDirPath   = UPLOAD_DIR . $filmDirName . '/';
    $publicFilmDir = UPLOAD_URL . rawurlencode($filmDirName) . '/';
} else {
    $filmDirName   = buildFilmDirName($unique);
    $filmDirPath   = UPLOAD_DIR . $filmDirName . '/';
    $publicFilmDir = UPLOAD_URL . rawurlencode($filmDirName) . '/';
}

if (!is_dir($filmDirPath) && !mkdir($filmDirPath, 0755, true)) {
    jsonResponse(500, ['success' => false, 'message' => 'Impossibile creare la cartella del film/serie.']);
}

if ($isSerie) {
    $episodeDirName   = buildFilmDirName($unique);
    $episodeDirPath   = $filmDirPath . $episodeDirName . '/';
    $publicEpisodeDir = $publicFilmDir . rawurlencode($episodeDirName) . '/';
    if (!is_dir($episodeDirPath) && !mkdir($episodeDirPath, 0755, true)) {
        jsonResponse(500, ['success' => false, 'message' => "Impossibile creare la cartella dell'episodio."]);
    }
} else {
    $episodeDirPath   = $filmDirPath;
    $publicEpisodeDir = $publicFilmDir;
}

$destPath = $episodeDirPath . $unique;

// ── MIME validation (chunk 0 or single-file only) ─────────────────────────────

if (!$isChunked || $chunkIndex === 0) {
    $finfo    = finfo_open(FILEINFO_MIME_TYPE);
    $mimeType = finfo_file($finfo, $file['tmp_name']);
    finfo_close($finfo);
    if (!in_array($mimeType, ALLOWED_MIME, true)) {
        jsonResponse(415, ['success' => false, 'message' => "MIME type non valido: {$mimeType}"]);
    }
} else {
    $mimeType = 'video/' . match($ext) { 'mkv' => 'x-matroska', 'avi' => 'x-msvideo', default => $ext };
}

// ── Single-file (non-chunked) upload ─────────────────────────────────────────

if (!$isChunked) {
    if ($file['size'] > MAX_TOTAL) {
        jsonResponse(413, ['success' => false, 'message' => 'File troppo grande. Massimo 10 GB.']);
    }
    if (file_exists($destPath)) {
        jsonResponse(409, ['success' => false, 'message' => 'File già presente per questo film.', 'errors' => ['File già esistente: ' . $unique]]);
    }
    if (!move_uploaded_file($file['tmp_name'], $destPath)) {
        jsonResponse(500, ['success' => false, 'message' => 'Errore durante il salvataggio del file.']);
    }

    $hlsFilename           = buildHlsFilename($unique);
    $hlsPlaylistPath       = $episodeDirPath . $hlsFilename;
    $segmentBase           = pathinfo($hlsFilename, PATHINFO_FILENAME) . '_%03d.ts';
    $hlsSegmentPatternPath = $episodeDirPath . $segmentBase;

    [$hlsOk, $hlsError] = startHlsTranscodeInBackground($destPath, $hlsPlaylistPath, $hlsSegmentPatternPath);
    if (!$hlsOk) {
        jsonResponse(503, ['success' => false, 'message' => 'File caricato, ma la conversione HLS non è stata avviata.', 'errors' => [$hlsError]]);
    }

    jsonResponse(202, [
        'success' => true,
        'message' => 'File MP4 caricato. Conversione HLS avviata in background.',
        'data'    => [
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

$tempFileKey = buildFilmDirName($unique);
$tempFilmDir = TEMP_DIR . $filmDirName . '_' . $tempFileKey . '/';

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

if (file_exists($chunkDest)) {
    if ($chunkIndex < $totalChunks - 1 || file_exists($destPath)) {
        jsonResponse(200, ['success' => true, 'message' => "Chunk $chunkIndex già ricevuto (idempotente)."]);
    }
}

if (!move_uploaded_file($file['tmp_name'], $chunkDest)) {
    jsonResponse(500, ['success' => false, 'message' => "Impossibile salvare il chunk $chunkIndex."]);
}

if ($chunkIndex < $totalChunks - 1) {
    jsonResponse(200, ['success' => true, 'message' => "Chunk $chunkIndex ricevuto ($chunkIndex/$totalChunks)."]);
}

// ── Last chunk — reassemble ───────────────────────────────────────────────────

if (file_exists($destPath)) {
    array_map('unlink', glob($tempFilmDir . 'chunk_*') ?: []);
    jsonResponse(409, ['success' => false, 'message' => 'File già presente per questo film. Upload consentito una sola volta.', 'errors' => ['File già esistente: ' . $unique]]);
}

[$ok, $assembleError] = reassembleChunks($tempFilmDir, $unique, $totalChunks, $destPath);
if (!$ok) {
    jsonResponse(500, ['success' => false, 'message' => $assembleError]);
}

@array_map('unlink', glob($tempFilmDir . 'chunk_*') ?: []);
@rmdir($tempFilmDir);

$totalSize = filesize($destPath);
if ($totalSize === false || $totalSize > MAX_TOTAL) {
    @unlink($destPath);
    jsonResponse(413, ['success' => false, 'message' => 'File assemblato troppo grande. Massimo 10 GB.']);
}

$hlsFilename           = buildHlsFilename($unique);
$hlsPlaylistPath       = $episodeDirPath . $hlsFilename;
$segmentBase           = pathinfo($hlsFilename, PATHINFO_FILENAME) . '_%03d.ts';
$hlsSegmentPatternPath = $episodeDirPath . $segmentBase;

[$hlsOk, $hlsError] = startHlsTranscodeInBackground($destPath, $hlsPlaylistPath, $hlsSegmentPatternPath);
if (!$hlsOk) {
    jsonResponse(503, ['success' => false, 'message' => 'File caricato, ma la conversione HLS non è stata avviata.', 'errors' => [$hlsError]]);
}

jsonResponse(202, [
    'success' => true,
    'message' => 'File MP4 caricato (chunked). Conversione HLS avviata in background.',
    'data'    => [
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
