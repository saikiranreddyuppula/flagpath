//! Top-level API error type. Every handler returns
//! `Result<T, ApiError>` and the `IntoResponse` impl renders the canonical
//! `{ "error": { "code", "message", "details" } }` envelope from `docs/API.md`.

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{json, Value};

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: String,
    pub message: Option<String>,
    pub details: Option<Value>,
}

pub type Result<T> = std::result::Result<T, ApiError>;

impl ApiError {
    pub fn new(status: StatusCode, code: impl Into<String>) -> Self {
        Self {
            status,
            code: code.into(),
            message: None,
            details: None,
        }
    }

    pub fn with_status(status: StatusCode, code: impl Into<String>) -> Self {
        Self::new(status, code)
    }

    pub fn with_status_code(code: impl Into<String>, status: StatusCode) -> Self {
        Self::new(status, code)
    }

    pub fn with_message(mut self, msg: impl Into<String>) -> Self {
        self.message = Some(msg.into());
        self
    }

    pub fn with_details(mut self, details: Value) -> Self {
        self.details = Some(details);
        self
    }

    pub fn unauthenticated() -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "unauthenticated")
    }

    pub fn forbidden() -> Self {
        Self::new(StatusCode::FORBIDDEN, "forbidden")
    }

    pub fn not_found() -> Self {
        Self::new(StatusCode::NOT_FOUND, "not_found")
    }

    pub fn invalid_credentials() -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "invalid_credentials")
    }

    pub fn conflict(code: impl Into<String>) -> Self {
        Self::new(StatusCode::CONFLICT, code)
    }

    pub fn conflict_with_details(code: impl Into<String>, details: Value) -> Self {
        Self::new(StatusCode::CONFLICT, code).with_details(details)
    }

    pub fn validation(code: impl Into<String>) -> Self {
        Self::new(StatusCode::UNPROCESSABLE_ENTITY, code)
    }

    pub fn validation_with_details(code: impl Into<String>, details: Value) -> Self {
        Self::new(StatusCode::UNPROCESSABLE_ENTITY, code).with_details(details)
    }

    pub fn validation_with_details_and_code(
        code: impl Into<String>,
        details: Value,
        status: StatusCode,
    ) -> Self {
        Self::new(status, code).with_details(details)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, "internal")
            .with_message(message.into())
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "bad_request").with_message(message.into())
    }

    pub fn forbidden_permission(required: &str, granted: &[String]) -> Self {
        Self::new(StatusCode::FORBIDDEN, "forbidden_permission")
            .with_message(format!("missing permission `{required}`"))
            .with_details(json!({ "required": required, "granted": granted }))
    }

    pub fn role_protected() -> Self {
        Self::new(StatusCode::CONFLICT, "role_protected")
            .with_message("system roles cannot be edited or deleted")
    }

    pub fn role_in_use(member_count: i64) -> Self {
        Self::new(StatusCode::CONFLICT, "role_in_use")
            .with_message("role still has members")
            .with_details(json!({ "members": member_count }))
    }

    pub fn user_inactive() -> Self {
        Self::new(StatusCode::FORBIDDEN, "user_inactive")
            .with_message("user account is deactivated")
    }

    pub fn scope_required(required: &str, granted: &[String]) -> Self {
        Self::new(StatusCode::FORBIDDEN, "scope_required")
            .with_message(format!("missing scope `{required}`"))
            .with_details(json!({ "required": required, "granted": granted }))
    }

    pub fn method_not_allowed(message: impl Into<String>) -> Self {
        Self::new(StatusCode::METHOD_NOT_ALLOWED, "method_not_allowed")
            .with_message(message.into())
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{} {} ({})",
            self.status.as_u16(),
            self.code,
            self.message.as_deref().unwrap_or("")
        )
    }
}

impl std::error::Error for ApiError {}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = json!({
            "error": {
                "code": self.code,
                "message": self.message.unwrap_or_else(|| default_message(self.status)),
                "details": self.details.unwrap_or(Value::Null),
            }
        });
        (self.status, Json(body)).into_response()
    }
}

fn default_message(s: StatusCode) -> String {
    s.canonical_reason().unwrap_or("error").to_string()
}

impl From<sqlx::Error> for ApiError {
    fn from(e: sqlx::Error) -> Self {
        match e {
            sqlx::Error::RowNotFound => ApiError::not_found(),
            other => {
                tracing::error!(error = %other, "sqlx error");
                ApiError::internal(other.to_string())
            }
        }
    }
}

impl From<anyhow::Error> for ApiError {
    fn from(e: anyhow::Error) -> Self {
        tracing::error!(error = %e, "anyhow error");
        ApiError::internal(e.to_string())
    }
}

impl From<serde_json::Error> for ApiError {
    fn from(e: serde_json::Error) -> Self {
        ApiError::bad_request(format!("invalid json: {e}"))
    }
}
