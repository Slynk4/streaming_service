<?php

/**
 * rooms.php — watch-party rooms (all routes need Authorization: Bearer <token>)
 *   POST /rooms.php                  -> create {filmId, friendIds?}
 *   GET  /rooms.php                  -> rooms of mine / friends / where I'm invited
 *   GET  /rooms.php/{code}           -> room state + members (poll, heartbeat)
 *   POST /rooms.php/{code}/join      -> join via link
 *   POST /rooms.php/{code}/state     -> {playing, position, episode} shared by everyone
 *   POST /rooms.php/{code}/invite    -> {friendIds}
 *   POST /rooms.php/{code}/leave     -> leave (host closes the room)
 */

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/connect.php';
require_once __DIR__ . '/shared/response.php';
require_once __DIR__ . '/shared/auth.php';
require_once __DIR__ . '/social/friends.php';
require_once __DIR__ . '/social/rooms.php';

$seg    = socialPath('/rooms.php');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

try {
    if (!$seg && $method === 'POST') handleCreateRoom($pdo);
    if (!$seg && $method === 'GET')  handleListRooms($pdo);

    if ($seg && preg_match('/^[a-f0-9]{8,32}$/', $seg[0])) {
        $code = $seg[0];
        $act  = $seg[1] ?? '';
        if (count($seg) === 1 && $method === 'GET')       handleGetRoom($pdo, $code);
        if ($act === 'join'   && $method === 'POST')      handleJoinRoom($pdo, $code);
        if ($act === 'state'  && $method === 'POST')      handleRoomState($pdo, $code);
        if ($act === 'invite' && $method === 'POST')      handleInviteRoom($pdo, $code);
        if ($act === 'leave'  && $method === 'POST')      handleLeaveRoom($pdo, $code);
    }
} catch (PDOException $e) {
    jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
}

jsonResponse(404, ['success' => false, 'message' => 'Route non trovata.']);
