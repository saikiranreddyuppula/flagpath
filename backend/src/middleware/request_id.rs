//! Ensure every request has an `x-request-id`. If the inbound request omits
//! it, mint a UUID v4. Echo the chosen id back on the response so clients can
//! correlate.

use std::convert::Infallible;

use axum::extract::Request;
use axum::http::HeaderValue;
use axum::middleware::Next;
use axum::response::Response;

const HEADER: &str = "x-request-id";

pub async fn layer(mut req: Request, next: Next) -> Result<Response, Infallible> {
    let id = req
        .headers()
        .get(HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

    if let Ok(hv) = HeaderValue::from_str(&id) {
        req.headers_mut().insert(HEADER, hv);
    }

    let mut res = next.run(req).await;

    if !res.headers().contains_key(HEADER) {
        if let Ok(hv) = HeaderValue::from_str(&id) {
            res.headers_mut().insert(HEADER, hv);
        }
    }
    Ok(res)
}
