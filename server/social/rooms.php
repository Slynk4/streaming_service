<?php

const ROOM_ONLINE_MS = 12000;

function nowMs(): int { return (int) round(microtime(true) * 1000); }

function loadRoom(PDO $pdo, string $code): array
{
    $s = $pdo->prepare("SELECT * FROM stanza WHERE codice = :c AND attiva = 1");
    $s->execute(['c' => $code]);
    $room = $s->fetch();
    if (!$room) jsonResponse(404, ['success' => false, 'message' => 'Stanza non trovata o chiusa.']);
    return $room;
}

function requireMember(PDO $pdo, array $room, int $uid): void
{
    $s = $pdo->prepare("SELECT 1 FROM stanza_membro WHERE stanzaId = :s AND utenteId = :u");
    $s->execute(['s' => $room['stanzaId'], 'u' => $uid]);
    if (!$s->fetchColumn()) jsonResponse(403, ['success' => false, 'message' => 'Non sei in questa stanza.']);
}

function roomPayload(PDO $pdo, array $room): array
{
    $m = $pdo->prepare(
        "SELECT u.utenteId, u.userName, u.email, sm.last_seen
           FROM stanza_membro sm JOIN utente u ON u.utenteId = sm.utenteId
          WHERE sm.stanzaId = :s ORDER BY sm.last_seen DESC"
    );
    $m->execute(['s' => $room['stanzaId']]);
    $now = nowMs();
    $members = array_map(fn($u) => [
        'utenteId' => (int)$u['utenteId'],
        'name'     => displayName($u),
        'online'   => ($now - (int)$u['last_seen']) < ROOM_ONLINE_MS,
    ], $m->fetchAll());

    return [
        'code'      => $room['codice'],
        'hostId'    => (int)$room['hostId'],
        'filmId'    => (int)$room['filmId'],
        'members'   => $members,
        'serverNow' => $now,
        'state'     => [
            'playing'   => (bool)$room['playing'],
            'position'  => (float)$room['posizione'],
            'episode'   => (int)$room['episodio'],
            'seq'       => (int)$room['seq'],
            'updatedAt' => (int)$room['aggiornato'],
            'updatedBy' => $room['aggiornatoDa'] !== null ? (int)$room['aggiornatoDa'] : null,
        ],
    ];
}

// POST /rooms.php {filmId, friendIds?: []}
function handleCreateRoom(PDO $pdo): void
{
    $me   = requireAuth($pdo);
    $body = getJsonBody();
    $filmId = (int)($body['filmId'] ?? 0);
    $f = $pdo->prepare("SELECT 1 FROM film WHERE filmId = :f AND eliminato_il IS NULL");
    $f->execute(['f' => $filmId]);
    if (!$f->fetchColumn()) jsonResponse(404, ['success' => false, 'message' => 'Film non trovato.']);

    // One active room per host: close the previous ones
    $pdo->prepare("UPDATE stanza SET attiva = 0 WHERE hostId = :u")->execute(['u' => $me['utenteId']]);

    $code = bin2hex(random_bytes(8));
    $pdo->prepare(
        "INSERT INTO stanza (codice, hostId, filmId, playing, posizione, episodio, aggiornato, aggiornatoDa)
         VALUES (:c, :h, :f, :p, :pos, :ep, :t, :h2)"
    )->execute([
        'c' => $code, 'h' => $me['utenteId'], 'h2' => $me['utenteId'], 'f' => $filmId,
        'p' => !empty($body['playing']) ? 1 : 0,
        'pos' => max(0, (float)($body['position'] ?? 0)),
        'ep' => max(0, (int)($body['episode'] ?? 0)),
        't' => nowMs(),
    ]);
    $room = loadRoom($pdo, $code);

    $pdo->prepare("INSERT INTO stanza_membro (stanzaId, utenteId, last_seen) VALUES (:s, :u, :t)")
        ->execute(['s' => $room['stanzaId'], 'u' => $me['utenteId'], 't' => nowMs()]);

    // Invite chosen friends (only real friends)
    $ids = array_filter(array_map('intval', (array)($body['friendIds'] ?? [])));
    if ($ids) {
        $chk = $pdo->prepare("SELECT 1 FROM amicizia WHERE utenteId = :a AND amicoId = :b");
        $ins = $pdo->prepare("INSERT IGNORE INTO stanza_invito (stanzaId, utenteId) VALUES (:s, :u)");
        foreach ($ids as $fid) {
            $chk->execute(['a' => $me['utenteId'], 'b' => $fid]);
            if ($chk->fetchColumn()) $ins->execute(['s' => $room['stanzaId'], 'u' => $fid]);
        }
    }
    jsonResponse(201, ['success' => true, 'data' => roomPayload($pdo, $room)]);
}

// GET /rooms.php -> rooms I was invited to / hosted by friends
function handleListRooms(PDO $pdo): void
{
    $me = requireAuth($pdo);
    $s = $pdo->prepare(
        "SELECT st.codice, st.filmId, st.hostId, u.userName, u.email,
                (st.hostId = :me1) AS mine,
                EXISTS(SELECT 1 FROM stanza_invito si WHERE si.stanzaId = st.stanzaId AND si.utenteId = :me2) AS invited
           FROM stanza st JOIN utente u ON u.utenteId = st.hostId
          WHERE st.attiva = 1 AND (
                st.hostId = :me3
             OR EXISTS(SELECT 1 FROM stanza_invito si WHERE si.stanzaId = st.stanzaId AND si.utenteId = :me4)
             OR st.hostId IN (SELECT amicoId FROM amicizia WHERE utenteId = :me5))
          ORDER BY st.stanzaId DESC"
    );
    $s->execute(array_fill_keys(['me1','me2','me3','me4','me5'], $me['utenteId']));
    $rows = array_map(fn($r) => [
        'code'     => $r['codice'],
        'filmId'   => (int)$r['filmId'],
        'hostId'   => (int)$r['hostId'],
        'hostName' => displayName($r),
        'mine'     => (bool)$r['mine'],
        'invited'  => (bool)$r['invited'],
    ], $s->fetchAll());
    jsonResponse(200, ['success' => true, 'data' => $rows]);
}

// POST /rooms.php/{code}/join  (the code is the secret: whoever has the link may join)
function handleJoinRoom(PDO $pdo, string $code): void
{
    $me   = requireAuth($pdo);
    $room = loadRoom($pdo, $code);
    $pdo->prepare(
        "INSERT INTO stanza_membro (stanzaId, utenteId, last_seen) VALUES (:s, :u, :t)
         ON DUPLICATE KEY UPDATE last_seen = VALUES(last_seen)"
    )->execute(['s' => $room['stanzaId'], 'u' => $me['utenteId'], 't' => nowMs()]);
    jsonResponse(200, ['success' => true, 'data' => roomPayload($pdo, $room)]);
}

// GET /rooms.php/{code}  (poll; doubles as heartbeat)
function handleGetRoom(PDO $pdo, string $code): void
{
    $me   = requireAuth($pdo);
    $room = loadRoom($pdo, $code);
    requireMember($pdo, $room, $me['utenteId']);
    $pdo->prepare("UPDATE stanza_membro SET last_seen = :t WHERE stanzaId = :s AND utenteId = :u")
        ->execute(['t' => nowMs(), 's' => $room['stanzaId'], 'u' => $me['utenteId']]);
    jsonResponse(200, ['success' => true, 'data' => roomPayload($pdo, $room)]);
}

// POST /rooms.php/{code}/state {playing, position, episode}
// Every member can drive the player: all inputs (play/pause/seek/episode) are shared.
function handleRoomState(PDO $pdo, string $code): void
{
    $me   = requireAuth($pdo);
    $room = loadRoom($pdo, $code);
    requireMember($pdo, $room, $me['utenteId']);
    $b = getJsonBody();
    $pdo->prepare(
        "UPDATE stanza SET playing = :p, posizione = :pos, episodio = :ep,
                seq = seq + 1, aggiornato = :t, aggiornatoDa = :u
          WHERE stanzaId = :s"
    )->execute([
        'p'   => !empty($b['playing']) ? 1 : 0,
        'pos' => max(0, (float)($b['position'] ?? 0)),
        'ep'  => max(0, (int)($b['episode'] ?? 0)),
        't'   => nowMs(),
        'u'   => $me['utenteId'],
        's'   => $room['stanzaId'],
    ]);
    jsonResponse(200, ['success' => true, 'data' => roomPayload($pdo, loadRoom($pdo, $code))]);
}

// POST /rooms.php/{code}/invite {friendIds: []}
function handleInviteRoom(PDO $pdo, string $code): void
{
    $me   = requireAuth($pdo);
    $room = loadRoom($pdo, $code);
    requireMember($pdo, $room, $me['utenteId']);
    $chk = $pdo->prepare("SELECT 1 FROM amicizia WHERE utenteId = :a AND amicoId = :b");
    $ins = $pdo->prepare("INSERT IGNORE INTO stanza_invito (stanzaId, utenteId) VALUES (:s, :u)");
    foreach (array_filter(array_map('intval', (array)(getJsonBody()['friendIds'] ?? []))) as $fid) {
        $chk->execute(['a' => $me['utenteId'], 'b' => $fid]);
        if ($chk->fetchColumn()) $ins->execute(['s' => $room['stanzaId'], 'u' => $fid]);
    }
    jsonResponse(200, ['success' => true, 'message' => 'Inviti inviati.']);
}

// POST /rooms.php/{code}/leave — host leaving closes the room
function handleLeaveRoom(PDO $pdo, string $code): void
{
    $me   = requireAuth($pdo);
    $room = loadRoom($pdo, $code);
    if ((int)$room['hostId'] === $me['utenteId']) {
        $pdo->prepare("UPDATE stanza SET attiva = 0 WHERE stanzaId = :s")->execute(['s' => $room['stanzaId']]);
    } else {
        $pdo->prepare("DELETE FROM stanza_membro WHERE stanzaId = :s AND utenteId = :u")
            ->execute(['s' => $room['stanzaId'], 'u' => $me['utenteId']]);
    }
    jsonResponse(200, ['success' => true, 'message' => 'Hai lasciato la stanza.']);
}
