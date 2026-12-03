use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use media_service::{auth::Auth, build_router, config::Config, AppState};
use tower::ServiceExt;

fn app(root: &std::path::Path) -> axum::Router {
    let st = AppState::new(Config::for_root(root.to_path_buf()), Auth::Dev).unwrap();
    build_router(st)
}

fn req(method: &str, uri: &str, hdrs: &[(&str, &str)]) -> Request<Body> {
    let mut b = Request::builder().method(method).uri(uri);
    for (k, v) in hdrs {
        b = b.header(*k, *v);
    }
    b.body(Body::empty()).unwrap()
}

fn setup() -> (tempfile::TempDir, axum::Router, Vec<u8>) {
    let d = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(d.path().join("films/x")).unwrap();
    let data: Vec<u8> = (0..1000u32).map(|i| (i % 251) as u8).collect();
    std::fs::write(d.path().join("films/x/x.mp4"), &data).unwrap();
    std::fs::write(d.path().join("films/x/x_000.ts"), &data).unwrap();
    std::fs::write(d.path().join("films/x/x.m3u8"), b"#EXTM3U\n").unwrap();
    std::fs::create_dir_all(d.path().join("tmp/k")).unwrap();
    std::fs::write(d.path().join("tmp/k/chunk_0"), b"secret").unwrap();
    let a = app(d.path());
    (d, a, data)
}

#[tokio::test]
async fn full_get_and_head() {
    let (_d, app, data) = setup();
    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[])).await.unwrap();
    assert_eq!(r.status(), StatusCode::OK);
    assert_eq!(r.headers()[header::CONTENT_TYPE], "video/mp4");
    assert_eq!(r.headers()[header::ACCEPT_RANGES], "bytes");
    assert_eq!(r.headers()[header::CONTENT_LENGTH], "1000");
    assert!(r.headers().contains_key(header::ETAG));
    assert!(r.headers().contains_key(header::LAST_MODIFIED));
    assert_eq!(to_bytes(r.into_body(), usize::MAX).await.unwrap().as_ref(), &data[..]);

    let r = app.oneshot(req("HEAD", "/uploads/films/x/x.mp4", &[])).await.unwrap();
    assert_eq!(r.status(), StatusCode::OK);
    assert_eq!(r.headers()[header::CONTENT_LENGTH], "1000");
    assert!(to_bytes(r.into_body(), usize::MAX).await.unwrap().is_empty());
}

#[tokio::test]
async fn range_requests() {
    let (_d, app, data) = setup();
    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[("range", "bytes=10-19")])).await.unwrap();
    assert_eq!(r.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(r.headers()[header::CONTENT_RANGE], "bytes 10-19/1000");
    assert_eq!(r.headers()[header::CONTENT_LENGTH], "10");
    assert_eq!(to_bytes(r.into_body(), usize::MAX).await.unwrap().as_ref(), &data[10..20]);

    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[("range", "bytes=990-")])).await.unwrap();
    assert_eq!(r.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(r.headers()[header::CONTENT_RANGE], "bytes 990-999/1000");

    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[("range", "bytes=-5")])).await.unwrap();
    assert_eq!(r.headers()[header::CONTENT_RANGE], "bytes 995-999/1000");
    assert_eq!(to_bytes(r.into_body(), usize::MAX).await.unwrap().as_ref(), &data[995..]);

    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[("range", "bytes=5000-")])).await.unwrap();
    assert_eq!(r.status(), StatusCode::RANGE_NOT_SATISFIABLE);
    assert_eq!(r.headers()[header::CONTENT_RANGE], "bytes */1000");

    // If-Range mismatch -> full body
    let r = app
        .oneshot(req("GET", "/uploads/films/x/x.mp4", &[("range", "bytes=0-1"), ("if-range", "\"nope\"")]))
        .await
        .unwrap();
    assert_eq!(r.status(), StatusCode::OK);
}

#[tokio::test]
async fn conditional_and_cache_headers() {
    let (_d, app, _) = setup();
    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[])).await.unwrap();
    let etag = r.headers()[header::ETAG].to_str().unwrap().to_string();
    let lm = r.headers()[header::LAST_MODIFIED].to_str().unwrap().to_string();
    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[("if-none-match", &etag)])).await.unwrap();
    assert_eq!(r.status(), StatusCode::NOT_MODIFIED);
    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[("if-modified-since", &lm)])).await.unwrap();
    assert_eq!(r.status(), StatusCode::NOT_MODIFIED);
    // If-Range with matching etag honours the range
    let r = app
        .clone()
        .oneshot(req("GET", "/uploads/films/x/x.mp4", &[("range", "bytes=0-1"), ("if-range", &etag)]))
        .await
        .unwrap();
    assert_eq!(r.status(), StatusCode::PARTIAL_CONTENT);

    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x_000.ts", &[])).await.unwrap();
    assert_eq!(r.headers()[header::CONTENT_TYPE], "video/mp2t");
    assert_eq!(r.headers()[header::CACHE_CONTROL], "public, max-age=31536000, immutable");
    let r = app.oneshot(req("GET", "/uploads/films/x/x.m3u8", &[])).await.unwrap();
    assert_eq!(r.headers()[header::CONTENT_TYPE], "application/vnd.apple.mpegurl");
    assert_eq!(r.headers()[header::CACHE_CONTROL], "no-cache");
}

#[tokio::test]
async fn traversal_and_hidden_areas() {
    let (_d, app, _) = setup();
    for uri in ["/uploads/../Cargo.toml", "/uploads/films/%2e%2e/%2e%2e/etc/passwd", "/uploads/films/x/..%2f..%2f..%2fetc%2fpasswd"] {
        let r = app.clone().oneshot(req("GET", uri, &[])).await.unwrap();
        assert!(matches!(r.status(), StatusCode::FORBIDDEN | StatusCode::NOT_FOUND), "{uri} -> {}", r.status());
    }
    let r = app.clone().oneshot(req("GET", "/uploads/films/%2e%2e/tmp/k/chunk_0", &[])).await.unwrap();
    assert_eq!(r.status(), StatusCode::FORBIDDEN);
    let r = app.clone().oneshot(req("GET", "/uploads/tmp/k/chunk_0", &[])).await.unwrap();
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
    let r = app.clone().oneshot(req("GET", "/uploads/films/x/", &[])).await.unwrap();
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
    let r = app.oneshot(req("GET", "/uploads/films/nope.mp4", &[])).await.unwrap();
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn cors_and_health() {
    let (_d, app, _) = setup();
    let r = app
        .clone()
        .oneshot(req("OPTIONS", "/upload.php", &[("origin", "http://localhost:5173")]))
        .await
        .unwrap();
    assert_eq!(r.status(), StatusCode::NO_CONTENT);
    assert_eq!(r.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "http://localhost:5173");
    assert_eq!(r.headers()[header::ACCESS_CONTROL_ALLOW_CREDENTIALS], "true");
    assert_eq!(r.headers()[header::ACCESS_CONTROL_ALLOW_METHODS], "GET, POST, PUT, DELETE, OPTIONS");

    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[("origin", "https://a.b")])).await.unwrap();
    assert_eq!(r.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "https://a.b");
    assert!(r.headers()[header::ACCESS_CONTROL_EXPOSE_HEADERS].to_str().unwrap().contains("Content-Range"));

    let r = app.clone().oneshot(req("GET", "/uploads/films/x/x.mp4", &[])).await.unwrap();
    assert!(!r.headers().contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN));

    let r = app.oneshot(req("GET", "/healthz", &[])).await.unwrap();
    assert_eq!(r.status(), StatusCode::OK);
}
