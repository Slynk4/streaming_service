use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct DbConfig {
    pub host: String,
    pub db: String,
    pub user: String,
    pub password: String,
    pub port: u16,
}

#[derive(Clone, Debug)]
pub struct Config {
    pub port: u16,
    pub upload_root: PathBuf,
    pub transcode_concurrency: usize,
    pub ffmpeg_bin: Option<String>,
    /// Only true when DEV_SKIP_AUTH is exactly "1". Never enable in production.
    pub dev_skip_auth: bool,
    pub db: Option<DbConfig>,
}

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

impl Config {
    pub fn from_env() -> Config {
        let cpus = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1);
        let db = match (env("host"), env("db"), env("dbuser")) {
            (Some(host), Some(db), Some(user)) => Some(DbConfig {
                host,
                db,
                user,
                password: std::env::var("dbpassword").unwrap_or_default(),
                port: env("dbport").and_then(|p| p.parse().ok()).unwrap_or(3306),
            }),
            _ => None,
        };
        Config {
            port: env("PORT").and_then(|p| p.parse().ok()).unwrap_or(3001),
            upload_root: PathBuf::from(env("UPLOAD_ROOT").unwrap_or_else(|| "./uploads".into())),
            transcode_concurrency: env("TRANSCODE_CONCURRENCY")
                .and_then(|v| v.parse::<usize>().ok())
                .filter(|v| *v > 0)
                .unwrap_or_else(|| std::cmp::max(1, cpus / 2)),
            ffmpeg_bin: env("FFMPEG_BIN"),
            dev_skip_auth: std::env::var("DEV_SKIP_AUTH").map(|v| v == "1").unwrap_or(false),
            db,
        }
    }

    /// Config for tests / embedding: dev auth, no DB.
    pub fn for_root(root: PathBuf) -> Config {
        Config {
            port: 0,
            upload_root: root,
            transcode_concurrency: 1,
            ffmpeg_bin: None,
            dev_skip_auth: true,
            db: None,
        }
    }
}
