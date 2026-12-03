use media_service::{auth::Auth, build_router, config::Config, AppState};
use std::time::Duration;
use tokio::signal;
use tracing_subscriber::EnvFilter;

async fn shutdown_signal() {
    let ctrl_c = async { signal::ctrl_c().await.ok() };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = signal::unix::signal(signal::unix::SignalKind::terminate()) {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = term => {} }
    tracing::info!("shutdown signal received");
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info,tower_http=info")))
        .init();
    let cfg = Config::from_env();
    let auth = if cfg.dev_skip_auth {
        tracing::warn!("DEV_SKIP_AUTH=1: authentication is DISABLED for /upload.php. Never use in production.");
        Auth::Dev
    } else if let Some(db) = &cfg.db {
        Auth::connect_lazy(db)
    } else {
        eprintln!("fatal: DB env (host, db, dbuser, dbpassword) missing and DEV_SKIP_AUTH != 1");
        std::process::exit(1);
    };
    let port = cfg.port;
    let state = AppState::new(cfg, auth).expect("cannot prepare UPLOAD_ROOT");
    if !state.transcoder.ffmpeg_available() {
        tracing::warn!("ffmpeg not found: uploads will return 503 for HLS conversion");
    }
    tracing::info!(
        root = %state.root.display(),
        concurrency = state.config.transcode_concurrency,
        "starting media-service"
    );
    // clean stale partial uploads from a previous run, then recover transcodes
    if let Ok(mut rd) = tokio::fs::read_dir(state.root.join("tmp")).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            if e.file_name().to_string_lossy().starts_with(".incoming_") {
                let _ = tokio::fs::remove_file(e.path()).await;
            }
        }
    }
    let n = state.transcoder.requeue_incomplete(&state.root).await;
    if n > 0 {
        tracing::info!("re-queued {n} incomplete transcodes");
    }

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await.expect("bind failed");
    tracing::info!("listening on 0.0.0.0:{port}");
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    let server = axum::serve(listener, build_router(state)).with_graceful_shutdown(async move {
        shutdown_signal().await;
        let _ = tx.send(());
    });
    tokio::select! {
        r = server => { if let Err(e) = r { tracing::error!("server error: {e}"); } }
        _ = async { let _ = rx.await; tokio::time::sleep(Duration::from_secs(30)).await; } => {
            tracing::warn!("graceful shutdown timed out after 30s, exiting");
        }
    }
}
