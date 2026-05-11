<?php

function buildHlsFilename(string $fileName): string
{
    $replaced = preg_replace('/\.[^\.\/\\\\]+$/', '.m3u8', $fileName);
    if (!is_string($replaced) || $replaced === $fileName) {
        return $fileName . '.m3u8';
    }
    return $replaced;
}

function buildFilmDirName(string $fileName): string
{
    $base      = pathinfo($fileName, PATHINFO_FILENAME);
    $sanitized = preg_replace('/[^a-zA-Z0-9\-_]/', '_', (string) $base);
    return $sanitized !== '' ? $sanitized : 'film';
}

function buildFilmDirCandidates(string $fileName): array
{
    $base     = pathinfo($fileName, PATHINFO_FILENAME);
    $safeBase = is_string($base) ? trim($base) : '';

    $underscore = preg_replace('/[^a-zA-Z0-9\-_]/', '_', $safeBase);
    $dash       = preg_replace('/[^a-zA-Z0-9\-]/', '-', str_replace('_', '-', $safeBase));
    $compact    = preg_replace('/[^a-zA-Z0-9]/', '', $safeBase);

    $candidates = array_values(array_filter(array_unique([
        $safeBase,
        is_string($underscore) ? $underscore : '',
        is_string($dash)       ? $dash       : '',
        is_string($compact)    ? $compact    : '',
    ]), static fn($v) => is_string($v) && $v !== ''));

    return !empty($candidates) ? $candidates : ['film'];
}
