<?php

function normalizeGenresPayload(array $body): array
{
    if (array_key_exists('generi', $body) && is_array($body['generi'])) {
        return array_values(array_unique(array_filter(array_map(
            static fn($g) => trim((string) $g),
            $body['generi']
        ), static fn($g) => $g !== '')));
    }

    if (array_key_exists('genere', $body)) {
        $single = trim((string) $body['genere']);
        return $single !== '' ? [$single] : [];
    }

    return [];
}

function handleGetGenres(PDO $pdo): void
{
    requireAuth($pdo);
    try {
        $stmt = $pdo->query("SELECT genere FROM genere ORDER BY genere ASC");
        $genres = $stmt->fetchAll(PDO::FETCH_COLUMN);
        jsonResponse(200, ['success' => true, 'data' => $genres]);
    } catch (PDOException $e) {
        jsonResponse(500, ['success' => false, 'message' => 'Database error.', 'error' => $e->getMessage()]);
    }
}

function syncFilmGenres(PDO $pdo, int $filmId, array $genres): void
{
    $normalizedGenres = array_values(array_unique(array_filter(array_map(
        static fn($g) => trim((string) $g),
        $genres
    ), static fn($g) => $g !== '')));

    $pdo->prepare("DELETE FROM categorie WHERE filmId = :filmId")
        ->execute(['filmId' => $filmId]);

    if (empty($normalizedGenres)) {
        return;
    }

    $selectGenre = $pdo->prepare("SELECT genereId FROM genere WHERE LOWER(genere) = LOWER(:genere) LIMIT 1");
    $insertGenre = $pdo->prepare("INSERT INTO genere (genere) VALUES (:genere)");
    $insertCategory = $pdo->prepare("INSERT INTO categorie (filmId, genereId) VALUES (:filmId, :genereId)");

    foreach ($normalizedGenres as $genre) {
        $selectGenre->execute(['genere' => $genre]);
        $genreId = $selectGenre->fetchColumn();
        if (!$genreId) {
            $insertGenre->execute(['genere' => $genre]);
            $genreId = (int) $pdo->lastInsertId();
        } else {
            $genreId = (int) $genreId;
        }
        $insertCategory->execute([
            'filmId' => $filmId,
            'genereId' => $genreId,
        ]);
    }
}
