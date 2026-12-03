//! Bearer-token auth against MySQL `utente`, same semantics as server/shared/auth.php:
//! token lookup, expiry check (clears token), rolling 48h refresh.

use crate::envelope::fail;
use axum::http::{header, HeaderMap};
use axum::response::Response;
use sqlx::mysql::{MySqlConnectOptions, MySqlPoolOptions};
use sqlx::MySqlPool;

pub const TOKEN_TTL_HOURS: u32 = 48;

pub enum Auth {
    /// DEV_SKIP_AUTH=1: no check at all.
    Dev,
    Db(MySqlPool),
}

impl Auth {
    pub fn connect_lazy(cfg: &crate::config::DbConfig) -> Auth {
        let opts = MySqlConnectOptions::new()
            .host(&cfg.host)
            .port(cfg.port)
            .username(&cfg.user)
            .password(&cfg.password)
            .database(&cfg.db);
        let pool = MySqlPoolOptions::new()
            .max_connections(10)
            .acquire_timeout(std::time::Duration::from_secs(5))
            .connect_lazy_with(opts);
        Auth::Db(pool)
    }

    pub async fn require(&self, headers: &HeaderMap) -> Result<(), Response> {
        let pool = match self {
            Auth::Dev => return Ok(()),
            Auth::Db(p) => p,
        };
        let token = bearer_token(headers);
        if token.is_empty() {
            return Err(fail(401, "Token mancante. Header richiesto: Authorization: Bearer <token>"));
        }
        let row: Option<(i32, i64)> = sqlx::query_as(
            "SELECT utenteId, CAST(token_expires IS NOT NULL AND token_expires < NOW() AS SIGNED) \
             FROM utente WHERE token = ? LIMIT 1",
        )
        .bind(&token)
        .fetch_optional(pool)
        .await
        .map_err(db_err)?;
        let Some((id, expired)) = row else {
            return Err(fail(401, "Token non valido."));
        };
        if expired != 0 {
            sqlx::query("UPDATE utente SET token = NULL, token_expires = NULL WHERE utenteId = ?")
                .bind(id)
                .execute(pool)
                .await
                .map_err(db_err)?;
            return Err(fail(401, "Token scaduto. Effettua nuovamente il login."));
        }
        // Rolling expiry
        sqlx::query(&format!(
            "UPDATE utente SET token_expires = DATE_ADD(NOW(), INTERVAL {TOKEN_TTL_HOURS} HOUR) WHERE utenteId = ?"
        ))
        .bind(id)
        .execute(pool)
        .await
        .map_err(db_err)?;
        Ok(())
    }
}

fn db_err(e: sqlx::Error) -> Response {
    tracing::error!("auth db error: {e}");
    fail(500, "Errore di connessione al database.")
}

/// Equivalent of PHP `preg_match('/Bearer\s+(.+)$/i', ...)` on the Authorization header.
pub fn bearer_token(headers: &HeaderMap) -> String {
    let Some(v) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) else {
        return String::new();
    };
    parse_bearer(v)
}

pub fn parse_bearer(v: &str) -> String {
    let lower = v.to_ascii_lowercase();
    let mut from = 0;
    while let Some(i) = lower[from..].find("bearer") {
        let after = from + i + 6;
        let rest = &v[after..];
        let trimmed = rest.trim_start();
        if trimmed.len() < rest.len() && !trimmed.is_empty() {
            return trimmed.trim().to_string();
        }
        from = after;
    }
    String::new()
}

#[cfg(test)]
mod tests {
    use super::parse_bearer;
    #[test]
    fn bearer() {
        assert_eq!(parse_bearer("Bearer abc123"), "abc123");
        assert_eq!(parse_bearer("bearer   tok "), "tok");
        assert_eq!(parse_bearer("Basic xyz"), "");
        assert_eq!(parse_bearer("Bearer"), "");
        assert_eq!(parse_bearer("Bearer "), "");
    }
}
