<?php
// Remove the header() line entirely — cors.php already handles it
require_once('config.php');

$dsn = "mysql:host=$host;dbname=$db;charset=utf8mb4";
try {
    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ];
    $pdo = new PDO($dsn, $user, $password, $options);
} catch (PDOException $e) {
    header('Content-Type: application/json; charset=utf-8');
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Database connection failed",
        "data"    => null,
        "errors"  => [$e->getMessage()],
        "meta"    => null
    ]);
    exit;
}