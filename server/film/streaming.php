<?php

function buildPublicBaseUrl(): string
{
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    return $scheme . '://' . $host;
}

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
    $base = pathinfo($fileName, PATHINFO_FILENAME);
    $sanitized = preg_replace('/[^a-zA-Z0-9\-_]/', '_', (string) $base);
    return $sanitized !== '' ? $sanitized : 'film';
}

function buildFilmDirCandidates(string $fileName): array
{
    $base = pathinfo($fileName, PATHINFO_FILENAME);
    $safeBase = is_string($base) ? trim($base) : '';
    $underscore = preg_replace('/[^a-zA-Z0-9\-_]/', '_', $safeBase);
    $dash = preg_replace('/[^a-zA-Z0-9\-]/', '-', str_replace('_', '-', $safeBase));
    $compact = preg_replace('/[^a-zA-Z0-9]/', '', $safeBase);

    $candidates = array_values(array_filter(array_unique([
        $safeBase,
        is_string($underscore) ? $underscore : '',
        is_string($dash) ? $dash : '',
        is_string($compact) ? $compact : '',
    ]), static fn($v) => is_string($v) && $v !== ''));

    return !empty($candidates) ? $candidates : ['film'];
}

function enrichFilmForStreaming(array $film, string $uploadDir, string $baseUrl): array
{
    $name = isset($film['phath']) ? basename((string) $film['phath']) : '';
    $sanitizedName = $name !== '' ? preg_replace('/[^a-zA-Z0-9.\-_]/', '_', $name) : '';
    if (!is_string($sanitizedName)) {
        $sanitizedName = '';
    }

    $hlsName = $name !== '' ? buildHlsFilename($name) : '';
    $hlsSanitizedName = $sanitizedName !== '' ? buildHlsFilename($sanitizedName) : '';
    $filmDirName = $name !== '' ? buildFilmDirName($name) : '';

    $sourceCandidateNames = array_values(array_unique(array_filter([$name, $sanitizedName])));
    $filmDirCandidates = $name !== '' ? buildFilmDirCandidates($name) : [];
    $sourcePath = null;
    foreach ($sourceCandidateNames as $candidateName) {
        foreach ($filmDirCandidates as $dirCandidate) {
            if (file_exists($uploadDir . $dirCandidate . '/' . $candidateName)) {
                $sourcePath = '/mnt/smb_share/uploads/films/' . rawurlencode($dirCandidate) . '/' . rawurlencode($candidateName);
                break 2;
            }
        }
        if (file_exists($uploadDir . $candidateName)) {
            $sourcePath = '/mnt/smb_share/uploads/films/' . rawurlencode($candidateName);
            break;
        }
    }
    $uploaded = $sourcePath !== null;

    $hlsCandidateNames = array_values(array_unique(array_filter([$hlsName, $hlsSanitizedName])));
    $hlsPath = null;
    foreach ($hlsCandidateNames as $candidateHlsName) {
        foreach ($filmDirCandidates as $dirCandidate) {
            if (file_exists($uploadDir . $dirCandidate . '/' . $candidateHlsName)) {
                $hlsPath = '/mnt/smb_share/uploads/films/' . rawurlencode($dirCandidate) . '/' . rawurlencode($candidateHlsName);
                break 2;
            }
        }
        if (file_exists($uploadDir . $candidateHlsName)) {
            $hlsPath = '/mnt/smb_share/uploads/films/' . rawurlencode($candidateHlsName);
            break;
        }
    }
    $hlsUploaded = $hlsPath !== null;
    if ($hlsPath === null && $hlsName !== '') {
        $hlsPath = '/mnt/smb_share/uploads/films/' . rawurlencode($filmDirName) . '/' . rawurlencode($hlsName);
    }

    $film['uploaded'] = $uploaded;
    $film['sourcePath'] = $sourcePath;
    $film['sourceUrl'] = $sourcePath !== null ? ($baseUrl . $sourcePath) : null;
    $film['filmDir'] = $filmDirName !== '' ? $filmDirName : null;
    $film['hlsFilename'] = $hlsName !== '' ? $hlsName : null;
    $film['hlsUploaded'] = $hlsUploaded;
    $film['hlsPath'] = $hlsPath;
    $film['hlsUrl'] = $hlsPath !== null ? ($baseUrl . $hlsPath) : null;
    $film['watchlist'] = ((int) ($film['watchlist'] ?? 0)) === 1;
    $film['durataVista'] = (float) ($film['durataVista'] ?? 0);
    $film['genere'] = isset($film['genere']) && trim((string) $film['genere']) !== '' ? (string) $film['genere'] : null;
    $film['generi'] = $film['genere'] !== null
        ? array_values(array_filter(array_map('trim', explode(',', (string) $film['genere'])), static fn($g) => $g !== ''))
        : [];

    return $film;
}

function deleteDirRecursive(string $dir): bool
{
    if (!is_dir($dir)) {
        return true;
    }
    $items = scandir($dir);
    if ($items === false) {
        return false;
    }

    foreach ($items as $item) {
        if ($item === '.' || $item === '..') {
            continue;
        }
        $path = $dir . DIRECTORY_SEPARATOR . $item;
        if (is_dir($path)) {
            if (!deleteDirRecursive($path)) {
                return false;
            }
        } else {
            if (!@unlink($path)) {
                return false;
            }
        }
    }
    return @rmdir($dir);
}
