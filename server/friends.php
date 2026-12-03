<?php

/**
 * friends.php — friends API (all routes need Authorization: Bearer <token>)
 *   GET    /friends.php         -> friend list (+ their active room)
 *   GET    /friends.php/link    -> my personal add-friend code
 *   POST   /friends.php/accept  -> {code} add the owner of that link as friend
 *   DELETE /friends.php/{id}    -> remove friend
 */

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/connect.php';
require_once __DIR__ . '/shared/response.php';
require_once __DIR__ . '/shared/auth.php';
require_once __DIR__ . '/social/friends.php';

$seg    = socialPath('/friends.php');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

try {
    if (!$seg && $method === 'GET')                              handleListFriends($pdo);
    if ($seg === ['link'] && $method === 'GET')                  handleFriendLink($pdo);
    if ($seg === ['accept'] && $method === 'POST')               handleAcceptFriend($pdo);
    if (count($seg) === 1 && ctype_digit($seg[0]) && $method === 'DELETE') {
        handleRemoveFriend($pdo, (int)$seg[0]);
    }
} catch (PDOException $e) {
    jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
}

jsonResponse(404, ['success' => false, 'message' => 'Route non trovata.']);
