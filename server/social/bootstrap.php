<?php
// Loads jsonResponse/getJsonBody/requireAuth from whichever server layout is deployed.
$__root = dirname(__DIR__);
if (is_file($__root . '/shared/response.php')) {
    require_once $__root . '/shared/response.php';
    require_once $__root . '/shared/auth.php';
} else {
    require_once $__root . '/film/helpers.php';
    require_once $__root . '/film/auth.php';
}
unset($__root);
