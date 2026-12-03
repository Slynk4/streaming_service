<?php

define('TOKEN_TTL_HOURS', 48);

function getBearerToken(): string
{
    $headers = function_exists('getallheaders') ? getallheaders() : [];
    foreach ($headers as $key => $value) {
        if (strtolower($key) === 'authorization') {
            if (preg_match('/Bearer\s+(.+)$/i', $value, $m)) {
                return trim($m[1]);
            }
        }
    }
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/Bearer\s+(.+)$/i', $header, $m)) {
        return trim($m[1]);
    }
    return '';
}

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
