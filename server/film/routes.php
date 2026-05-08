<?php

function parseFilmRoute(): array
{
    $requestUri = $_SERVER['REQUEST_URI'] ?? '';
    $scriptName = $_SERVER['SCRIPT_NAME'] ?? '';
    $path = strtok(substr($requestUri, strlen($scriptName)), '?') ?: '/';
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

    $filmId = null;
    if (preg_match('#^/(\d+)$#', $path, $m)) {
        $filmId = (int) $m[1];
        $path = '/id';
    }

    return [$path, $method, $filmId];
}

function handleSyncFilms(PDO $pdo): void
{
    $authUser = requireAuth($pdo);
    $uploadDir = __DIR__ . '/../../uploads/films/';

    if (!is_dir($uploadDir)) {
        jsonResponse(200, ['success' => true, 'added' => 0, 'message' => 'Upload dir not found']);
        return;
    }

    try {
        $stmt = $pdo->query("SELECT phath FROM film");
        $existing = [];
        while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $existing[] = rtrim((string)$row['phath'], '/');
        }

        $items = scandir($uploadDir);
        if ($items === false) {
            jsonResponse(500, ['success' => false, 'message' => 'Cannot read upload dir']);
            return;
        }

        $added = 0;
        $pdo->beginTransaction();
        $insertStmt = $pdo->prepare("INSERT INTO film (phath, durataFilm) VALUES (:phath, 0)");

        foreach ($items as $item) {
            if ($item === '.' || $item === '..') continue;
            
            $path = $uploadDir . $item;
            $phathName = $item;

            if (is_file($path)) {
                $ext = strtolower(pathinfo($item, PATHINFO_EXTENSION));
                // Skip HLS segments and playlists
                if ($ext === 'ts' || $ext === 'm3u8' || strpos($item, '.') === 0) continue;
            } else if (is_dir($path)) {
                // It's a directory (series). phathName is the directory name.
            }

            // Check if exists
            $found = false;
            foreach ($existing as $ex) {
                // If it's a file, existing phath might be full path or just name. We check basename.
                if (basename($ex) === $phathName || $ex === $phathName) {
                    $found = true;
                    break;
                }
            }

            if (!$found) {
                $insertStmt->execute([':phath' => $phathName]);
                $added++;
                $existing[] = $phathName; // Prevent duplicate inserts
            }
        }
        $pdo->commit();
        jsonResponse(200, ['success' => true, 'added' => $added]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        jsonResponse(500, ['success' => false, 'message' => 'Database error', 'error' => $e->getMessage()]);
    }
}

function handleListFilms(PDO $pdo): void
{
    $authUser = requireAuth($pdo);
    $limit = min((int) ($_GET['limit'] ?? 20), 100);
    $offset = max((int) ($_GET['offset'] ?? 0), 0);

    try {
        $countStmt = $pdo->query("SELECT COUNT(*) FROM film");
        $total = (int) $countStmt->fetchColumn();

        $stmt = $pdo->prepare(
            "SELECT
                f.filmId,
                f.durataFilm,
                f.phath,
                IF(w.filmId IS NULL, 0, 1) AS watchlist,
                COALESCE(w.durataVista, 0) AS durataVista,
                GROUP_CONCAT(DISTINCT g.genere ORDER BY g.genere SEPARATOR ', ') AS genere
             FROM film f
             LEFT JOIN watchlist w
               ON w.filmId = f.filmId
              AND w.utenteId = :utenteId
             LEFT JOIN categorie c
               ON c.filmId = f.filmId
             LEFT JOIN genere g
               ON g.genereId = c.genereId
             GROUP BY f.filmId, f.durataFilm, f.phath, watchlist, durataVista
             ORDER BY f.filmId ASC
             LIMIT :limit OFFSET :offset"
        );
        $stmt->bindValue(':utenteId', $authUser['utenteId'], PDO::PARAM_INT);
        $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
        $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();

        $films = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $uploadDir = 'uploads/films/';
        $baseUrl = buildPublicBaseUrl();
        foreach ($films as &$film) {
            $film = enrichFilmForStreaming($film, $uploadDir, $baseUrl);
        }
        unset($film);

        $prefStmt = $pdo->prepare("SELECT preferenze FROM utente WHERE utenteId = :id");
        $prefStmt->execute(['id' => $authUser['utenteId']]);
        $prefRaw = $prefStmt->fetchColumn();
        $prefs = [];
        if ($prefRaw) {
            $decoded = json_decode((string) $prefRaw, true);
            if (is_array($decoded)) $prefs = $decoded;
        }
        if (!empty($prefs)) {
            usort($films, static function (array $a, array $b) use ($prefs): int {
                return computePreferenceScore($b['genere'] ?? '', $prefs)
                    <=> computePreferenceScore($a['genere'] ?? '', $prefs);
            });
        }

        jsonResponse(200, [
            'success' => true,
            'total'   => $total,
            'limit'   => $limit,
            'offset'  => $offset,
            'count'   => count($films),
            'data'    => $films,
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleGetFilm(PDO $pdo, int $filmId): void
{
    $authUser = requireAuth($pdo);

    try {
        $stmt = $pdo->prepare(
            "SELECT
                f.filmId,
                f.durataFilm,
                f.phath,
                IF(w.filmId IS NULL, 0, 1) AS watchlist,
                COALESCE(w.durataVista, 0) AS durataVista,
                GROUP_CONCAT(DISTINCT g.genere ORDER BY g.genere SEPARATOR ', ') AS genere
             FROM film f
             LEFT JOIN watchlist w
               ON w.filmId = f.filmId
              AND w.utenteId = :utenteId
             LEFT JOIN categorie c
               ON c.filmId = f.filmId
             LEFT JOIN genere g
               ON g.genereId = c.genereId
             WHERE f.filmId = :id
             GROUP BY f.filmId, f.durataFilm, f.phath, watchlist, durataVista
             LIMIT 1"
        );
        $stmt->execute(['id' => $filmId, 'utenteId' => $authUser['utenteId']]);
        $film = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$film) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }

        $film = enrichFilmForStreaming($film, 'uploads/films/', buildPublicBaseUrl());
        jsonResponse(200, ['success' => true, 'data' => $film]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleCreateFilm(PDO $pdo): void
{
    $authUser = requireAuth($pdo);
    $body = getJsonBody();

    $durataFilm = $body['durataFilm'] ?? null;
    $phath = trim($body['phath'] ?? '');
    $watchlistRaw = $body['watchlist'] ?? false;
    $watchlist = filter_var($watchlistRaw, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
    $durataVista = $body['durataVista'] ?? 0;
    $generi = normalizeGenresPayload($body);

    $errors = [];
    if ($durataFilm === null) {
        $errors[] = 'durataFilm e obbligatorio.';
    } elseif (!is_numeric($durataFilm) || $durataFilm <= 0) {
        $errors[] = 'durataFilm deve essere un numero positivo.';
    }
    if ($phath === '') {
        $errors[] = 'phath e obbligatorio.';
    }
    if ($watchlist === null) {
        $errors[] = 'watchlist deve essere true o false.';
    }
    if (!is_numeric($durataVista) || $durataVista < 0) {
        $errors[] = 'durataVista deve essere un numero >= 0.';
    }
    foreach ($generi as $g) {
        if (strlen($g) > 20) {
            $errors[] = 'Ogni genere puo avere massimo 20 caratteri.';
        }
    }

    if (!empty($errors)) {
        jsonResponse(422, ['success' => false, 'message' => 'Validazione fallita.', 'errors' => $errors]);
    }

    try {
        $stmt = $pdo->prepare("INSERT INTO film (durataFilm, phath) VALUES (:durataFilm, :phath)");
        $stmt->execute([
            'durataFilm' => (float) $durataFilm,
            'phath' => $phath,
        ]);

        $newId = (int) $pdo->lastInsertId();
        syncFilmGenres($pdo, $newId, $generi);

        if ($watchlist) {
            $pdo->prepare(
                "INSERT INTO watchlist (utenteId, filmId, durataVista) VALUES (:utenteId, :filmId, :durataVista)"
            )->execute([
                'utenteId' => $authUser['utenteId'],
                'filmId' => $newId,
                'durataVista' => (float) $durataVista,
            ]);
        }

        $baseName = basename($phath);
        $filmDirName = buildFilmDirName($baseName);
        $baseUrl = buildPublicBaseUrl();

        jsonResponse(201, [
            'success' => true,
            'message' => 'Film aggiunto con successo.',
            'data' => [
                'filmId' => $newId,
                'durataFilm' => (float) $durataFilm,
                'phath' => $phath,
                'uploaded' => file_exists('uploads/films/' . $filmDirName . '/' . $baseName)
                    || file_exists('uploads/films/' . $baseName),
                'sourcePath' => 'uploads/films/' . rawurlencode($filmDirName) . '/' . rawurlencode($baseName),
                'sourceUrl' => $baseUrl . 'uploads/films/' . rawurlencode($filmDirName) . '/' . rawurlencode($baseName),
                'filmDir' => $filmDirName,
                'hlsFilename' => buildHlsFilename($baseName),
                'hlsUploaded' => file_exists('uploads/films/' . $filmDirName . '/' . buildHlsFilename($baseName))
                    || file_exists('uploads/films/' . buildHlsFilename($baseName)),
                'hlsPath' => 'uploads/films/' . rawurlencode($filmDirName) . '/' . rawurlencode(buildHlsFilename($baseName)),
                'hlsUrl' => $baseUrl . 'uploads/films/' . rawurlencode($filmDirName) . '/' . rawurlencode(buildHlsFilename($baseName)),
                'watchlist' => (bool) $watchlist,
                'durataVista' => (float) $durataVista,
                'genere' => !empty($generi) ? implode(', ', $generi) : null,
                'generi' => $generi,
            ],
        ]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleUpdateFilm(PDO $pdo, int $filmId): void
{
    $authUser = requireAuth($pdo);
    $body = getJsonBody();
    $set = [];
    $params = ['id' => $filmId];

    $watchlistProvided = array_key_exists('watchlist', $body);
    $watchlist = $watchlistProvided
        ? filter_var($body['watchlist'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE)
        : null;
    $durataVistaProvided = array_key_exists('durataVista', $body);
    $durataVista = $durataVistaProvided ? $body['durataVista'] : 0;
    $genreProvided = array_key_exists('genere', $body) || array_key_exists('generi', $body);
    $generi = $genreProvided ? normalizeGenresPayload($body) : [];

    if (array_key_exists('durataFilm', $body)) {
        if (!is_numeric($body['durataFilm']) || $body['durataFilm'] <= 0) {
            jsonResponse(422, ['success' => false, 'message' => 'durataFilm deve essere un numero positivo.']);
        }
        $set[] = 'durataFilm = :durataFilm';
        $params['durataFilm'] = (float) $body['durataFilm'];
    }

    if (array_key_exists('phath', $body)) {
        if (trim($body['phath']) === '') {
            jsonResponse(422, ['success' => false, 'message' => 'phath non puo essere vuoto.']);
        }
        $set[] = 'phath = :phath';
        $params['phath'] = trim($body['phath']);
    }

    if ($watchlistProvided && $watchlist === null) {
        jsonResponse(422, ['success' => false, 'message' => 'watchlist deve essere true o false.']);
    }
    if ($durataVistaProvided && (!is_numeric($durataVista) || $durataVista < 0)) {
        jsonResponse(422, ['success' => false, 'message' => 'durataVista deve essere un numero >= 0.']);
    }
    if ($genreProvided) {
        foreach ($generi as $g) {
            if (strlen($g) > 20) {
                jsonResponse(422, ['success' => false, 'message' => 'Ogni genere puo avere massimo 20 caratteri.']);
            }
        }
    }

    if (empty($set) && !$watchlistProvided && !$durataVistaProvided && !$genreProvided) {
        jsonResponse(400, ['success' => false, 'message' => 'Nessun campo da aggiornare. Campi validi: durataFilm, phath, watchlist, durataVista, genere']);
    }

    try {
        $check = $pdo->prepare("SELECT COUNT(*) FROM film WHERE filmId = :id");
        $check->execute(['id' => $filmId]);
        if ((int) $check->fetchColumn() === 0) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }

        if (!empty($set)) {
            $pdo->prepare("UPDATE film SET " . implode(', ', $set) . " WHERE filmId = :id")
                ->execute($params);
        }
        if ($genreProvided) {
            syncFilmGenres($pdo, $filmId, $generi);
        }

        if ($watchlistProvided || $durataVistaProvided) {
            $requestedWatchlist = $watchlistProvided ? (bool) $watchlist : true;
            if (!$requestedWatchlist) {
                $pdo->prepare("DELETE FROM watchlist WHERE utenteId = :utenteId AND filmId = :filmId")
                    ->execute(['utenteId' => $authUser['utenteId'], 'filmId' => $filmId]);
            } else {
                $vistaValue = (float) ($durataVistaProvided ? $durataVista : 0);
                $pdo->prepare(
                    "INSERT INTO watchlist (utenteId, filmId, durataVista)
                     VALUES (:utenteId, :filmId, :durataVista)
                     ON DUPLICATE KEY UPDATE durataVista = VALUES(durataVista)"
                )->execute([
                    'utenteId' => $authUser['utenteId'],
                    'filmId' => $filmId,
                    'durataVista' => $vistaValue,
                ]);

                if ($vistaValue > 0) {
                    updateUserPreferences($pdo, $authUser['utenteId'], $filmId);
                }
            }
        }

        jsonResponse(200, ['success' => true, 'message' => "Film $filmId aggiornato con successo."]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleDeleteFilm(PDO $pdo, int $filmId): void
{
    requireAuth($pdo);

    try {
        $stmt = $pdo->prepare("SELECT phath FROM film WHERE filmId = :id LIMIT 1");
        $stmt->execute(['id' => $filmId]);
        $film = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$film) {
            jsonResponse(404, ['success' => false, 'message' => "Film con ID $filmId non trovato."]);
        }

        $name = basename((string) ($film['phath'] ?? ''));
        $filmDir = 'uploads/films/' . buildFilmDirName($name);
        $legacyVideoPath = 'uploads/films/' . $name;
        $legacyHlsPath = 'uploads/films/' . buildHlsFilename($name);

        $pdo->beginTransaction();
        $pdo->prepare("DELETE FROM watchlist WHERE filmId = :id")->execute(['id' => $filmId]);
        $pdo->prepare("DELETE FROM categorie WHERE filmId = :id")->execute(['id' => $filmId]);
        $pdo->prepare("DELETE FROM film WHERE filmId = :id")->execute(['id' => $filmId]);
        $pdo->commit();

        deleteDirRecursive($filmDir);
        @unlink($legacyVideoPath);
        @unlink($legacyHlsPath);

        $legacySegments = glob('uploads/films/' . pathinfo(buildHlsFilename($name), PATHINFO_FILENAME) . '_*.ts') ?: [];
        foreach ($legacySegments as $seg) {
            @unlink($seg);
        }

        jsonResponse(200, ['success' => true, 'message' => "Film $filmId eliminato con successo."]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function handleDebugRoute(): void
{
    jsonResponse(200, [
        'SERVER' => $_SERVER,
        'HTTP_AUTH' => $_SERVER['HTTP_AUTHORIZATION'] ?? 'NOT SET',
        'REDIRECT_AUTH' => $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? 'NOT SET',
        'ALL_HEADERS' => getallheaders(),
    ]);
}

function handleFilmRouteNotFound(): void
{
    jsonResponse(404, [
        'success' => false,
        'message' => 'Route non trovata.',
        'routes' => [
            'GET    /film.php        -> lista film  (?limit=&offset=)',
            'GET    /film.php/{id}   -> singolo film',
            'POST   /film.php        -> aggiungi film',
            'PUT    /film.php/{id}   -> modifica film',
            'DELETE /film.php/{id}   -> elimina film',
        ],
        'note' => 'Tutte le route richiedono: Authorization: Bearer <token>',
    ]);
}
