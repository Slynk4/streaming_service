<?php
    require_once 'connect.php';

    $logedin = $conn->prepare("
        SELECT * FROM eutente
     ");
  