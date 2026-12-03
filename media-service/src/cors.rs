//! CORS exactly like server/config.conf (Apache): echo Origin matching ^https?://(.+)$,
//! credentials true, fixed methods/headers; OPTIONS -> 204. Expose-Headers added for Range playback.

use axum::extract::Request;
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::Next;
use axum::response::Response;

pub fn origin_allowed(origin: &str) -> bool {
    (origin.strip_prefix("http://").is_some_and(|r| !r.is_empty()))
        || (origin.strip_prefix("https://").is_some_and(|r| !r.is_empty()))
}

pub fn apply(headers: &mut HeaderMap, origin: Option<HeaderValue>) {
    if let Some(o) = origin {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, o);
    }
    headers.insert(header::ACCESS_CONTROL_ALLOW_CREDENTIALS, HeaderValue::from_static("true"));
    headers.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, POST, PUT, DELETE, OPTIONS"));
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Origin, X-Requested-With, Content-Type, Accept, Authorization"),
    );
    headers.insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static("Content-Range, Accept-Ranges, Content-Length"),
    );
    headers.append(header::VARY, HeaderValue::from_static("Origin"));
}

pub async fn middleware(req: Request, next: Next) -> Response {
    let origin = req
        .headers()
        .get(header::ORIGIN)
        .filter(|v| v.to_str().map(origin_allowed).unwrap_or(false))
        .cloned();
    let is_options = req.method() == Method::OPTIONS;
    let mut resp = if is_options {
        let mut r = Response::new(axum::body::Body::empty());
        *r.status_mut() = StatusCode::NO_CONTENT;
        r
    } else {
        next.run(req).await
    };
    apply(resp.headers_mut(), origin);
    resp
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn origin_rule() {
        assert!(origin_allowed("http://localhost:5173"));
        assert!(origin_allowed("https://x.org"));
        assert!(!origin_allowed("null"));
        assert!(!origin_allowed("http://"));
        assert!(!origin_allowed("ftp://x"));
    }
}
