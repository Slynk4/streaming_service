pub mod auth;
pub mod config;
pub mod cors;
pub mod envelope;
pub mod mime;
pub mod sanitize;
pub mod static_files;
pub mod transcode;
pub mod upload;

use axum::extract::DefaultBodyLimit;
use axum::routing::{any, get};
use axum::{middleware, Json, Router};
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<config::Config>,
    pub auth: Arc<auth::Auth>,
    pub transcoder: Arc<transcode::Transcoder>,
    pub locks: Arc<upload::ChunkLocks>,
    /// canonicalised UPLOAD_ROOT
    pub root: PathBuf,
}

impl AppState {
    /// Creates UPLOAD_ROOT if needed and canonicalises it.
    pub fn new(config: config::Config, auth: auth::Auth) -> std::io::Result<AppState> {
        std::fs::create_dir_all(&config.upload_root)?;
        let root = config.upload_root.canonicalize()?;
        let transcoder = transcode::Transcoder::new(config.transcode_concurrency, config.ffmpeg_bin.as_deref());
        Ok(AppState { config: Arc::new(config), auth: Arc::new(auth), transcoder, locks: Default::default(), root })
    }
}

async fn healthz() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "status": "ok" }))
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/healthz", get(healthz))
        // raised body limit for the upload route only
        .route(
            "/upload.php",
            any(upload::handle).layer(DefaultBodyLimit::max((upload::MAX_TOTAL + (64 << 20)) as usize)),
        )
        .fallback(static_files::handler)
        .layer(middleware::from_fn(cors::middleware))
        .layer(tower_http::trace::TraceLayer::new_for_http())
        .with_state(state)
}
