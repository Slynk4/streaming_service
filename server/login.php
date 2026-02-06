<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Document</title>
</head>
<body>
   <?php 
        echo '<div> hello 2</div>';

       foreach ($_POST as $key=>$element){
        echo "$key : $element";
       }
   ?>
</body>
</html>