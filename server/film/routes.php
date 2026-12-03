<?php

function parseFilmRoute(): array
{
    $requestUri = $_SERVER['REQUEST_URI']  ?? '';
    $scriptName = $_SERVER['SCRIPT_NAME'] ?? '';
    $path       = strtok(substr($requestUri, strlen($scriptName)), '?') ?: '/';
    $method     = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

    $filmId = null;
    if (preg_match('#^/(\d+)$#', $path, $m)) {
        $filmId = (int) $m[1];
        $path   = '/id';
    }

    return [$path, $method, $filmId];
}
