<<<<<<< HEAD
<?php

/**
 * login.php — REST API with full token authentication
 *
 * PUBLIC ROUTES:
 *   GET    /login.php           -> List all users (remove in prod)
 *   POST   /login.php/register  -> Register a new user
 *   POST   /login.php/login     -> Login and receive a token
 *   POST   /login.php/logout    -> Invalidate the current token
 *
 * PROTECTED ROUTES (require: Authorization: Bearer <token>):
 *   GET    /login.php/profile   -> Get authenticated user profile
 *   DELETE /login.php/account   -> Delete authenticated user account
 *
 * SQL MIGRATION (run once before using):
 *   ALTER TABLE utente
 *     ADD COLUMN token         VARCHAR(100) NULL,
 *     ADD COLUMN token_expires DATETIME     NULL;
 *
 * Token expires after TOKEN_TTL_HOURS hours (rolling expiry on each request).
 */

// ── Headers ───────────────────────────────────────────────────────────────────

require_once __DIR__ . '/cors.php';
setCorsHeaders();

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/connect.php';

// ── Config ────────────────────────────────────────────────────────────────────
define('TOKEN_TTL_HOURS', 24);

// ── Helpers ───────────────────────────────────────────────────────────────────

function jsonResponse(int $statusCode, array $body): void
{
    http_response_code($statusCode);
    echo json_encode($body, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}

function getJsonBody(): array
{
    $raw  = file_get_contents('php://input');
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function generateToken(): string
{
    return bin2hex(random_bytes(32));
}

function getBearerToken(): string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/Bearer\s+(.+)$/i', $header, $matches)) {
        return trim($matches[1]);
    }
    return '';
}

/**
 * Validates the Bearer token from the request.
 * Exits with 401 if missing, invalid, or expired.
 * Slides the expiry window on every valid call (rolling expiry).
 *
 * @return array{utenteId: int, email: string}
 */
function requireAuth(PDO $pdo): array
{
    $token = getBearerToken();

    if ($token === '') {
        jsonResponse(401, [
            'success' => false,
            'message' => 'Token mancante. Header richiesto: Authorization: Bearer <token>',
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

    if ($user['token_expires'] !== null && strtotime($user['token_expires']) < time()) {
        // Clean up expired token
        $pdo->prepare("UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = :id")
            ->execute(['id' => $user['utenteId']]);
        jsonResponse(401, [
            'success' => false,
            'message' => 'Token scaduto. Effettua nuovamente il login.',
        ]);
    }

    // Rolling expiry: reset timer on every valid request
    $newExpiry = date('Y-m-d H:i:s', strtotime('+' . TOKEN_TTL_HOURS . ' hours'));
    $pdo->prepare("UPDATE utente SET token_expires = :exp WHERE utenteId = :id")
        ->execute(['exp' => $newExpiry, 'id' => $user['utenteId']]);

    return ['utenteId' => (int) $user['utenteId'], 'email' => $user['email']];
}

// ── Router ────────────────────────────────────────────────────────────────────
$requestUri = $_SERVER['REQUEST_URI']  ?? '';
$scriptName = $_SERVER['SCRIPT_NAME'] ?? '';
$pathInfo   = strtok(substr($requestUri, strlen($scriptName)), '?') ?: '/';
$method     = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

// ════════════════════════════════════════════════════════════════════════
// PUBLIC ROUTES
// ════════════════════════════════════════════════════════════════════════

// GET / — list users (REMOVE IN PRODUCTION)
if ($pathInfo === '/' && $method === 'GET') {
    try {
        $stmt  = $pdo->query("SELECT utenteId, email FROM utente ORDER BY utenteId ASC");
        $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
        jsonResponse(200, ['success' => true, 'count' => count($users), 'data' => $users]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// POST /register
if ($pathInfo === '/register' && $method === 'POST') {
    $body     = getJsonBody();
    $email    = trim($body['email'] ?? '');
    $password = $body['pass']       ?? '';

    $errors = [];
    if ($email === '')                                  $errors[] = 'email e obbligatoria.';
    elseif (!filter_var($email, FILTER_VALIDATE_EMAIL)) $errors[] = 'email non valida.';
    if ($password === '')                               $errors[] = 'pass e obbligatoria.';
    elseif (strlen($password) < 6)                      $errors[] = 'pass deve avere almeno 6 caratteri.';

    if (!empty($errors)) {
        jsonResponse(422, ['success' => false, 'message' => 'Validazione fallita.', 'errors' => $errors]);
    }

    try {
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM utente WHERE email = :email");
        $stmt->execute(['email' => $email]);
        if ($stmt->fetchColumn() > 0) {
            jsonResponse(409, ['success' => false, 'message' => 'Email gia registrata.']);
        }

        $hash = password_hash($password, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare("INSERT INTO utente (email, passwoard) VALUES (:email, :passwoard)");
        $stmt->execute(['email' => $email, 'passwoard' => $hash]);

        jsonResponse(201, [
            'success' => true,
            'message' => 'Utente registrato con successo.',
            'data'    => ['utenteId' => (int) $pdo->lastInsertId(), 'email' => $email],
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// POST /login
if ($pathInfo === '/login' && $method === 'POST') {
    $body     = getJsonBody();
    $email    = trim($body['email'] ?? '');
    $password = $body['pass']       ?? '';

    if ($email === '' || $password === '') {
        jsonResponse(400, ['success' => false, 'message' => 'email e pass sono obbligatorie.']);
    }

    try {
        $stmt = $pdo->prepare(
            "SELECT utenteId, email, passwoard FROM utente WHERE email = :email LIMIT 1"
        );
        $stmt->execute(['email' => $email]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$user || !password_verify($password, $user['passwoard'])) {
            jsonResponse(401, ['success' => false, 'message' => 'Credenziali non valide.']);
        }

        // Generate token and persist it with expiry
        $token     = generateToken();
        $expiresAt = date('Y-m-d H:i:s', strtotime('+' . TOKEN_TTL_HOURS . ' hours'));

        $pdo->prepare(
            "UPDATE utente SET token = :token, token_expires = :expires WHERE utenteId = :id"
        )->execute(['token' => $token, 'expires' => $expiresAt, 'id' => $user['utenteId']]);

        jsonResponse(200, [
            'success' => true,
            'message' => 'Login effettuato.',
            'data'    => [
                'token'         => $token,
                'token_expires' => $expiresAt,
                'utenteId'      => (int) $user['utenteId'],
                'email'         => $user['email'],
            ],
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// POST /logout
if ($pathInfo === '/logout' && $method === 'POST') {
    $authUser = requireAuth($pdo);

    try {
        $pdo->prepare(
            "UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = :id"
        )->execute(['id' => $authUser['utenteId']]);

        jsonResponse(200, ['success' => true, 'message' => 'Logout effettuato.']);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ════════════════════════════════════════════════════════════════════════
// PROTECTED ROUTES — requireAuth() blocks the request if token is invalid
// ════════════════════════════════════════════════════════════════════════

// GET /profile
if ($pathInfo === '/profile' && $method === 'GET') {
    $authUser = requireAuth($pdo);

    jsonResponse(200, [
        'success' => true,
        'data'    => [
            'utenteId' => $authUser['utenteId'],
            'email'    => $authUser['email'],
        ],
    ]);
}

// DELETE /account
if ($pathInfo === '/account' && $method === 'DELETE') {
    $authUser = requireAuth($pdo);

    try {
        $pdo->prepare("DELETE FROM utente WHERE utenteId = :id")
            ->execute(['id' => $authUser['utenteId']]);

        jsonResponse(200, ['success' => true, 'message' => 'Account eliminato.']);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ── 404 ───────────────────────────────────────────────────────────────────────
jsonResponse(404, [
    'success'          => false,
    'message'          => 'Route non trovata.',
    'public_routes'    => [
        'POST /login.php/register',
        'POST /login.php/login',
        'POST /login.php/logout',
    ],
    'protected_routes' => [
        'GET    /login.php/profile  (Authorization: Bearer <token>)',
        'DELETE /login.php/account  (Authorization: Bearer <token>)',
    ],
=======
<?php

/**
 * login.php — REST API with full token authentication
 *
 * PUBLIC ROUTES:
 *   GET    /login.php           -> List all users (remove in prod)
 *   POST   /login.php/register  -> Register a new user
 *   POST   /login.php/login     -> Login and receive a token
 *   POST   /login.php/logout    -> Invalidate the current token
 *
 * PROTECTED ROUTES (require: Authorization: Bearer <token>):
 *   GET    /login.php/profile   -> Get authenticated user profile
 *   DELETE /login.php/account   -> Delete authenticated user account
 *
 * SQL MIGRATION (run once before using):
 *   ALTER TABLE utente
 *     ADD COLUMN token         VARCHAR(100) NULL,
 *     ADD COLUMN token_expires DATETIME     NULL;
 *
 * Token expires after TOKEN_TTL_HOURS hours (rolling expiry on each request).
 */

// ── Headers ───────────────────────────────────────────────────────────────────
/*
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, GET, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
*/
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}


require_once __DIR__ . '/connect.php';

// ── Config ────────────────────────────────────────────────────────────────────
define('TOKEN_TTL_HOURS', 24);

// ── Helpers ───────────────────────────────────────────────────────────────────

function jsonResponse(int $statusCode, array $body): void
{
    http_response_code($statusCode);
    echo json_encode($body, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}

function getJsonBody(): array
{
    $raw  = file_get_contents('php://input');
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function generateToken(): string
{
    return bin2hex(random_bytes(32));
}

function getBearerToken(): string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/Bearer\s+(.+)$/i', $header, $matches)) {
        return trim($matches[1]);
    }
    return '';
}

/**
 * Validates the Bearer token from the request.
 * Exits with 401 if missing, invalid, or expired.
 * Slides the expiry window on every valid call (rolling expiry).
 *
 * @return array{utenteId: int, email: string}
 */
function requireAuth(PDO $pdo): array
{
    $token = getBearerToken();

    if ($token === '') {
        jsonResponse(401, [
            'success' => false,
            'message' => 'Token mancante. Header richiesto: Authorization: Bearer <token>',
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

    if ($user['token_expires'] !== null && strtotime($user['token_expires']) < time()) {
        // Clean up expired token
        $pdo->prepare("UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = :id")
            ->execute(['id' => $user['utenteId']]);
        jsonResponse(401, [
            'success' => false,
            'message' => 'Token scaduto. Effettua nuovamente il login.',
        ]);
    }

    // Rolling expiry: reset timer on every valid request
    $newExpiry = date('Y-m-d H:i:s', strtotime('+' . TOKEN_TTL_HOURS . ' hours'));
    $pdo->prepare("UPDATE utente SET token_expires = :exp WHERE utenteId = :id")
        ->execute(['exp' => $newExpiry, 'id' => $user['utenteId']]);

    return ['utenteId' => (int) $user['utenteId'], 'email' => $user['email']];
}

// ── Router ────────────────────────────────────────────────────────────────────
$requestUri = $_SERVER['REQUEST_URI']  ?? '';
$scriptName = $_SERVER['SCRIPT_NAME'] ?? '';
$pathInfo   = strtok(substr($requestUri, strlen($scriptName)), '?') ?: '/';
$method     = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

// ════════════════════════════════════════════════════════════════════════
// PUBLIC ROUTES
// ════════════════════════════════════════════════════════════════════════

// GET / — list users (REMOVE IN PRODUCTION)
if ($pathInfo === '/' && $method === 'GET') {
    try {
        $stmt  = $pdo->query("SELECT utenteId, email FROM utente ORDER BY utenteId ASC");
        $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
        jsonResponse(200, ['success' => true, 'count' => count($users), 'data' => $users]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// POST /register
if ($pathInfo === '/register' && $method === 'POST') {
    $body     = getJsonBody();
    $email    = trim($body['email'] ?? '');
    $password = $body['pass']       ?? '';

    $errors = [];
    if ($email === '')                                  $errors[] = 'email e obbligatoria.';
    elseif (!filter_var($email, FILTER_VALIDATE_EMAIL)) $errors[] = 'email non valida.';
    if ($password === '')                               $errors[] = 'pass e obbligatoria.';
    elseif (strlen($password) < 6)                      $errors[] = 'pass deve avere almeno 6 caratteri.';

    if (!empty($errors)) {
        jsonResponse(422, ['success' => false, 'message' => 'Validazione fallita.', 'errors' => $errors]);
    }

    try {
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM utente WHERE email = :email");
        $stmt->execute(['email' => $email]);
        if ($stmt->fetchColumn() > 0) {
            jsonResponse(409, ['success' => false, 'message' => 'Email gia registrata.']);
        }

        $hash = password_hash($password, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare("INSERT INTO utente (email, passwoard) VALUES (:email, :passwoard)");
        $stmt->execute(['email' => $email, 'passwoard' => $hash]);

        jsonResponse(201, [
            'success' => true,
            'message' => 'Utente registrato con successo.',
            'data'    => ['utenteId' => (int) $pdo->lastInsertId(), 'email' => $email],
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// POST /login
if ($pathInfo === '/login' && $method === 'POST') {
    $body     = getJsonBody();
    $email    = trim($body['email'] ?? '');
    $password = $body['pass']       ?? '';

    if ($email === '' || $password === '') {
        jsonResponse(400, ['success' => false, 'message' => 'email e pass sono obbligatorie.']);
    }

    try {
        $stmt = $pdo->prepare(
            "SELECT utenteId, email, passwoard FROM utente WHERE email = :email LIMIT 1"
        );
        $stmt->execute(['email' => $email]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$user || !password_verify($password, $user['passwoard'])) {
            jsonResponse(401, ['success' => false, 'message' => 'Credenziali non valide.']);
        }

        // Generate token and persist it with expiry
        $token     = generateToken();
        $expiresAt = date('Y-m-d H:i:s', strtotime('+' . TOKEN_TTL_HOURS . ' hours'));

        $pdo->prepare(
            "UPDATE utente SET token = :token, token_expires = :expires WHERE utenteId = :id"
        )->execute(['token' => $token, 'expires' => $expiresAt, 'id' => $user['utenteId']]);

        jsonResponse(200, [
            'success' => true,
            'message' => 'Login effettuato.',
            'data'    => [
                'token'         => $token,
                'token_expires' => $expiresAt,
                'utenteId'      => (int) $user['utenteId'],
                'email'         => $user['email'],
            ],
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// POST /logout
if ($pathInfo === '/logout' && $method === 'POST') {
    $authUser = requireAuth($pdo);

    try {
        $pdo->prepare(
            "UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = :id"
        )->execute(['id' => $authUser['utenteId']]);

        jsonResponse(200, ['success' => true, 'message' => 'Logout effettuato.']);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ════════════════════════════════════════════════════════════════════════
// PROTECTED ROUTES — requireAuth() blocks the request if token is invalid
// ════════════════════════════════════════════════════════════════════════

// GET /profile
if ($pathInfo === '/profile' && $method === 'GET') {
    $authUser = requireAuth($pdo);

    jsonResponse(200, [
        'success' => true,
        'data'    => [
            'utenteId' => $authUser['utenteId'],
            'email'    => $authUser['email'],
        ],
    ]);
}

// DELETE /account
if ($pathInfo === '/account' && $method === 'DELETE') {
    $authUser = requireAuth($pdo);

    try {
        $pdo->prepare("DELETE FROM utente WHERE utenteId = :id")
            ->execute(['id' => $authUser['utenteId']]);

        jsonResponse(200, ['success' => true, 'message' => 'Account eliminato.']);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

// ── 404 ───────────────────────────────────────────────────────────────────────
jsonResponse(404, [
    'success'          => false,
    'message'          => 'Route non trovata.',
    'public_routes'    => [
        'POST /login.php/register',
        'POST /login.php/login',
        'POST /login.php/logout',
    ],
    'protected_routes' => [
        'GET    /login.php/profile  (Authorization: Bearer <token>)',
        'DELETE /login.php/account  (Authorization: Bearer <token>)',
    ],
>>>>>>> 64398cae4e60eb62d55d073668ad290eaf5dcc76
]);