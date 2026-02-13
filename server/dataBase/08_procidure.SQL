
DELIMITER //
CREATE PROCEDURE controllo_utente(
    IN p_email VARCHAR(50),
    IN nockname VARCHAR(20),
) 
BEGIN
    SELECT COUNT(*) AS user_count
    FROM eutente
    WHERE eutente.email = p_email;
END

DELIMITER ;