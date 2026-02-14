CREATE TABLE utente(
    utenteId INT AUTO_INCREMENT PRIMARY KEY,
    userName VARCHAR(20),

    email VARCHAR(50) NOT NULL,
    passwoard VARCHAR(255) NOT NULL,

    preferenze JSON
);