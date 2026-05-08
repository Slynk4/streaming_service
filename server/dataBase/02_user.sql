CREATE TABLE utente(
    utenteId        INT AUTO_INCREMENT PRIMARY KEY,
    userName        VARCHAR(20),

    token           VARCHAR(255) NULL DEFAULT NULL,
    token_expires   DATETIME     NULL DEFAULT NULL,

    email           VARCHAR(50) NOT NULL,
    passwoard       VARCHAR(255) NOT NULL,

    preferenze      JSON
);