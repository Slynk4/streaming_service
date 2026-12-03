<?php

require_once __DIR__ . '/../shared/video_utils.php';

function buildPublicBaseUrl(): string
{
    $fwdProto  = $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '';
    $cfVisitor = $_SERVER['HTTP_CF_VISITOR']        ?? '';
    $isHttps   = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strcasecmp($fwdProto, 'https') === 0
        || stripos($cfVisitor, '"scheme":"https"') !== false
        || ((int) ($_SERVER['SERVER_PORT'] ?? 0) === 443);
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    return ($isHttps ? 'https' : 'http') . '://' . $host . '/';
}

function isSeriePhath(string $phath): bool
{
    $videoExts = ['mp4', 'mkv', 'avi', 'mov', 'webm'];
    $ext       = strtolower(pathinfo($phath, PATHINFO_EXTENSION));
    return $ext === '' || !in_array($ext, $videoExts, true);
}

function extractEpisodeNumber(string $filename): int
{
    if (preg_match('/s\d+e(\d+)/i', $filename, $m))               return (int) $m[1];
    if (preg_match('/(?:ep?isode?[_\-\s]?)(\d+)/i', $filename, $m)) return (int) $m[1];
    if (preg_match('/^(\d+)[^0-9]/', $filename, $m))              return (int) $m[1];
    if (preg_match('/(\d+)/', $filename, $m))                      return (int) $m[1];
    return PHP_INT_MAX;
}

function buildEpisodesArray(string $serieDir, string $serieDirName, string $baseUrl): array
{
    $videoExts = ['mp4', 'mkv', 'avi', 'mov', 'webm'];
    if (!is_dir($serieDir)) return [];

    $files = scandir($serieDir);
    if ($files === false) return [];

    $episodes = [];

    foreach ($files as $entry) {
        if ($entry === '.' || $entry === '..') continue;

        $entryFullPath = $serieDir . $entry;

        if (is_dir($entryFullPath)) {
            $epDirPath = $entryFullPath . '/';
            $epFiles   = scandir($epDirPath);
            if ($epFiles === false) continue;

            $videoFile = null;
            foreach ($epFiles as $f) {
                if ($f === '.' || $f === '..') continue;
                if (in_array(strtolower(pathinfo($f, PATHINFO_EXTENSION)), $videoExts, true)) {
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

        // Legacy flat layout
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

    usort($episodes, static function (array $a, array $b) {
        if ($a['episodeNum'] !== $b['episodeNum']) return $a['episodeNum'] <=> $b['episodeNum'];
        return strcmp($a['filename'], $b['filename']);
    });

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
    $phath    = isset($film['phath']) ? trim((string) $film['phath']) : '';
    $saniName = $phath !== '' ? preg_replace('/[^a-zA-Z0-9\-_]/', '_', $phath) : '';
    $saniName = is_string($saniName) ? trim($saniName, '_') : '';
    $serieDir = $saniName !== '' ? $uploadDir . $saniName . '/' : '';

    $isSerieByPhath = $phath !== '' && isSeriePhath($phath);
    $isSerieByDisk  = false;
    if (!$isSerieByPhath && $serieDir !== '' && is_dir($serieDir)) {
        $entries = scandir($serieDir);
        if ($entries !== false) {
            foreach ($entries as $entry) {
                if ($entry !== '.' && $entry !== '..' && is_dir($serieDir . $entry)) {
                    $isSerieByDisk = true;
                    break;
                }
            }
        }
    }

    if ($isSerieByPhath || $isSerieByDisk) {
        if ($saniName === '') $saniName = 'serie';
        if ($serieDir === '') $serieDir = $uploadDir . $saniName . '/';
        $episodes   = buildEpisodesArray($serieDir, $saniName, $baseUrl);
        $hasUploads = count($episodes) > 0;
        $firstEp    = $hasUploads ? $episodes[0] : null;

        $film['isSerie']     = true;
        $film['episodes']    = $episodes;
        $film['filmDir']     = $saniName;
        $film['uploaded']    = $hasUploads;
        $film['hlsUploaded'] = $hasUploads && ($firstEp['hlsUploaded'] ?? false);
        $film['hlsUrl']      = $firstEp ? $firstEp['hlsUrl']      : null;
        $film['hlsPath']     = $firstEp ? $firstEp['hlsPath']     : null;
        $film['hlsFilename'] = $firstEp ? $firstEp['hlsFilename'] : null;
        $film['sourcePath']  = $firstEp ? $firstEp['sourcePath']  : null;
        $film['sourceUrl']   = $firstEp ? $firstEp['sourceUrl']   : null;
        $film['watchlist']   = ((int) ($film['watchlist']  ?? 0)) === 1;
        $film['durataVista'] = (float) ($film['durataVista'] ?? 0);
        $film['genere']      = isset($film['genere']) && trim((string) $film['genere']) !== '' ? (string) $film['genere'] : null;
        $film['generi']      = $film['genere'] !== null
            ? array_values(array_filter(array_map('trim', explode(',', (string) $film['genere'])), static fn($g) => $g !== ''))
            : [];
        return $film;
    }

    // Single film
    $name           = $phath !== '' ? basename($phath) : '';
    $sanitizedName  = $name !== '' ? (string) preg_replace('/[^a-zA-Z0-9.\-_]/', '_', $name) : '';
    $hlsName        = $name !== '' ? buildHlsFilename($name) : '';
    $hlsSanitized   = $sanitizedName !== '' ? buildHlsFilename($sanitizedName) : '';
    $filmDirName    = $name !== '' ? buildFilmDirName($name) : '';
    $filmDirCands   = $name !== '' ? buildFilmDirCandidates($name) : [];
    $sourceCands    = array_values(array_unique(array_filter([$name, $sanitizedName])));

    $sourcePath = null;
    foreach ($sourceCands as $cName) {
        foreach ($filmDirCands as $dir) {
            if (file_exists($uploadDir . $dir . '/' . $cName)) {
                $sourcePath = 'uploads/films/' . rawurlencode($dir) . '/' . rawurlencode($cName);
                break 2;
            }
        }
        if (file_exists($uploadDir . $cName)) {
            $sourcePath = ' uploads/films/' . rawurlencode($cName);
            break;
        }
    }

    $hlsCands = array_values(array_unique(array_filter([$hlsName, $hlsSanitized])));
    $hlsPath  = null;
    foreach ($hlsCands as $cHls) {
        foreach ($filmDirCands as $dir) {
            if (file_exists($uploadDir . $dir . '/' . $cHls)) {
                $hlsPath = 'uploads/films/' . rawurlencode($dir) . '/' . rawurlencode($cHls);
                break 2;
            }
        }
        if (file_exists($uploadDir . $cHls)) {
            $hlsPath = 'uploads/films/' . rawurlencode($cHls);
            break;
        }
    }
    if ($hlsPath === null && $hlsName !== '') {
        $hlsPath = 'uploads/films/' . rawurlencode($filmDirName) . '/' . rawurlencode($hlsName);
    }

    $film['isSerie']     = false;
    $film['episodes']    = [];
    $film['uploaded']    = $sourcePath !== null;
    $film['sourcePath']  = $sourcePath;
    $film['sourceUrl']   = $sourcePath !== null ? ($baseUrl . $sourcePath) : null;
    $film['filmDir']     = $filmDirName !== '' ? $filmDirName : null;
    $film['hlsFilename'] = $hlsName !== '' ? $hlsName : null;
    $film['hlsUploaded'] = $hlsPath !== null;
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
    $raw   = $prefStmt->fetchColumn();
    $prefs = [];
    if ($raw) {
        $decoded = json_decode((string) $raw, true);
        if (is_array($decoded)) $prefs = $decoded;
    }

    foreach ($generi as $genere) $prefs[$genere] = ($prefs[$genere] ?? 0) + 1;

    $pdo->prepare("UPDATE utente SET preferenze = :prefs WHERE utenteId = :id")
        ->execute(['prefs' => json_encode($prefs), 'id' => $utenteId]);
}

function deleteDirRecursive(string $dir): bool
{
    if (!is_dir($dir)) return true;
    $items = scandir($dir);
    if ($items === false) return false;

    foreach ($items as $item) {
        if ($item === '.' || $item === '..') continue;
        $path = $dir . DIRECTORY_SEPARATOR . $item;
        if (is_dir($path)) {
            if (!deleteDirRecursive($path)) return false;
        } else {
            if (!@unlink($path)) return false;
        }
    }
    return @rmdir($dir);
}
