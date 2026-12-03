-- Friends + watch-party rooms.
-- Idempotent: on an existing DB run it manually (mysql < 09_social.sql).

-- Personal "add me" link code (one per user)
CREATE TABLE IF NOT EXISTS invito_amico(
    utenteId INT NOT NULL PRIMARY KEY,
    codice   VARCHAR(32) NOT NULL UNIQUE,
    FOREIGN KEY (utenteId) REFERENCES utente(utenteId) ON DELETE CASCADE
);

-- Friendship is stored in both directions (a,b) and (b,a)
CREATE TABLE IF NOT EXISTS amicizia(
    utenteId INT NOT NULL,
    amicoId  INT NOT NULL,
    creata   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (utenteId, amicoId),
    FOREIGN KEY (utenteId) REFERENCES utente(utenteId) ON DELETE CASCADE,
    FOREIGN KEY (amicoId)  REFERENCES utente(utenteId) ON DELETE CASCADE
);

-- Watch party room. Shared player state lives here; seq grows on each change.
CREATE TABLE IF NOT EXISTS stanza(
    stanzaId     INT AUTO_INCREMENT PRIMARY KEY,
    codice       VARCHAR(32) NOT NULL UNIQUE,
    hostId       INT NOT NULL,
    filmId       INT NOT NULL,
    attiva       TINYINT(1) NOT NULL DEFAULT 1,
    playing      TINYINT(1) NOT NULL DEFAULT 0,
    posizione    DOUBLE NOT NULL DEFAULT 0,
    episodio     INT NOT NULL DEFAULT 0,
    seq          INT NOT NULL DEFAULT 0,
    aggiornato   BIGINT NOT NULL DEFAULT 0,   -- ms epoch of last state change
    aggiornatoDa INT NULL,
    creata       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hostId) REFERENCES utente(utenteId) ON DELETE CASCADE,
    FOREIGN KEY (filmId) REFERENCES film(filmId) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS stanza_membro(
    stanzaId  INT NOT NULL,
    utenteId  INT NOT NULL,
    last_seen BIGINT NOT NULL DEFAULT 0,      -- ms epoch
    PRIMARY KEY (stanzaId, utenteId),
    FOREIGN KEY (stanzaId) REFERENCES stanza(stanzaId) ON DELETE CASCADE,
    FOREIGN KEY (utenteId) REFERENCES utente(utenteId) ON DELETE CASCADE
);

-- Direct invites of friends to a room
CREATE TABLE IF NOT EXISTS stanza_invito(
    stanzaId INT NOT NULL,
    utenteId INT NOT NULL,
    PRIMARY KEY (stanzaId, utenteId),
    FOREIGN KEY (stanzaId) REFERENCES stanza(stanzaId) ON DELETE CASCADE,
    FOREIGN KEY (utenteId) REFERENCES utente(utenteId) ON DELETE CASCADE
);
