//! GET/HEAD /uploads/* : streaming file server with Range, ETag/Last-Modified, traversal protection.
//! No auth (Apache served /uploads publicly; see server/config.conf).

use crate::envelope::fail;
use crate::mime::mime_for_path;
use crate::AppState;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::Response;
use percent_encoding::percent_decode_str;
use std::io::SeekFrom;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

#[derive(Debug, PartialEq, Eq)]
pub enum ResolveError {
    /// traversal attempt / escapes root
    Forbidden,
    NotFound,
}

/// Map a URL-decoded relative path onto `root` (which must already be canonical). Rejects `..`,
/// NUL, hidden files, `.part` temp files, the `tmp/` chunk area and anything whose canonical form
/// leaves `root` (symlinks).
pub async fn resolve_path(root: &Path, rel: &str) -> Result<PathBuf, ResolveError> {
    if rel.contains('\0') || rel.contains('\\') {
        return Err(ResolveError::Forbidden);
    }
    let mut p = root.to_path_buf();
    let mut first = true;
    for seg in rel.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            return Err(ResolveError::Forbidden);
        }
        if seg.starts_with('.') || seg.ends_with(".part") || (first && seg == "tmp") {
            return Err(ResolveError::NotFound);
        }
        first = false;
        p.push(seg);
    }
    // defence in depth: only normal components were pushed
    if p.components().skip(root.components().count()).any(|c| !matches!(c, Component::Normal(_))) {
        return Err(ResolveError::Forbidden);
    }
    let canon = tokio::fs::canonicalize(&p).await.map_err(|_| ResolveError::NotFound)?;
    if !canon.starts_with(root) {
        return Err(ResolveError::Forbidden);
    }
    Ok(canon)
}

#[derive(Debug, PartialEq, Eq)]
pub enum RangeSpec {
    Full,
    /// inclusive byte range
    Partial(u64, u64),
    Unsatisfiable,
}

/// Parse a single `bytes=` range. Malformed or multi-range requests are ignored (full 200).
pub fn parse_range(header: Option<&str>, len: u64) -> RangeSpec {
    let Some(h) = header else { return RangeSpec::Full };
    let h = h.trim();
    if h.len() < 6 || !h[..6].eq_ignore_ascii_case("bytes=") {
        return RangeSpec::Full;
    }
    let spec = h[6..].trim();
    if spec.contains(',') {
        return RangeSpec::Full;
    }
    let Some((a, b)) = spec.split_once('-') else { return RangeSpec::Full };
    let (a, b) = (a.trim(), b.trim());
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    if a.is_empty() {
        if !digits(b) {
            return RangeSpec::Full;
        }
        let n: u64 = b.parse().unwrap_or(u64::MAX);
        if n == 0 || len == 0 {
            return RangeSpec::Unsatisfiable;
        }
        return RangeSpec::Partial(len.saturating_sub(n), len - 1);
    }
    if !digits(a) || !(b.is_empty() || digits(b)) {
        return RangeSpec::Full;
    }
    let start: u64 = a.parse().unwrap_or(u64::MAX);
    if b.is_empty() {
        return if start >= len { RangeSpec::Unsatisfiable } else { RangeSpec::Partial(start, len - 1) };
    }
    let end: u64 = b.parse().unwrap_or(u64::MAX);
    if end < start {
        return RangeSpec::Full;
    }
    if start >= len {
        return RangeSpec::Unsatisfiable;
    }
    RangeSpec::Partial(start, end.min(len - 1))
}

fn etag_matches(header_val: &str, etag: &str) -> bool {
    let strip = |s: &str| s.trim().trim_start_matches("W/").to_string();
    let mine = strip(etag);
    header_val.split(',').any(|t| {
        let t = strip(t);
        t == "*" || t == mine
    })
}

fn secs(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn cache_control(path: &Path) -> Option<&'static str> {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("ts") => Some("public, max-age=31536000, immutable"),
        Some("m3u8") => Some("no-cache"),
        _ => None,
    }
}

pub async fn handler(State(st): State<AppState>, req: Request) -> Response {
    let (method, uri, headers) = (req.method().clone(), req.uri().clone(), req.headers().clone());
    let Some(rel) = uri.path().strip_prefix("/uploads/") else {
        return fail(404, "Risorsa non trovata.");
    };
    serve(&st.root, &method, rel, &headers).await
}

pub async fn serve(root: &Path, method: &Method, raw_rel: &str, headers: &HeaderMap) -> Response {
    if method != Method::GET && method != Method::HEAD {
        let mut r = fail(405, "Metodo non consentito.");
        r.headers_mut().insert(header::ALLOW, HeaderValue::from_static("GET, HEAD, OPTIONS"));
        return r;
    }
    let Ok(rel) = percent_decode_str(raw_rel).decode_utf8() else {
        return fail(400, "Percorso non valido.");
    };
    let path = match resolve_path(root, &rel).await {
        Ok(p) => p,
        Err(ResolveError::Forbidden) => return fail(403, "Accesso negato."),
        Err(ResolveError::NotFound) => return fail(404, "File non trovato."),
    };
    let Ok(meta) = tokio::fs::metadata(&path).await else { return fail(404, "File non trovato.") };
    if !meta.is_file() {
        return fail(404, "File non trovato.");
    }
    let len = meta.len();
    let mtime = meta.modified().unwrap_or(UNIX_EPOCH);
    let nanos = mtime.duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let etag = format!("\"{len:x}-{nanos:x}\"");
    let last_modified = httpdate::fmt_http_date(mtime);

    let mut builder = Response::builder()
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ETAG, &etag)
        .header(header::LAST_MODIFIED, &last_modified)
        .header(header::CONTENT_TYPE, mime_for_path(&path));
    if let Some(cc) = cache_control(&path) {
        builder = builder.header(header::CACHE_CONTROL, cc);
    }
    let hv = |name| headers.get(name).and_then(|v| v.to_str().ok());

    // Conditional requests
    let not_modified = if let Some(inm) = hv(header::IF_NONE_MATCH) {
        etag_matches(inm, &etag)
    } else if let Some(ims) = hv(header::IF_MODIFIED_SINCE).and_then(|v| httpdate::parse_http_date(v).ok()) {
        secs(mtime) <= secs(ims)
    } else {
        false
    };
    if not_modified {
        return builder.status(StatusCode::NOT_MODIFIED).body(Body::empty()).unwrap();
    }

    // Range (+ If-Range)
    let mut range_hdr = hv(header::RANGE);
    if let Some(ir) = hv(header::IF_RANGE) {
        let ok = if ir.trim_start().starts_with('"') || ir.trim_start().starts_with("W/") {
            !ir.trim_start().starts_with("W/") && ir.trim() == etag
        } else {
            httpdate::parse_http_date(ir).map(|d| secs(d) == secs(mtime)).unwrap_or(false)
        };
        if !ok {
            range_hdr = None;
        }
    }
    let (status, start, count) = match parse_range(range_hdr, len) {
        RangeSpec::Full => (StatusCode::OK, 0, len),
        RangeSpec::Partial(s, e) => {
            builder = builder.header(header::CONTENT_RANGE, format!("bytes {s}-{e}/{len}"));
            (StatusCode::PARTIAL_CONTENT, s, e - s + 1)
        }
        RangeSpec::Unsatisfiable => {
            return builder
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{len}"))
                .header(header::CONTENT_LENGTH, 0)
                .body(Body::empty())
                .unwrap();
        }
    };
    builder = builder.status(status).header(header::CONTENT_LENGTH, count);

    if method == Method::HEAD {
        return builder.body(Body::empty()).unwrap();
    }
    let mut file = match tokio::fs::File::open(&path).await {
        Ok(f) => f,
        Err(_) => return fail(404, "File non trovato."),
    };
    if start > 0 && file.seek(SeekFrom::Start(start)).await.is_err() {
        return fail(500, "Errore di lettura del file.");
    }
    let stream = ReaderStream::with_capacity(file.take(count), 256 * 1024);
    builder.body(Body::from_stream(stream)).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        assert_eq!(parse_range(None, 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=0-9"), 100), RangeSpec::Partial(0, 9));
        assert_eq!(parse_range(Some("bytes=90-"), 100), RangeSpec::Partial(90, 99));
        assert_eq!(parse_range(Some("bytes=-10"), 100), RangeSpec::Partial(90, 99));
        assert_eq!(parse_range(Some("bytes=-500"), 100), RangeSpec::Partial(0, 99));
        assert_eq!(parse_range(Some("bytes=50-5000"), 100), RangeSpec::Partial(50, 99));
        assert_eq!(parse_range(Some("bytes=100-"), 100), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("bytes=200-300"), 100), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("bytes=-0"), 100), RangeSpec::Unsatisfiable);
        assert_eq!(parse_range(Some("bytes=9-3"), 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=0-1,5-6"), 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("items=0-1"), 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=abc"), 100), RangeSpec::Full);
        assert_eq!(parse_range(Some("bytes=0-"), 0), RangeSpec::Unsatisfiable);
    }

    #[tokio::test]
    async fn traversal_rejected() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        std::fs::create_dir_all(root.join("films")).unwrap();
        std::fs::write(root.join("films/a.mp4"), b"x").unwrap();
        std::fs::create_dir_all(root.join("tmp")).unwrap();
        std::fs::write(root.join("tmp/chunk_0"), b"x").unwrap();
        assert!(resolve_path(&root, "films/a.mp4").await.is_ok());
        assert_eq!(resolve_path(&root, "../etc/passwd").await, Err(ResolveError::Forbidden));
        assert_eq!(resolve_path(&root, "films/../../x").await, Err(ResolveError::Forbidden));
        assert_eq!(resolve_path(&root, "films/a.mp4\0").await, Err(ResolveError::Forbidden));
        assert_eq!(resolve_path(&root, "tmp/chunk_0").await, Err(ResolveError::NotFound));
        assert_eq!(resolve_path(&root, "films/missing").await, Err(ResolveError::NotFound));
        // symlink escape
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("s"), b"secret").unwrap();
        std::os::unix::fs::symlink(outside.path(), root.join("films/link")).unwrap();
        assert_eq!(resolve_path(&root, "films/link/s").await, Err(ResolveError::Forbidden));
    }
}
