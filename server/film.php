<?php

/**
 * film.php — Film/Series CRUD API front controller
 * All routes protected (Authorization: Bearer <token>)
 *
 * GET    /film.php          -> list films   (?limit=&offset=)
 * GET    /film.php/{id}     -> get film
 * POST   /film.php          -> create film
 * POST   /film.php/sync     -> sync films from uploads/
 * GET    /film.php/genre    -> list genres
 * PUT    /film.php/{id}     -> update film
 * DELETE /film.php/{id}     -> delete film
 */

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/connect.php';
require_once __DIR__ . '/shared/response.php';
require_once __DIR__ . '/shared/auth.php';
require_once __DIR__ . '/shared/video_utils.php';
require_once __DIR__ . '/film/streaming.php';
require_once __DIR__ . '/film/genres.php';
require_once __DIR__ . '/film/routes.php';
require_once __DIR__ . '/film/handlers.php';

[$path, $method, $filmId] = parseFilmRoute();

if ($path === '/'      && $method === 'GET')                       handleListFilms($pdo);
if ($path === '/sync'  && $method === 'POST')                      handleSyncFilms($pdo);
if ($path === '/genre' && $method === 'GET')                       handleGetGenres($pdo);
if ($path === '/id'    && $method === 'GET'    && $filmId !== null) handleGetFilm($pdo, $filmId);
if ($path === '/'      && $method === 'POST')                      handleCreateFilm($pdo);
if ($path === '/id'    && $method === 'PUT'    && $filmId !== null) handleUpdateFilm($pdo, $filmId);
if ($path === '/id'    && $method === 'DELETE' && $filmId !== null) handleDeleteFilm($pdo, $filmId);
if ($path === '/debug' && $method === 'GET')                       handleDebugRoute();

handleFilmRouteNotFound();
