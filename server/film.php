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
    http_response_code($code);
    echo json_encode($body, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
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
    requireAuth($pdo);

    $limit  = min((int)($_GET['limit']  ?? 20), 100);
    $offset = max((int)($_GET['offset'] ?? 0),  0);

    try {
        $countStmt = $pdo->query("SELECT COUNT(*) FROM film");
        $total     = (int)$countStmt->fetchColumn();

        $stmt = $pdo->prepare(
            "SELECT filmId, durataFilm, phath
             FROM film
             ORDER BY filmId ASC
             LIMIT :limit OFFSET :offset"
        );
        $stmt->bindValue(':limit',  $limit,  PDO::PARAM_INT);
        $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();
        $films = $stmt->fetchAll(PDO::FETCH_ASSOC);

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
    requireAuth($pdo);

    try {
        $stmt = $pdo->prepare(
            "SELECT filmId, durataFilm, phath FROM film WHERE filmId = :id LIMIT 1"
        );
        $stmt->execute(['id' => $filmId]);
        $film = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$film) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }

        jsonResponse(200, ['success' => true, 'data' => $film]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ════════════════════════════════════════════════════════════════════════
// POST /  ->  create a new film
// ════════════════════════════════════════════════════════════════════════
if ($path === '/' && $method === 'POST') {
    requireAuth($pdo);

    $body       = getJsonBody();
    $durataFilm = $body['durataFilm'] ?? null;
    $phath      = trim($body['phath'] ?? '');

    $errors = [];
    if ($durataFilm === null)                                 $errors[] = 'durataFilm e obbligatorio.';
    elseif (!is_numeric($durataFilm) || $durataFilm <= 0)    $errors[] = 'durataFilm deve essere un numero positivo.';
    if ($phath === '')                                        $errors[] = 'phath e obbligatorio.';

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

        jsonResponse(201, [
            'success' => true,
            'message' => 'Film aggiunto con successo.',
            'data'    => [
                'filmId'     => $newId,
                'durataFilm' => (float)$durataFilm,
                'phath'      => $phath,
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
    requireAuth($pdo);

    $body   = getJsonBody();
    $set    = [];
    $params = ['id' => $filmId];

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

    if (empty($set)) {
        jsonResponse(400, ['success' => false, 'message' => 'Nessun campo da aggiornare. Campi validi: durataFilm, phath']);
    }

    try {
        $check = $pdo->prepare("SELECT COUNT(*) FROM film WHERE filmId = :id");
        $check->execute(['id' => $filmId]);
        if ((int)$check->fetchColumn() === 0) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }

        $pdo->prepare("UPDATE film SET " . implode(', ', $set) . " WHERE filmId = :id")
            ->execute($params);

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
        $check = $pdo->prepare("SELECT COUNT(*) FROM film WHERE filmId = :id");
        $check->execute(['id' => $filmId]);
        if ((int)$check->fetchColumn() === 0) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }

        $pdo->prepare("DELETE FROM film WHERE filmId = :id")->execute(['id' => $filmId]);

        jsonResponse(200, ['success' => true, 'message' => "Film $filmId eliminato con successo."]);
    } catch (PDOException $e) {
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