<?php

    require 'config.php';

    $dns = "mysql:host=$host;dbname=$db;charset=UTF8";

    try{
        $option = [PDO::ATTR_ERRMODE => pdo::ERRMODE_EXCEPTION];

        $conn = new PDO($dns, $user, $passwors, $option);

    } catch (PDOException $e){
        echo $e->getMessage();
    }
 
?>