CREATE VIEW eutente AS
SELECT 
    utente.email AS email,
    utente.passwoard AS pass, 
    utente.`userName` AS nickName

FROM utente;



