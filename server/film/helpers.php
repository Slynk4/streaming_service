<?php

function jsonResponse(int $code, array $body): void
{
    header('Content-Type: application/json; charset=utf-8');
    http_response_code($code);

    $success = array_key_exists('success', $body) ? (bool) $body['success'] : $code < 400;
    $message = $body['message'] ?? null;
    $data    = $body['data'] ?? null;

    $errors = null;
    if (array_key_exists('errors', $body) && is_array($body['errors'])) {
        $errors = $body['errors'];
    } elseif (array_key_exists('error', $body)) {
        $errors = [$body['error']];
    }

    $reserved = ['success', 'message', 'data', 'errors', 'error'];
    $meta = [];
    foreach ($body as $key => $value) {
        if (!in_array($key, $reserved, true)) {
            $meta[$key] = $value;
        }
    }

    $payload = [
        'success' => $success,
        'message' => $message,
        'data'    => $data,
        'errors'  => $errors,
        'meta'    => !empty($meta) ? $meta : null,
    ];

    echo json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}

function getJsonBody(): array
{
    $raw  = file_get_contents('php://input');
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}
