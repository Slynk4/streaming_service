CREATE VIEW eutente AS
SELECT 
    utente.email AS email,
    utente.passwoard AS pass, 
    utente.`userName` AS nickName

FROM utente;


CREATE VIEW watching AS
SELECT
    utente.`utenteId`,
    utente.`userName` as nick,
    watchlist.`durataVista`,
    film.filmName,
    film.`durataFilm`,
    film.phath

FROM utente

INNER JOIN watchlist ON utente.`utenteId` = watchlist.`utenteId`
INNER JOIN film ON watchlist.`filmId` = film.`filmId`;


