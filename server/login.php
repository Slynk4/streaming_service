<?php

/**
 * login.php — Auth API front controller
 *
 * PUBLIC:
 *   GET    /login.php            -> list users (remove in prod)
 *   POST   /login.php/register   -> register
 *   POST   /login.php/login      -> login, receive token
 *   GET    /login.php/session    -> validate session cookie
 *
 * PROTECTED (Authorization: Bearer <token>):
 *   POST   /login.php/logout     -> invalidate token
 *   GET    /login.php/profile    -> get profile
 *   DELETE /login.php/account    -> delete account
 */

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/connect.php';
require_once __DIR__ . '/shared/response.php';
require_once __DIR__ . '/shared/auth.php';
require_once __DIR__ . '/login/handlers.php';

session_start();

$requestUri = $_SERVER['REQUEST_URI']  ?? '';
$scriptName = $_SERVER['SCRIPT_NAME'] ?? '';
$pathInfo   = strtok(substr($requestUri, strlen($scriptName)), '?') ?: '/';
$method     = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($pathInfo === '/'         && $method === 'GET')    handleListUsers($pdo);
if ($pathInfo === '/register' && $method === 'POST')   handleRegister($pdo);
if ($pathInfo === '/login'    && $method === 'POST')   handleLogin($pdo);
if ($pathInfo === '/session'  && $method === 'GET')    handleSession($pdo);
if ($pathInfo === '/logout'   && $method === 'POST')   handleLogout($pdo);
if ($pathInfo === '/profile'  && $method === 'GET')    handleGetProfile($pdo);
if ($pathInfo === '/account'  && $method === 'DELETE') handleDeleteAccount($pdo);

jsonResponse(404, [
    'success'          => false,
    'message'          => 'Route non trovata.',
    'public_routes'    => ['POST /login.php/register', 'POST /login.php/login', 'POST /login.php/logout'],
    'protected_routes' => [
        'GET    /login.php/profile  (Authorization: Bearer <token>)',
        'DELETE /login.php/account  (Authorization: Bearer <token>)',
    ],
]);
