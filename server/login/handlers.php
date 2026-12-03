<?php

function handleListUsers(PDO $pdo): void
{
    try {
        $stmt  = $pdo->query("SELECT utenteId, email FROM utente ORDER BY utenteId ASC");
        $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
        jsonResponse(200, ['success' => true, 'count' => count($users), 'data' => $users]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleRegister(PDO $pdo): void
{
    $body     = getJsonBody();
    $email    = trim($body['email'] ?? '');
    $password = $body['pass']       ?? '';

    $errors = [];
    if ($email === '')                                   $errors[] = 'email e obbligatoria.';
    elseif (!filter_var($email, FILTER_VALIDATE_EMAIL))  $errors[] = 'email non valida.';
    if ($password === '')                                $errors[] = 'pass e obbligatoria.';
    elseif (strlen($password) < 6)                       $errors[] = 'pass deve avere almeno 6 caratteri.';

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
        $pdo->prepare("INSERT INTO utente (email, passwoard) VALUES (:email, :passwoard)")
            ->execute(['email' => $email, 'passwoard' => $hash]);

        jsonResponse(201, [
            'success' => true,
            'message' => 'Utente registrato con successo.',
            'data'    => ['utenteId' => (int) $pdo->lastInsertId(), 'email' => $email],
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleLogin(PDO $pdo): void
{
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

        $token     = bin2hex(random_bytes(32));
        $expiresAt = date('Y-m-d H:i:s', strtotime('+' . TOKEN_TTL_HOURS . ' hours'));

        $pdo->prepare(
            "UPDATE utente SET token = :token, token_expires = :expires WHERE utenteId = :id"
        )->execute(['token' => $token, 'expires' => $expiresAt, 'id' => $user['utenteId']]);

        $_SESSION['auth'] = [
            'utenteId'      => (int) $user['utenteId'],
            'email'         => $user['email'],
            'token'         => $token,
            'token_expires' => $expiresAt,
        ];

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

function handleSession(PDO $pdo): void
{
    $sessionAuth = $_SESSION['auth'] ?? null;
    if (!is_array($sessionAuth) || empty($sessionAuth['token'])) {
        jsonResponse(401, ['success' => false, 'message' => 'Sessione non valida o scaduta.']);
    }

    try {
        $stmt = $pdo->prepare(
            "SELECT utenteId, email, token, token_expires FROM utente WHERE utenteId = :id LIMIT 1"
        );
        $stmt->execute(['id' => (int) $sessionAuth['utenteId']]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);

        $token = (string) $sessionAuth['token'];
        if (
            !$user ||
            empty($user['token']) ||
            $user['token'] !== $token ||
            ($user['token_expires'] !== null && strtotime((string) $user['token_expires']) < time())
        ) {
            unset($_SESSION['auth']);
            jsonResponse(401, ['success' => false, 'message' => 'Sessione non valida o scaduta.']);
        }

        $_SESSION['auth'] = [
            'utenteId'      => (int) $user['utenteId'],
            'email'         => $user['email'],
            'token'         => $user['token'],
            'token_expires' => $user['token_expires'],
        ];

        jsonResponse(200, ['success' => true, 'message' => 'Sessione attiva.', 'data' => $_SESSION['auth']]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleLogout(PDO $pdo): void
{
    $authUser = requireAuth($pdo);

    try {
        $pdo->prepare(
            "UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = :id"
        )->execute(['id' => $authUser['utenteId']]);
        unset($_SESSION['auth']);

        jsonResponse(200, ['success' => true, 'message' => 'Logout effettuato.']);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleGetProfile(PDO $pdo): void
{
    $authUser = requireAuth($pdo);

    jsonResponse(200, [
        'success' => true,
        'data'    => ['utenteId' => $authUser['utenteId'], 'email' => $authUser['email']],
    ]);
}

function handleDeleteAccount(PDO $pdo): void
{
    $authUser = requireAuth($pdo);

    try {
        $pdo->prepare("DELETE FROM utente WHERE utenteId = :id")
            ->execute(['id' => $authUser['utenteId']]);

        jsonResponse(200, ['success' => true, 'message' => 'Account eliminato.']);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}
