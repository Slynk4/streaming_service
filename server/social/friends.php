<?php

function displayName(array $u): string
{
    $n = trim((string)($u['userName'] ?? ''));
    return $n !== '' ? $n : explode('@', (string)$u['email'])[0];
}

function socialPath(string $script): array
{
    $uri  = strtok($_SERVER['REQUEST_URI'] ?? '', '?');
    $path = substr($uri, strlen($_SERVER['SCRIPT_NAME'] ?? $script));
    return array_values(array_filter(explode('/', $path), 'strlen'));
}

function ensureFriendCode(PDO $pdo, int $uid): string
{
    $s = $pdo->prepare("SELECT codice FROM invito_amico WHERE utenteId = :u");
    $s->execute(['u' => $uid]);
    $code = $s->fetchColumn();
    if ($code) return $code;
    $code = bin2hex(random_bytes(10));
    $pdo->prepare("INSERT INTO invito_amico (utenteId, codice) VALUES (:u, :c)")
        ->execute(['u' => $uid, 'c' => $code]);
    return $code;
}

function handleListFriends(PDO $pdo): void
{
    $me = requireAuth($pdo);
    $s = $pdo->prepare(
        "SELECT u.utenteId, u.userName, u.email,
                (SELECT st.codice FROM stanza st
                  WHERE st.hostId = u.utenteId AND st.attiva = 1
                  ORDER BY st.stanzaId DESC LIMIT 1) AS roomCode,
                (SELECT st.filmId FROM stanza st
                  WHERE st.hostId = u.utenteId AND st.attiva = 1
                  ORDER BY st.stanzaId DESC LIMIT 1) AS roomFilmId
           FROM amicizia a JOIN utente u ON u.utenteId = a.amicoId
          WHERE a.utenteId = :me ORDER BY u.userName, u.email"
    );
    $s->execute(['me' => $me['utenteId']]);
    $friends = array_map(fn($u) => [
        'utenteId'   => (int)$u['utenteId'],
        'name'       => displayName($u),
        'roomCode'   => $u['roomCode'],
        'roomFilmId' => $u['roomFilmId'] !== null ? (int)$u['roomFilmId'] : null,
    ], $s->fetchAll());
    jsonResponse(200, ['success' => true, 'data' => $friends]);
}

function handleFriendLink(PDO $pdo): void
{
    $me = requireAuth($pdo);
    jsonResponse(200, ['success' => true, 'data' => ['code' => ensureFriendCode($pdo, $me['utenteId'])]]);
}

// POST /friends.php/accept {code}
function handleAcceptFriend(PDO $pdo): void
{
    $me   = requireAuth($pdo);
    $code = trim((string)(getJsonBody()['code'] ?? ''));
    $s = $pdo->prepare(
        "SELECT u.utenteId, u.userName, u.email FROM invito_amico i
           JOIN utente u ON u.utenteId = i.utenteId WHERE i.codice = :c"
    );
    $s->execute(['c' => $code]);
    $friend = $s->fetch();
    if (!$friend) jsonResponse(404, ['success' => false, 'message' => 'Link amico non valido.']);
    $fid = (int)$friend['utenteId'];
    if ($fid === $me['utenteId']) {
        jsonResponse(422, ['success' => false, 'message' => 'Non puoi aggiungere te stesso.']);
    }
    $ins = $pdo->prepare("INSERT IGNORE INTO amicizia (utenteId, amicoId) VALUES (:a, :b)");
    $ins->execute(['a' => $me['utenteId'], 'b' => $fid]);
    $ins->execute(['a' => $fid, 'b' => $me['utenteId']]);
    jsonResponse(200, [
        'success' => true,
        'message' => 'Amico aggiunto.',
        'data'    => ['utenteId' => $fid, 'name' => displayName($friend)],
    ]);
}

function handleRemoveFriend(PDO $pdo, int $fid): void
{
    $me = requireAuth($pdo);
    $pdo->prepare("DELETE FROM amicizia WHERE (utenteId=:a AND amicoId=:b) OR (utenteId=:b2 AND amicoId=:a2)")
        ->execute(['a' => $me['utenteId'], 'b' => $fid, 'b2' => $fid, 'a2' => $me['utenteId']]);
    jsonResponse(200, ['success' => true, 'message' => 'Amico rimosso.']);
}
