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
require_once __DIR__ . '/social/bootstrap.php';   // jsonResponse / requireAuth (shared/ or legacy film/ layout)
require_once __DIR__ . '/film/streaming.php';
require_once __DIR__ . '/film/handlers.php';
require_once __DIR__ . '/film/genres.php';
require_once __DIR__ . '/film/routes.php';

[$path, $method, $filmId] = parseFilmRoute();

if ($path === '/' && $method === 'GET') {
    handleListFilms($pdo);
}

if ($path === '/sync' && $method === 'POST') {
    handleSyncFilms($pdo);
}

if ($path === '/genre' && $method === 'GET') {
    handleGetGenres($pdo);
}

if ($path === '/id' && $method === 'GET' && $filmId !== null) {
    handleGetFilm($pdo, $filmId);
}

if ($path === '/' && $method === 'POST') {
    handleCreateFilm($pdo);
}

if ($path === '/id' && $method === 'PUT' && $filmId !== null) {
    handleUpdateFilm($pdo, $filmId);
}

if ($path === '/id' && $method === 'DELETE' && $filmId !== null) {
    handleDeleteFilm($pdo, $filmId);
}

if ($path === '/debug' && $method === 'GET') {
    handleDebugRoute();
}

handleFilmRouteNotFound();