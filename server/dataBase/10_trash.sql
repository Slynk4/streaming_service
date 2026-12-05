-- Trash (24 h undo window) for films, series and single episodes.
-- Idempotent: safe to run more than once (apply by hand on an existing DB: mysql <db> < 10_trash.sql).

-- film.eliminato_il: set while the film/series sits in the trash (row, watchlist and genres are kept)
SET @has_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'film' AND COLUMN_NAME = 'eliminato_il');
SET @ddl := IF(@has_col = 0, 'ALTER TABLE film ADD COLUMN eliminato_il DATETIME NULL DEFAULT NULL', 'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- One row per trashed film/series ('film') or single episode ('episodio').
-- percorsi = JSON array of paths relative to uploads/films, moved to uploads/.trash/<cestinoId>/
CREATE TABLE IF NOT EXISTS cestino(
    cestinoId    INT AUTO_INCREMENT PRIMARY KEY,
    tipo         ENUM('film','episodio') NOT NULL,
    filmId       INT NOT NULL,
    nome         VARCHAR(255) NOT NULL,
    percorsi     TEXT NOT NULL,
    eliminato_da INT NULL,
    eliminato_il DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    scade_il     DATETIME NOT NULL,
    INDEX idx_cestino_scade (scade_il),
    FOREIGN KEY (filmId) REFERENCES film(filmId) ON DELETE CASCADE
);
