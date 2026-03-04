CREATE TABLE watchlist(
    utenteId INT NOT NULL,
    filmId INT NOT NULL,

    durataVista DOUBLE NOT NULL,

    PRIMARY KEY(utenteId, filmId),

    Foreign Key (utenteId) REFERENCES utente(utenteId),
    Foreign Key (filmId) REFERENCES film(filmId)
);