<?php
header("Content-Type: application/json");

// Emulate a database with an array
$data = [
    ["id" => 1, "name" => "John Doe"],
    ["id" => 2, "name" => "Jane Smith"]
];

// Get the request method
$requestMethod = $_SERVER['REQUEST_METHOD'];

// Parse URL to get the requested resource
$requestUri = explode('/', trim($_SERVER['REQUEST_URI'], '/'));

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
        if (isset($input['name'])) {
            $newUser = ["id" => count($data) + 1, "name" => $input['name']];
            $data[] = $newUser;
            echo json_encode($newUser);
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
                    $user['name'] = $input['name'] ?? $user['name'];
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