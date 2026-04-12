<?php

function getBearerToken(): string
{
    $headers = getallheaders();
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

    return ['utenteId' => (int) $user['utenteId'], 'email' => $user['email']];
}
