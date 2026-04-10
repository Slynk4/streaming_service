<?php

/**
 * film.php — Full CRUD API for the film table
 * All routes are protected (Authorization: Bearer <token>)
 *
 * Routes:
 *   GET    /film.php          -> list all films
 *   GET    /film.php/{id}     -> get a single film
 *   POST   /film.php          -> add a new film
 *   PUT    /film.php/{id}     -> update a film
 *   DELETE /film.php/{id}     -> delete a film
 */

 /*
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
*/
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

function getJsonBody(): array
{
    $raw  = file_get_contents('php://input');
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function getBearerToken(): string
{
    // getallheaders() works with both mod_php and PHP-FPM
    $headers = getallheaders();
    
    // Case-insensitive search (headers can vary in capitalization)
    foreach ($headers as $key => $value) {
        if (strtolower($key) === 'authorization') {
            if (preg_match('/Bearer\s+(.+)$/i', $value, $m)) return trim($m[1]);
        }
    }

    // Fallback to $_SERVER just in case
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/Bearer\s+(.+)$/i', $header, $m)) return trim($m[1]);

    return '';
}


function requireAuth(PDO $pdo): array
{
    $token = getBearerToken();

    if ($token === '') {
        jsonResponse(401, [
            'success' => false,
            'message' => "Token mancante. Header richiesto: Authorization: Bearer <$token>",
        ]);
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
        jsonResponse(401, ['success' => false, 'message' => 'Token scaduto. Effettua nuovamente il login.']);
    }

    return ['utenteId' => (int)$user['utenteId'], 'email' => $user['email']];
}

function buildPublicBaseUrl(): string
{
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    return $scheme . '://' . $host;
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

function buildFilmDirCandidates(string $fileName): array
{
    $base = pathinfo($fileName, PATHINFO_FILENAME);
    $safeBase = is_string($base) ? trim($base) : '';
    $underscore = preg_replace('/[^a-zA-Z0-9\-_]/', '_', $safeBase);
    $dash = preg_replace('/[^a-zA-Z0-9\-]/', '-', str_replace('_', '-', $safeBase));
    $compact = preg_replace('/[^a-zA-Z0-9]/', '', $safeBase);

    $candidates = array_values(array_filter(array_unique([
        $safeBase,
        is_string($underscore) ? $underscore : '',
        is_string($dash) ? $dash : '',
        is_string($compact) ? $compact : '',
    ]), static fn($v) => is_string($v) && $v !== ''));

    return !empty($candidates) ? $candidates : ['film'];
}

function enrichFilmForStreaming(array $film, string $uploadDir, string $baseUrl): array
{
    $name = isset($film['phath']) ? basename((string) $film['phath']) : '';
    $sanitizedName = $name !== '' ? preg_replace('/[^a-zA-Z0-9.\-_]/', '_', $name) : '';
    if (!is_string($sanitizedName)) $sanitizedName = '';
    $hlsName = $name !== '' ? buildHlsFilename($name) : '';
    $hlsSanitizedName = $sanitizedName !== '' ? buildHlsFilename($sanitizedName) : '';
    $filmDirName = $name !== '' ? buildFilmDirName($name) : '';

    $sourceCandidateNames = array_values(array_unique(array_filter([$name, $sanitizedName])));
    $filmDirCandidates = $name !== '' ? buildFilmDirCandidates($name) : [];
    $sourcePath = null;
    foreach ($sourceCandidateNames as $candidateName) {
        foreach ($filmDirCandidates as $dirCandidate) {
            if (file_exists($uploadDir . $dirCandidate . '/' . $candidateName)) {
                $sourcePath = '/uploads/films/' . rawurlencode($dirCandidate) . '/' . rawurlencode($candidateName);
                break 2;
            }
        }
        if (file_exists($uploadDir . $candidateName)) {
            $sourcePath = '/uploads/films/' . rawurlencode($candidateName);
            break;
        }
    }
    $uploaded = $sourcePath !== null;

    $hlsCandidateNames = array_values(array_unique(array_filter([$hlsName, $hlsSanitizedName])));
    $hlsPath = null;
    foreach ($hlsCandidateNames as $candidateHlsName) {
        foreach ($filmDirCandidates as $dirCandidate) {
            if (file_exists($uploadDir . $dirCandidate . '/' . $candidateHlsName)) {
                $hlsPath = '/uploads/films/' . rawurlencode($dirCandidate) . '/' . rawurlencode($candidateHlsName);
                break 2;
            }
        }
        if (file_exists($uploadDir . $candidateHlsName)) {
            $hlsPath = '/uploads/films/' . rawurlencode($candidateHlsName);
            break;
        }
    }
    $hlsUploaded = $hlsPath !== null;
    if ($hlsPath === null && $hlsName !== '') {
        // Predict folder-based HLS path for newly uploaded films.
        $hlsPath = '/uploads/films/' . rawurlencode($filmDirName) . '/' . rawurlencode($hlsName);
    }

    $film['uploaded'] = $uploaded;
    $film['sourcePath'] = $sourcePath;
    $film['sourceUrl'] = $sourcePath !== null ? ($baseUrl . $sourcePath) : null;
    $film['filmDir'] = $filmDirName !== '' ? $filmDirName : null;
    $film['hlsFilename'] = $hlsName !== '' ? $hlsName : null;
    $film['hlsUploaded'] = $hlsUploaded;
    $film['hlsPath'] = $hlsPath;
    $film['hlsUrl'] = $hlsPath !== null ? ($baseUrl . $hlsPath) : null;
    $film['watchlist'] = ((int) ($film['watchlist'] ?? 0)) === 1;
    $film['durataVista'] = (float) ($film['durataVista'] ?? 0);
    $film['genere'] = isset($film['genere']) && trim((string)$film['genere']) !== '' ? (string)$film['genere'] : null;
    $film['generi'] = $film['genere'] !== null
        ? array_values(array_filter(array_map('trim', explode(',', (string)$film['genere'])), static fn($g) => $g !== ''))
        : [];

    return $film;
}

function deleteDirRecursive(string $dir): bool
{
    if (!is_dir($dir)) return true;
    $items = scandir($dir);
    if ($items === false) return false;

    foreach ($items as $item) {
        if ($item === '.' || $item === '..') continue;
        $path = $dir . DIRECTORY_SEPARATOR . $item;
        if (is_dir($path)) {
            if (!deleteDirRecursive($path)) return false;
        } else {
            if (!@unlink($path)) return false;
        }
    }
    return @rmdir($dir);
}

function normalizeGenresPayload(array $body): array
{
    if (array_key_exists('generi', $body) && is_array($body['generi'])) {
        return array_values(array_unique(array_filter(array_map(
            static fn($g) => trim((string)$g),
            $body['generi']
        ), static fn($g) => $g !== '')));
    }

    if (array_key_exists('genere', $body)) {
        $single = trim((string)$body['genere']);
        return $single !== '' ? [$single] : [];
    }

    return [];
}

function syncFilmGenres(PDO $pdo, int $filmId, array $genres): void
{
    $normalizedGenres = array_values(array_unique(array_filter(array_map(
        static fn($g) => trim((string)$g),
        $genres
    ), static fn($g) => $g !== '')));

    $pdo->prepare("DELETE FROM categorie WHERE filmId = :filmId")
        ->execute(['filmId' => $filmId]);

    if (empty($normalizedGenres)) return;

    $selectGenre = $pdo->prepare("SELECT genereId FROM genere WHERE LOWER(genere) = LOWER(:genere) LIMIT 1");
    $insertGenre = $pdo->prepare("INSERT INTO genere (genere) VALUES (:genere)");
    $insertCategory = $pdo->prepare("INSERT INTO categorie (filmId, genereId) VALUES (:filmId, :genereId)");

    foreach ($normalizedGenres as $genre) {
        $selectGenre->execute(['genere' => $genre]);
        $genreId = $selectGenre->fetchColumn();
        if (!$genreId) {
            $insertGenre->execute(['genere' => $genre]);
            $genreId = (int) $pdo->lastInsertId();
        } else {
            $genreId = (int) $genreId;
        }
        $insertCategory->execute([
            'filmId' => $filmId,
            'genereId' => $genreId,
        ]);
    }
}

// ── Router ────────────────────────────────────────────────────────────────────

$requestUri = $_SERVER['REQUEST_URI']  ?? '';
$scriptName = $_SERVER['SCRIPT_NAME'] ?? '';
$path       = strtok(substr($requestUri, strlen($scriptName)), '?') ?: '/';
$method     = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

// Extract optional /{id}  e.g. /film.php/5 -> filmId = 5
$filmId = null;
if (preg_match('#^/(\d+)$#', $path, $m)) {
    $filmId = (int)$m[1];
    $path   = '/id';
}

// ════════════════════════════════════════════════════════════════════════
// GET /  ->  list all films
// ════════════════════════════════════════════════════════════════════════
if ($path === '/' && $method === 'GET') {
    $authUser = requireAuth($pdo);

    $limit  = min((int)($_GET['limit']  ?? 20), 100);
    $offset = max((int)($_GET['offset'] ?? 0),  0);

    try {
        $countStmt = $pdo->query("SELECT COUNT(*) FROM film");
        $total     = (int)$countStmt->fetchColumn();

        $stmt = $pdo->prepare(
            "SELECT
                f.filmId,
                f.durataFilm,
                f.phath,
                IF(w.filmId IS NULL, 0, 1) AS watchlist,
                COALESCE(w.durataVista, 0) AS durataVista,
                GROUP_CONCAT(DISTINCT g.genere ORDER BY g.genere SEPARATOR ', ') AS genere
             FROM film f
             LEFT JOIN watchlist w
               ON w.filmId = f.filmId
              AND w.utenteId = :utenteId
             LEFT JOIN categorie c
               ON c.filmId = f.filmId
             LEFT JOIN genere g
               ON g.genereId = c.genereId
             GROUP BY f.filmId, f.durataFilm, f.phath, watchlist, durataVista
             ORDER BY f.filmId ASC
             LIMIT :limit OFFSET :offset"
        );
        $stmt->bindValue(':utenteId', $authUser['utenteId'], PDO::PARAM_INT);
        $stmt->bindValue(':limit',  $limit,  PDO::PARAM_INT);
        $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();
        $films = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $uploadDir = __DIR__ . '/uploads/films/';
        $baseUrl = buildPublicBaseUrl();
        foreach ($films as &$film) {
            $film = enrichFilmForStreaming($film, $uploadDir, $baseUrl);
        }
        unset($film);

        jsonResponse(200, [
            'success' => true,
            'total'   => $total,
            'limit'   => $limit,
            'offset'  => $offset,
            'count'   => count($films),
            'data'    => $films,
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ════════════════════════════════════════════════════════════════════════
// GET /{id}  ->  single film
// ════════════════════════════════════════════════════════════════════════
if ($path === '/id' && $method === 'GET') {
    $authUser = requireAuth($pdo);

    try {
        $stmt = $pdo->prepare(
            "SELECT
                f.filmId,
                f.durataFilm,
                f.phath,
                IF(w.filmId IS NULL, 0, 1) AS watchlist,
                COALESCE(w.durataVista, 0) AS durataVista,
                GROUP_CONCAT(DISTINCT g.genere ORDER BY g.genere SEPARATOR ', ') AS genere
             FROM film f
             LEFT JOIN watchlist w
               ON w.filmId = f.filmId
              AND w.utenteId = :utenteId
             LEFT JOIN categorie c
               ON c.filmId = f.filmId
             LEFT JOIN genere g
               ON g.genereId = c.genereId
             WHERE f.filmId = :id
             GROUP BY f.filmId, f.durataFilm, f.phath, watchlist, durataVista
             LIMIT 1"
        );
        $stmt->execute(['id' => $filmId, 'utenteId' => $authUser['utenteId']]);
        $film = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$film) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }
        $film = enrichFilmForStreaming($film, __DIR__ . '/uploads/films/', buildPublicBaseUrl());

        jsonResponse(200, ['success' => true, 'data' => $film]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ════════════════════════════════════════════════════════════════════════
// POST /  ->  create a new film
// ════════════════════════════════════════════════════════════════════════
if ($path === '/' && $method === 'POST') {
    $authUser = requireAuth($pdo);

    $body       = getJsonBody();
    $durataFilm = $body['durataFilm'] ?? null;
    $phath      = trim($body['phath'] ?? '');
    $watchlistRaw = $body['watchlist'] ?? false;
    $watchlist = filter_var($watchlistRaw, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
    $durataVista = $body['durataVista'] ?? 0;
    $generi = normalizeGenresPayload($body);

    $errors = [];
    if ($durataFilm === null)                                 $errors[] = 'durataFilm e obbligatorio.';
    elseif (!is_numeric($durataFilm) || $durataFilm <= 0)    $errors[] = 'durataFilm deve essere un numero positivo.';
    if ($phath === '')                                        $errors[] = 'phath e obbligatorio.';
    if ($watchlist === null)                                  $errors[] = 'watchlist deve essere true o false.';
    if (!is_numeric($durataVista) || $durataVista < 0)        $errors[] = 'durataVista deve essere un numero >= 0.';
    foreach ($generi as $g) {
        if (strlen($g) > 20) $errors[] = 'Ogni genere puo avere massimo 20 caratteri.';
    }

    if (!empty($errors)) {
        jsonResponse(422, ['success' => false, 'message' => 'Validazione fallita.', 'errors' => $errors]);
    }

    try {
        $stmt = $pdo->prepare(
            "INSERT INTO film (durataFilm, phath) VALUES (:durataFilm, :phath)"
        );
        $stmt->execute([
            'durataFilm' => (float)$durataFilm,
            'phath'      => $phath,
        ]);

        $newId = (int)$pdo->lastInsertId();
        syncFilmGenres($pdo, $newId, $generi);
        if ($watchlist) {
            $pdo->prepare(
                "INSERT INTO watchlist (utenteId, filmId, durataVista) VALUES (:utenteId, :filmId, :durataVista)"
            )->execute([
                'utenteId' => $authUser['utenteId'],
                'filmId' => $newId,
                'durataVista' => (float) $durataVista,
            ]);
        }

        jsonResponse(201, [
            'success' => true,
            'message' => 'Film aggiunto con successo.',
            'data'    => [
                'filmId'     => $newId,
                'durataFilm' => (float)$durataFilm,
                'phath'      => $phath,
                'uploaded'   => file_exists(__DIR__ . '/uploads/films/' . buildFilmDirName(basename($phath)) . '/' . basename($phath))
                                || file_exists(__DIR__ . '/uploads/films/' . basename($phath)),
                'sourcePath' => '/uploads/films/' . rawurlencode(buildFilmDirName(basename($phath))) . '/' . rawurlencode(basename($phath)),
                'sourceUrl'  => buildPublicBaseUrl() . '/uploads/films/' . rawurlencode(buildFilmDirName(basename($phath))) . '/' . rawurlencode(basename($phath)),
                'filmDir'    => buildFilmDirName(basename($phath)),
                'hlsFilename'=> buildHlsFilename(basename($phath)),
                'hlsUploaded'=> file_exists(__DIR__ . '/uploads/films/' . buildFilmDirName(basename($phath)) . '/' . buildHlsFilename(basename($phath)))
                                || file_exists(__DIR__ . '/uploads/films/' . buildHlsFilename(basename($phath))),
                'hlsPath'    => '/uploads/films/' . rawurlencode(buildFilmDirName(basename($phath))) . '/' . rawurlencode(buildHlsFilename(basename($phath))),
                'hlsUrl'     => buildPublicBaseUrl() . '/uploads/films/' . rawurlencode(buildFilmDirName(basename($phath))) . '/' . rawurlencode(buildHlsFilename(basename($phath))),
                'watchlist'  => (bool) $watchlist,
                'durataVista'=> (float) $durataVista,
                'genere'     => !empty($generi) ? implode(', ', $generi) : null,
                'generi'     => $generi,
            ],
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ════════════════════════════════════════════════════════════════════════
// PUT /{id}  ->  update a film
// ════════════════════════════════════════════════════════════════════════
if ($path === '/id' && $method === 'PUT') {
    $authUser = requireAuth($pdo);

    $body   = getJsonBody();
    $set    = [];
    $params = ['id' => $filmId];
    $watchlistProvided = array_key_exists('watchlist', $body);
    $watchlist = $watchlistProvided
        ? filter_var($body['watchlist'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE)
        : null;
    $durataVistaProvided = array_key_exists('durataVista', $body);
    $durataVista = $durataVistaProvided ? $body['durataVista'] : 0;
    $genreProvided = array_key_exists('genere', $body) || array_key_exists('generi', $body);
    $generi = $genreProvided ? normalizeGenresPayload($body) : [];

    if (array_key_exists('durataFilm', $body)) {
        if (!is_numeric($body['durataFilm']) || $body['durataFilm'] <= 0) {
            jsonResponse(422, ['success' => false, 'message' => 'durataFilm deve essere un numero positivo.']);
        }
        $set[]                = 'durataFilm = :durataFilm';
        $params['durataFilm'] = (float)$body['durataFilm'];
    }

    if (array_key_exists('phath', $body)) {
        if (trim($body['phath']) === '') {
            jsonResponse(422, ['success' => false, 'message' => 'phath non puo essere vuoto.']);
        }
        $set[]           = 'phath = :phath';
        $params['phath'] = trim($body['phath']);
    }

    if ($watchlistProvided && $watchlist === null) {
        jsonResponse(422, ['success' => false, 'message' => 'watchlist deve essere true o false.']);
    }
    if ($durataVistaProvided && (!is_numeric($durataVista) || $durataVista < 0)) {
        jsonResponse(422, ['success' => false, 'message' => 'durataVista deve essere un numero >= 0.']);
    }
    if ($genreProvided) {
        foreach ($generi as $g) {
            if (strlen($g) > 20) {
                jsonResponse(422, ['success' => false, 'message' => 'Ogni genere puo avere massimo 20 caratteri.']);
            }
        }
    }

    if (empty($set) && !$watchlistProvided && !$durataVistaProvided && !$genreProvided) {
        jsonResponse(400, ['success' => false, 'message' => 'Nessun campo da aggiornare. Campi validi: durataFilm, phath, watchlist, durataVista, genere']);
    }

    try {
        $check = $pdo->prepare("SELECT COUNT(*) FROM film WHERE filmId = :id");
        $check->execute(['id' => $filmId]);
        if ((int)$check->fetchColumn() === 0) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }

        if (!empty($set)) {
            $pdo->prepare("UPDATE film SET " . implode(', ', $set) . " WHERE filmId = :id")
                ->execute($params);
        }
        if ($genreProvided) {
            syncFilmGenres($pdo, $filmId, $generi);
        }

        if ($watchlistProvided || $durataVistaProvided) {
            $requestedWatchlist = $watchlistProvided ? (bool) $watchlist : true;
            if (!$requestedWatchlist) {
                $pdo->prepare("DELETE FROM watchlist WHERE utenteId = :utenteId AND filmId = :filmId")
                    ->execute(['utenteId' => $authUser['utenteId'], 'filmId' => $filmId]);
            } else {
                $vistaValue = (float) ($durataVistaProvided ? $durataVista : 0);
                $pdo->prepare(
                    "INSERT INTO watchlist (utenteId, filmId, durataVista)
                     VALUES (:utenteId, :filmId, :durataVista)
                     ON DUPLICATE KEY UPDATE durataVista = VALUES(durataVista)"
                )->execute([
                    'utenteId' => $authUser['utenteId'],
                    'filmId' => $filmId,
                    'durataVista' => $vistaValue,
                ]);
            }
        }

        jsonResponse(200, ['success' => true, 'message' => "Film $filmId aggiornato con successo."]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ════════════════════════════════════════════════════════════════════════
// DELETE /{id}  ->  delete a film
// ════════════════════════════════════════════════════════════════════════
if ($path === '/id' && $method === 'DELETE') {
    requireAuth($pdo);

    try {
        $stmt = $pdo->prepare("SELECT phath FROM film WHERE filmId = :id LIMIT 1");
        $stmt->execute(['id' => $filmId]);
        $film = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$film) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }

        $name = basename((string)($film['phath'] ?? ''));
        $filmDir = __DIR__ . '/uploads/films/' . buildFilmDirName($name);
        $legacyVideoPath = __DIR__ . '/uploads/films/' . $name;
        $legacyHlsPath = __DIR__ . '/uploads/films/' . buildHlsFilename($name);

        $pdo->beginTransaction();
        // Remove dependent rows first to satisfy FK constraints.
        $pdo->prepare("DELETE FROM watchlist WHERE filmId = :id")->execute(['id' => $filmId]);
        $pdo->prepare("DELETE FROM categorie WHERE filmId = :id")->execute(['id' => $filmId]);
        $pdo->prepare("DELETE FROM film WHERE filmId = :id")->execute(['id' => $filmId]);
        $pdo->commit();

        // Best-effort cleanup of files on disk (folder-based + legacy flat files).
        deleteDirRecursive($filmDir);
        @unlink($legacyVideoPath);
        @unlink($legacyHlsPath);

        $legacySegments = glob(__DIR__ . '/uploads/films/' . pathinfo(buildHlsFilename($name), PATHINFO_FILENAME) . '_*.ts') ?: [];
        foreach ($legacySegments as $seg) {
            @unlink($seg);
        }

        jsonResponse(200, ['success' => true, 'message' => "Film $filmId eliminato con successo."]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

if ($path === '/debug' && $method === 'GET') {
    jsonResponse(200, [
        'SERVER'       => $_SERVER,
        'HTTP_AUTH'    => $_SERVER['HTTP_AUTHORIZATION']        ?? 'NOT SET',
        'REDIRECT_AUTH'=> $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? 'NOT SET',
        'ALL_HEADERS'  => getallheaders(),
    ]);
}

// ── 404 ───────────────────────────────────────────────────────────────────────
jsonResponse(404, [
    'success' => false,
    'message' => 'Route non trovata.',
    'routes'  => [
        'GET    /film.php        -> lista film  (?limit=&offset=)',
        'GET    /film.php/{id}   -> singolo film',
        'POST   /film.php        -> aggiungi film',
        'PUT    /film.php/{id}   -> modifica film',
        'DELETE /film.php/{id}   -> elimina film',
    ],
    'note' => 'Tutte le route richiedono: Authorization: Bearer <token>',
]);