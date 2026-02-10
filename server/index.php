<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Document</title>
</head>
<body>

    <div>
        <input type="text" name="name" id="name" placeholder="name">
        <input type="email" name="email" id="email" placeholder="e-mail">

        <button onclick="sendJSON()"> send</button>
    </div>

    <div class="result">
        
    </div>
    
    <script>

function sendJSON(){
             
             let result = document.querySelector('.result');
             let name = document.querySelector('#name');
             let email = document.querySelector('#email');
              
             // Creating a XHR object
             let xhr = new XMLHttpRequest();
             let url = "login.php";
       
             // open a connection
             xhr.open("POST", url, true);
 
             // Set the request header i.e. which type of content you are sending
             xhr.setRequestHeader("Content-Type", "application/json");
 
             // Create a state change callback
             xhr.onreadystatechange = function () {
                 if (xhr.readyState === 4 && xhr.status === 200) {
 
                     // Print received data from server
                     result.innerHTML = this.responseText;
 
                 }
             };
 
             // Converting JSON data to string
             var data = JSON.stringify({ "name": name.value, "email": email.value });
 
             // Sending data with the request
             xhr.send(data);
         }

    </script>

</body>
</html>
