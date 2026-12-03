//! JSON envelope identical to server/shared/response.php: {success,message,data,errors,meta}.

use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{json, Value};

pub fn respond(code: u16, success: bool, message: &str, data: Option<Value>, errors: Option<Vec<String>>) -> Response {
    let body = json!({
        "success": success,
        "message": message,
        "data": data,
        "errors": errors,
        "meta": Value::Null,
    });
    (
        StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
        [(header::CONTENT_TYPE, "application/json; charset=utf-8")],
        body.to_string(),
    )
        .into_response()
}

pub fn fail(code: u16, message: &str) -> Response {
    respond(code, false, message, None, None)
}

pub fn fail_with(code: u16, message: &str, errors: Vec<String>) -> Response {
    respond(code, false, message, None, Some(errors))
}

pub fn ok(code: u16, message: &str, data: Option<Value>) -> Response {
    respond(code, true, message, data, None)
}
