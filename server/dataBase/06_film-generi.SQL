CREATE TABLE categorie (

    filmId INT NOT NULL,
    genereId INT NOT NULL,

    PRIMARY KEY(filmId, genereId),

    Foreign Key (filmId) REFERENCES film(filmId),
    Foreign Key (genereId) REFERENCES genere(genereId)

);