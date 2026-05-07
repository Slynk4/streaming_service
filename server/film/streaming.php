<?php

function buildPublicBaseUrl(): string
{
    // Detect HTTPS even when behind a reverse proxy / CDN that terminates TLS
    // and forwards plain HTTP to PHP (Cloudflare, Apache mod_proxy, etc.).
    $fwdProto = $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '';
    $cfVisitor = $_SERVER['HTTP_CF_VISITOR'] ?? '';
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strcasecmp($fwdProto, 'https') === 0
        || stripos($cfVisitor, '"scheme":"https"') !== false
        || ((int) ($_SERVER['SERVER_PORT'] ?? 0) === 443);
    $scheme = $isHttps ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    return $scheme . '://' . $host . '/';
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

/**
 * Returns true when the path looks like a series identifier (no video extension).
 */
function isSeriePhath(string $phath): bool
{
    $videoExts = ['mp4', 'mkv', 'avi', 'mov', 'webm'];
    $ext = strtolower(pathinfo($phath, PATHINFO_EXTENSION));
    return $ext === '' || !in_array($ext, $videoExts, true);
}

/**
 * Extracts an integer episode number from a filename for sorting purposes.
 * Recognises patterns like: ep01, ep1, e01, episode_1, s01e01, 1_pilota, just "1".
 * Returns PHP_INT_MAX when no number is found (sorts to end).
 */
function extractEpisodeNumber(string $filename): int
{
    // s01e02 → use episode number (02)
    if (preg_match('/s\d+e(\d+)/i', $filename, $m)) {
        return (int) $m[1];
    }
    // ep01 / ep1 / e01 / episode_01
    if (preg_match('/(?:ep?isode?[_\-\s]?)(\d+)/i', $filename, $m)) {
        return (int) $m[1];
    }
    // Leading number: "01_title" or "1 - title"
    if (preg_match('/^(\d+)[^0-9]/', $filename, $m)) {
        return (int) $m[1];
    }
    // Any standalone number
    if (preg_match('/(\d+)/', $filename, $m)) {
        return (int) $m[1];
    }
    return PHP_INT_MAX;
}

/**
 * Scans the series directory and returns a sorted array of episode descriptors.
 */
function buildEpisodesArray(string $serieDir, string $serieDirName, string $baseUrl): array
{
    $videoExts = ['mp4', 'mkv', 'avi', 'mov', 'webm'];
    if (!is_dir($serieDir)) {
        return [];
    }

    $files = scandir($serieDir);
    if ($files === false) {
        return [];
    }

    $episodes = [];

    // New layout: each episode lives in its own sub-folder
    //   {serieDir}/{episodeDir}/{episode.mp4}
    //   {serieDir}/{episodeDir}/{episode.m3u8}
    // Legacy layout: flat files directly under {serieDir}/{episode.mp4}.
    // Both are supported for backward compatibility.
    foreach ($files as $entry) {
        if ($entry === '.' || $entry === '..') continue;

        $entryFullPath = $serieDir . $entry;

        if (is_dir($entryFullPath)) {
            // ── New layout: scan the episode sub-folder for the video file ──
            $epDirPath = $entryFullPath . '/';
            $epFiles   = scandir($epDirPath);
            if ($epFiles === false) continue;

            $videoFile = null;
            foreach ($epFiles as $f) {
                if ($f === '.' || $f === '..') continue;
                $ext = strtolower(pathinfo($f, PATHINFO_EXTENSION));
                if (in_array($ext, $videoExts, true)) {
                    $videoFile = $f;
                    break;
                }
            }
            if ($videoFile === null) continue;

            $hlsName     = buildHlsFilename($videoFile);
            $hlsUploaded = file_exists($epDirPath . $hlsName);

            $hlsRelPath  = 'uploads/films/' . rawurlencode($serieDirName) . '/' . rawurlencode($entry) . '/' . rawurlencode($hlsName);
            $srcRelPath  = 'uploads/films/' . rawurlencode($serieDirName) . '/' . rawurlencode($entry) . '/' . rawurlencode($videoFile);

            $episodes[] = [
                'filename'    => $videoFile,
                'episodeNum'  => extractEpisodeNumber($videoFile),
                'sourcePath'  => $srcRelPath,
                'sourceUrl'   => $baseUrl . $srcRelPath,
                'hlsFilename' => $hlsName,
                'hlsPath'     => $hlsRelPath,
                'hlsUrl'      => $baseUrl . $hlsRelPath,
                'hlsUploaded' => $hlsUploaded,
            ];
            continue;
        }

        // ── Legacy flat layout ──
        $ext = strtolower(pathinfo($entry, PATHINFO_EXTENSION));
        if (!in_array($ext, $videoExts, true)) continue;

        $hlsName     = buildHlsFilename($entry);
        $hlsUploaded = file_exists($serieDir . $hlsName);

        $hlsRelPath  = 'uploads/films/' . rawurlencode($serieDirName) . '/' . rawurlencode($hlsName);
        $srcRelPath  = 'uploads/films/' . rawurlencode($serieDirName) . '/' . rawurlencode($entry);

        $episodes[] = [
            'filename'    => $entry,
            'episodeNum'  => extractEpisodeNumber($entry),
            'sourcePath'  => $srcRelPath,
            'sourceUrl'   => $baseUrl . $srcRelPath,
            'hlsFilename' => $hlsName,
            'hlsPath'     => $hlsRelPath,
            'hlsUrl'      => $baseUrl . $hlsRelPath,
            'hlsUploaded' => $hlsUploaded,
        ];
    }

    // Sort by episode number, then alphabetically
    usort($episodes, static function (array $a, array $b) {
        if ($a['episodeNum'] !== $b['episodeNum']) {
            return $a['episodeNum'] <=> $b['episodeNum'];
        }
        return strcmp($a['filename'], $b['filename']);
    });

    // Re-index and remove internal sort key
    $indexed = [];
    foreach (array_values($episodes) as $i => $ep) {
        $ep['index'] = $i;
        unset($ep['episodeNum']);
        $indexed[] = $ep;
    }
    return $indexed;
}

function enrichFilmForStreaming(array $film, string $uploadDir, string $baseUrl): array
{
    $phath = isset($film['phath']) ? trim((string) $film['phath']) : '';

    // Sanitise the phath the same way the upload modal does when constructing
    // the series folder name. For "toradora.mp4" this yields "toradora_mp4",
    // matching what's on disk under uploads/films/.
    $saniName = $phath !== '' ? preg_replace('/[^a-zA-Z0-9\-_]/', '_', $phath) : '';
    $saniName = is_string($saniName) ? trim($saniName, '_') : '';
    $serieDir = $saniName !== '' ? $uploadDir . $saniName . '/' : '';

    // Detect a series in two ways:
    //   1. Legacy: phath has no video extension (e.g. "toradora").
    //   2. Disk-driven: a folder uploads/films/{saniName}/ exists and contains
    //      at least one episode-style sub-directory. This rescues entries
    //      whose phath still ends in .mp4/.mkv/etc but were uploaded as a
    //      series via the upload modal.
    $isSerieByPhath = $phath !== '' && isSeriePhath($phath);
    $isSerieByDisk = false;
    if (!$isSerieByPhath && $serieDir !== '' && is_dir($serieDir)) {
        $entries = scandir($serieDir);
        if ($entries !== false) {
            foreach ($entries as $entry) {
                if ($entry === '.' || $entry === '..') continue;
                if (is_dir($serieDir . $entry)) { $isSerieByDisk = true; break; }
            }
        }
    }

    // ── Series ───────────────────────────────────────────────────────────────
    if ($isSerieByPhath || $isSerieByDisk) {
        if ($saniName === '') $saniName = 'serie';
        if ($serieDir === '') $serieDir = $uploadDir . $saniName . '/';
        $episodes   = buildEpisodesArray($serieDir, $saniName, $baseUrl);
        $hasUploads = count($episodes) > 0;

        // Expose first episode's HLS URL as the default hlsUrl for compatibility.
        $firstEp    = $hasUploads ? $episodes[0] : null;

        $film['isSerie']      = true;
        $film['episodes']     = $episodes;
        $film['filmDir']      = $saniName;
        $film['uploaded']     = $hasUploads;
        $film['hlsUploaded']  = $hasUploads && ($firstEp['hlsUploaded'] ?? false);
        $film['hlsUrl']       = $firstEp ? $firstEp['hlsUrl']    : null;
        $film['hlsPath']      = $firstEp ? $firstEp['hlsPath']   : null;
        $film['hlsFilename']  = $firstEp ? $firstEp['hlsFilename'] : null;
        $film['sourcePath']   = $firstEp ? $firstEp['sourcePath'] : null;
        $film['sourceUrl']    = $firstEp ? $firstEp['sourceUrl']  : null;
        $film['watchlist']    = ((int) ($film['watchlist']   ?? 0)) === 1;
        $film['durataVista']  = (float) ($film['durataVista'] ?? 0);
        $film['genere']       = isset($film['genere']) && trim((string) $film['genere']) !== '' ? (string) $film['genere'] : null;
        $film['generi']       = $film['genere'] !== null
            ? array_values(array_filter(array_map('trim', explode(',', (string) $film['genere'])), static fn($g) => $g !== ''))
            : [];
        return $film;
    }

    // ── Film (original logic) ─────────────────────────────────────────────────
    $name = $phath !== '' ? basename($phath) : '';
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
                $sourcePath = 'uploads/films/' . rawurlencode($dirCandidate) . '/' . rawurlencode($candidateName);
                break 2;
            }
        }
        if (file_exists($uploadDir . $candidateName)) {
            $sourcePath = ' uploads/films/' . rawurlencode($candidateName);
            break;
        }
    }
    $uploaded = $sourcePath !== null;

    $hlsCandidateNames = array_values(array_unique(array_filter([$hlsName, $hlsSanitizedName])));
    $hlsPath = null;
    foreach ($hlsCandidateNames as $candidateHlsName) {
        foreach ($filmDirCandidates as $dirCandidate) {
            if (file_exists($uploadDir . $dirCandidate . '/' . $candidateHlsName)) {
                $hlsPath = 'uploads/films/' . rawurlencode($dirCandidate) . '/' . rawurlencode($candidateHlsName);
                break 2;
            }
        }
        if (file_exists($uploadDir . $candidateHlsName)) {
            $hlsPath = 'uploads/films/' . rawurlencode($candidateHlsName);
            break;
        }
    }
    $hlsUploaded = $hlsPath !== null;
    if ($hlsPath === null && $hlsName !== '') {
        $hlsPath = 'uploads/films/' . rawurlencode($filmDirName) . '/' . rawurlencode($hlsName);
    }

    $film['isSerie']     = false;
    $film['episodes']    = [];
    $film['uploaded']    = $uploaded;
    $film['sourcePath']  = $sourcePath;
    $film['sourceUrl']   = $sourcePath !== null ? ($baseUrl . $sourcePath) : null;
    $film['filmDir']     = $filmDirName !== '' ? $filmDirName : null;
    $film['hlsFilename'] = $hlsName !== '' ? $hlsName : null;
    $film['hlsUploaded'] = $hlsUploaded;
    $film['hlsPath']     = $hlsPath;
    $film['hlsUrl']      = $hlsPath !== null ? ($baseUrl . $hlsPath) : null;
    $film['watchlist']   = ((int) ($film['watchlist']  ?? 0)) === 1;
    $film['durataVista'] = (float) ($film['durataVista'] ?? 0);
    $film['genere']      = isset($film['genere']) && trim((string) $film['genere']) !== '' ? (string) $film['genere'] : null;
    $film['generi']      = $film['genere'] !== null
        ? array_values(array_filter(array_map('trim', explode(',', (string) $film['genere'])), static fn($g) => $g !== ''))
        : [];

    return $film;
}

function computePreferenceScore(string $genereStr, array $prefs): int
{
    if ($genereStr === '' || empty($prefs)) return 0;
    $score = 0;
    foreach (array_map('trim', explode(',', $genereStr)) as $g) {
        if ($g !== '') $score += $prefs[$g] ?? 0;
    }
    return $score;
}

function updateUserPreferences(PDO $pdo, int $utenteId, int $filmId): void
{
    $stmt = $pdo->prepare(
        "SELECT GROUP_CONCAT(g.genere SEPARATOR ',') AS generi
         FROM categorie c
         JOIN genere g ON g.genereId = c.genereId
         WHERE c.filmId = :filmId"
    );
    $stmt->execute(['filmId' => $filmId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row || !$row['generi']) return;

    $generi = array_values(array_filter(array_map('trim', explode(',', (string) $row['generi']))));
    if (empty($generi)) return;

    $prefStmt = $pdo->prepare("SELECT preferenze FROM utente WHERE utenteId = :id");
    $prefStmt->execute(['id' => $utenteId]);
    $prefRaw = $prefStmt->fetchColumn();

    $prefs = [];
    if ($prefRaw) {
        $decoded = json_decode((string) $prefRaw, true);
        if (is_array($decoded)) $prefs = $decoded;
    }

    foreach ($generi as $genere) {
        $prefs[$genere] = ($prefs[$genere] ?? 0) + 1;
    }

    $pdo->prepare("UPDATE utente SET preferenze = :prefs WHERE utenteId = :id")
        ->execute(['prefs' => json_encode($prefs), 'id' => $utenteId]);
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
