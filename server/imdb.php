<?php

/**
 * imdb.php — server-side proxy for title/cover lookup.
 *   GET /imdb.php?q=<title>  ->  {"description":[{"#TITLE","#YEAR","#IMG","#IMG_POSTER","#RANK","#ACTORS","#IMDB_ID"}]}
 *
 * Uses IMDb's public suggestion endpoint (no CORS headers, so the browser can't call it directly).
 * Same response shape the old third-party API (imdb.iamidiotareyoutoo.com, now failing) returned.
 */

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$q = trim((string)($_GET['q'] ?? ''));
$q = mb_substr($q, 0, 100);
if ($q === '') {
    echo json_encode(['ok' => true, 'description' => []]);
    exit;
}

$key   = preg_replace('/[^a-z0-9]+/', '_', mb_strtolower($q));
$first = $key !== '' ? $key[0] : 'x';
$url   = 'https://v3.sg.media-imdb.com/suggestion/' . rawurlencode($first) . '/' . rawurlencode(mb_strtolower($q)) . '.json';

$ctx = stream_context_create(['http' => [
    'timeout'       => 8,
    'ignore_errors' => true,
    'header'        => "User-Agent: Mozilla/5.0\r\nAccept: application/json\r\n",
]]);
$raw  = @file_get_contents($url, false, $ctx);
$data = $raw !== false ? json_decode($raw, true) : null;

if (!is_array($data) || !isset($data['d'])) {
    http_response_code(502);
    echo json_encode(['ok' => false, 'description' => [], 'error_message' => 'IMDb non raggiungibile']);
    exit;
}

$out = [];
foreach ($data['d'] as $r) {
    if (!isset($r['id'], $r['l']) || strncmp($r['id'], 'tt', 2) !== 0) continue;
    $img = $r['i']['imageUrl'] ?? null;
    $out[] = [
        '#TITLE'      => $r['l'],
        '#YEAR'       => $r['y'] ?? null,
        '#IMG'        => $img,
        '#IMG_POSTER' => $img,
        '#RANK'       => $r['rank'] ?? null,
        '#ACTORS'     => $r['s'] ?? null,
        '#IMDB_ID'    => $r['id'],
    ];
}

header('Cache-Control: public, max-age=86400');
echo json_encode(['ok' => true, 'description' => $out], JSON_UNESCAPED_UNICODE);
