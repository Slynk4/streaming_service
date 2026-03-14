<?php

/**
 * upload.php — File upload endpoint for film video files
 *
 * POST /upload.php   (multipart/form-data, field: "film")
 *   -> Saves the file to /uploads/films/ and returns the path
 *
 * Protected: requires Authorization: Bearer <token>
 */

<<<<<<< HEAD

require_once __DIR__ . '/cors.php';
setCorsHeaders();
=======
/*
header('Access-Control-Allow-Origin: *');

header("Access-Control-Allow-Headers: Content-Type, Authorization");
header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Credentials: true");
header("Content-Type: application/json");
>>>>>>> 64398cae4e60eb62d55d073668ad290eaf5dcc76

*/
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/connect.php';



// ── Helpers ───────────────────────────────────────────────────────────────────
function jsonResponse(int $code, array $body): void
{
    http_response_code($code);
    echo json_encode($body, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}

function getBearerToken(): string
{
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

// ── Config ────────────────────────────────────────────────────────────────────
define('UPLOAD_DIR',  __DIR__ . '/uploads/films/');
define('UPLOAD_URL',  '/uploads/films/');
define('MAX_SIZE',    1024 * 1024 * 1024 * 4); // 4 GB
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
    jsonResponse(413, ['success' => false, 'message' => 'File troppo grande. Massimo 4 GB.']);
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
    $unique = preg_replace("/[^a-zA-Z0-9.\-_]/", "_", basename($requestedName));
    if (!str_ends_with(strtolower($unique), "." . $ext)) $unique .= "." . $ext;
} else {
    $base   = pathinfo($originalName, PATHINFO_FILENAME);
    $unique = strtolower(preg_replace("/[^a-z0-9\-_]/i", "_", $base)) . "_" . uniqid() . "." . $ext;
}
$destPath = UPLOAD_DIR . $unique;

// ── Move file ─────────────────────────────────────────────────────────────────
if (!move_uploaded_file($file['tmp_name'], $destPath)) {
    jsonResponse(500, ['success' => false, 'message' => 'Errore durante il salvataggio del file.']);
}

// ── Success ───────────────────────────────────────────────────────────────────
jsonResponse(201, [
    'success'       => true,
    'message'       => 'File caricato con successo.',
    'data'          => [
        'filename'      => $unique,
        'original_name' => $originalName,
        'path'          => UPLOAD_URL . $unique,
        'size_bytes'    => $file['size'],
        'mime_type'     => $mimeType,
    ],
]);