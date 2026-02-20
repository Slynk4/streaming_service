<?php
header("Content-Type: application/json");
header("Access-Control-Allow-Origin: http://localhost:5173");
header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type");

// Emulate a database with an array
require_once 'connect.php';

$data = $conn->query("SELECT * FROM `utente` WHERE email = :email ");

// Get the request method
$requestMethod = $_SERVER['REQUEST_METHOD'];

// Parse URL to get the requested resource
$requestUri = explode('/', trim($_SERVER['REQUEST_URI'], '/'));

// 
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

// Route based on the request method
switch ($requestMethod) {
    case 'GET':
        if (isset($requestUri[1]) && is_numeric($requestUri[1])) {
            // Return a specific user
            $id = intval($requestUri[1]);
            $user = array_filter($data, fn($user) => $user['id'] === $id);
            echo json_encode(array_values($user));
        } else {
            // Return all users
            echo json_encode($data);
        }
        break;
    
    case 'POST':
        // Create a new user (simple example using input from a JSON body)
        $input = json_decode(file_get_contents('php://input'), true);
        if (isset($input['email'])) {
            $data->bindParam(":email", $input['email']);
            if(count($data->fetch()) >= 1){
                echo json_encode(['message' => "you are already register"]);
                http_response_code(409);
            } else {

            
            /*
            $newUser = ["id" => count($data) + 1, "email" => $input['email']];
            $data[] = $newUser;
            echo json_encode($data);
            */
            };
        } else {
            http_response_code(400);
            echo json_encode(["message" => "Invalid input"]);
        }
        break;

    case 'PUT':
        // Update a user (this is an example of using a query string)
        if (isset($requestUri[1]) && is_numeric($requestUri[1])) {
            $id = intval($requestUri[1]);
            $input = json_decode(file_get_contents('php://input'), true);
            foreach ($data as &$user) {
                if ($user['id'] === $id) {
                    $user['email'] = $input['email'] ?? $user['email'];
                    echo json_encode($user);
                    break;
                }
            }
        } else {
            http_response_code(400);
            echo json_encode(["message" => "Invalid user ID"]);
        }
        break;

    case 'DELETE':
        // Delete a user
        if (isset($requestUri[1]) && is_numeric($requestUri[1])) {
            $id = intval($requestUri[1]);
            $data = array_filter($data, fn($user) => $user['id'] !== $id);
            echo json_encode(["message" => "Deleted user with ID {$id}"]);
        } else {
            http_response_code(400);
            echo json_encode(["message" => "Invalid user ID"]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["message" => "Method not allowed"]);
        break;
}
?>