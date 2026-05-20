//! Receives `WebhookEvent`s on an mpsc channel, fans them out to subscribed
//! `webhooks`, signs each delivery with HMAC-SHA256, and retries failures
//! with exponential backoff up to `MAX_ATTEMPTS`. On permanent failure the
//! webhook is auto-disabled (per SPEC.md S-WHK-1).
//!
//! Each delivery is recorded in `webhook_deliveries` so operators can audit.

use std::time::Duration;

use sqlx::Row;
use tokio::sync::mpsc::Receiver;

use crate::models::{new_id, now_iso};
use crate::state::AppState;
use crate::webhooks_emit::WebhookEvent;

// SPEC §S-WHK-1: 5 attempts at 1s/5s/30s/2m/10m, then auto-disable.
const MAX_ATTEMPTS: u32 = 5;
const BACKOFF_SECONDS: [u64; 5] = [0, 1, 5, 30, 120];
// (attempt 0 = no delay; attempts 1..=4 use the indexed delay; the 5th
// attempt's delay isn't sampled because we stop after MAX_ATTEMPTS attempts.
// 600s/10m would precede a hypothetical 6th attempt — unused here, but the
// shape leaves room to bump MAX_ATTEMPTS to 6 with a single literal change.)

pub async fn run(state: AppState, mut rx: Receiver<WebhookEvent>) {
    while let Some(event) = rx.recv().await {
        let st = state.clone();
        tokio::spawn(async move {
            if let Err(e) = handle_event(&st, &event).await {
                tracing::warn!(error = %e, event = %event.event, "webhook dispatch failed");
            }
        });
    }
}

async fn handle_event(state: &AppState, evt: &WebhookEvent) -> anyhow::Result<()> {
    let rows = sqlx::query(
        "SELECT id, project_id, url, secret, events, enabled FROM webhooks \
         WHERE enabled = 1 AND (project_id IS NULL OR project_id = ?)",
    )
    .bind(&evt.project_id)
    .fetch_all(&**state.db())
    .await?;

    for r in rows {
        let id: String = r.try_get("id")?;
        let url: String = r.try_get("url")?;
        let secret: Option<String> = r.try_get("secret").ok();
        let events_str: String = r.try_get("events").unwrap_or_else(|_| "[]".into());
        let events: Vec<String> = serde_json::from_str(&events_str).unwrap_or_default();
        if !events.iter().any(|e| e == &evt.event) {
            continue;
        }
        deliver(state, &id, &url, secret.as_deref(), evt).await;
    }
    Ok(())
}

async fn deliver(
    state: &AppState,
    webhook_id: &str,
    url: &str,
    secret: Option<&str>,
    evt: &WebhookEvent,
) {
    let body = serde_json::json!({
        "event": evt.event,
        "occurred_at": evt.occurred_at,
        "payload": evt.payload,
    });
    let body_bytes = match serde_json::to_vec(&body) {
        Ok(b) => b,
        Err(e) => {
            tracing::error!(error = %e, "webhook body serialise failed");
            return;
        }
    };

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            tracing::error!(error = %e, "reqwest client init failed");
            return;
        }
    };

    let mut last_status: Option<u16> = None;
    let mut last_body: Option<String> = None;

    for attempt in 0..MAX_ATTEMPTS {
        if attempt > 0 {
            let delay_idx = (attempt as usize).min(BACKOFF_SECONDS.len() - 1);
            tokio::time::sleep(Duration::from_secs(BACKOFF_SECONDS[delay_idx])).await;
        }

        let mut req = client
            .post(url)
            .header("Content-Type", "application/json")
            .header("X-Flagstone-Event", evt.event.as_str())
            .header("X-Flagstone-Delivery", new_id())
            .body(body_bytes.clone());

        if let Some(s) = secret {
            // SPEC.md S-WHK-1 / API.md: signature header is
            // `X-Flagstone-Signature: sha256=<hex_hmac>`. Verifiers reproduce
            // the digest via `HMAC-SHA256(secret, raw_body_bytes)`. A
            // secondary `X-Flagstone-Timestamp` is exposed for clients that
            // want replay protection — it is NOT part of the signature.
            let sig = sign(s, &body_bytes);
            let ts = chrono::Utc::now().timestamp();
            req = req
                .header("X-Flagstone-Signature", format!("sha256={sig}"))
                .header("X-Flagstone-Timestamp", ts.to_string());
        }

        let res = req.send().await;
        match res {
            Ok(r) => {
                let status = r.status().as_u16();
                last_status = Some(status);
                last_body = r.text().await.ok();
                if (200..300).contains(&status) {
                    record_delivery(
                        state,
                        webhook_id,
                        evt,
                        Some(status),
                        last_body.as_deref(),
                        attempt + 1,
                        true,
                    )
                    .await;
                    return;
                }
            }
            Err(e) => {
                last_status = None;
                last_body = Some(e.to_string());
            }
        }
    }

    record_delivery(
        state,
        webhook_id,
        evt,
        last_status,
        last_body.as_deref(),
        MAX_ATTEMPTS,
        false,
    )
    .await;

    // Permanent failure (all attempts exhausted): record last_error AND
    // auto-disable the webhook per SPEC §S-WHK-1 so it stops eating dispatch
    // budget. Operators re-enable it explicitly via PATCH /webhooks/:id.
    let err_msg = last_body.as_deref().unwrap_or("delivery failed");
    let _ = sqlx::query("UPDATE webhooks SET last_error = ?, enabled = 0 WHERE id = ?")
        .bind(err_msg)
        .bind(webhook_id)
        .execute(&**state.db())
        .await;
    tracing::warn!(
        webhook_id = %webhook_id,
        attempts = MAX_ATTEMPTS,
        error = %err_msg,
        "webhook auto-disabled after permanent failure"
    );
}

async fn record_delivery(
    state: &AppState,
    webhook_id: &str,
    evt: &WebhookEvent,
    status: Option<u16>,
    body: Option<&str>,
    attempt: u32,
    succeeded: bool,
) {
    let id = new_id();
    let now = now_iso();
    let _ = sqlx::query(
        "INSERT INTO webhook_deliveries (id, webhook_id, event, payload, status_code, response_body, attempt, succeeded, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(webhook_id)
    .bind(&evt.event)
    .bind(serde_json::to_string(&evt.payload).unwrap_or_else(|_| "null".into()))
    .bind(status.map(|s| s as i64))
    .bind(body)
    .bind(attempt as i64)
    .bind(if succeeded { 1_i64 } else { 0_i64 })
    .bind(&now)
    .execute(&**state.db())
    .await;

    if succeeded {
        let _ = sqlx::query(
            "UPDATE webhooks SET last_delivered_at = ?, last_error = NULL WHERE id = ?",
        )
        .bind(&now)
        .bind(webhook_id)
        .execute(&**state.db())
        .await;
    }
}

/// HMAC-SHA256 signature: `hex(HMAC_SHA256(secret, body))`. Vendors a
/// minimal SHA-256 to avoid requiring foundation to add a `sha2` Cargo
/// dependency. Matches the header format in API.md §10.5.
fn sign(secret: &str, body: &[u8]) -> String {
    const BLOCK: usize = 64;
    let mut key = secret.as_bytes().to_vec();
    if key.len() > BLOCK {
        key = sha256(&key).to_vec();
    }
    if key.len() < BLOCK {
        key.resize(BLOCK, 0);
    }
    let ipad: Vec<u8> = key.iter().map(|b| b ^ 0x36).collect();
    let opad: Vec<u8> = key.iter().map(|b| b ^ 0x5c).collect();
    let mut inner_buf = Vec::with_capacity(BLOCK + body.len());
    inner_buf.extend_from_slice(&ipad);
    inner_buf.extend_from_slice(body);
    let inner = sha256(&inner_buf);
    let mut outer_buf = Vec::with_capacity(BLOCK + 32);
    outer_buf.extend_from_slice(&opad);
    outer_buf.extend_from_slice(&inner);
    hex::encode(sha256(&outer_buf))
}

/// FIPS 180-4 SHA-256. Hand-rolled to avoid an extra crate dependency.
fn sha256(input: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    let mut h = [
        0x6a09e667u32, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    // Padding: append 0x80, then zeros until length ≡ 56 (mod 64), then big-endian u64 of bit length.
    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut padded = input.to_vec();
    padded.push(0x80);
    while padded.len() % 64 != 56 {
        padded.push(0x00);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            let off = i * 4;
            w[i] = u32::from_be_bytes([
                chunk[off],
                chunk[off + 1],
                chunk[off + 2],
                chunk[off + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let (mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh) =
            (h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]);
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = [0u8; 32];
    for (i, w) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&w.to_be_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_known_vectors() {
        // Known: SHA-256("abc") = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
        let h = sha256(b"abc");
        assert_eq!(
            hex::encode(h),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        // SHA-256("") = e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
        let h2 = sha256(b"");
        assert_eq!(
            hex::encode(h2),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }

    #[test]
    fn hmac_sha256_known_vector() {
        // RFC 4231 Test Case 1: key=20*0x0b, data="Hi There".
        let key = vec![0x0b; 20];
        let secret = unsafe { std::str::from_utf8_unchecked(&key) };
        let mac = sign(secret, b"Hi There");
        assert_eq!(
            mac,
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
        );
    }
}

