<?php
    require_once __DIR__ . '/connect.php';

    $logedin = $conn->prepare("
        SELECT * FROM eutente
     ");
  