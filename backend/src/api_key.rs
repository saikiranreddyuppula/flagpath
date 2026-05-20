//! Generation and verification helpers for `flg_*` API keys.
//!
//! Format: `<prefix><base32(24 random bytes)>` where prefix is one of
//! `flg_sk_`, `flg_ck_`, `flg_dk_`. The full key is hashed with Argon2; only
//! the prefix and last four chars are stored alongside the hash so the UI can
//! show a human-recognisable suffix without keeping the plaintext.

use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rand::RngCore;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApiKeyKind {
    Server,
    Client,
    Sdk,
}

impl ApiKeyKind {
    pub fn prefix(self) -> &'static str {
        match self {
            ApiKeyKind::Server => SERVER_PREFIX,
            ApiKeyKind::Client => CLIENT_PREFIX,
            ApiKeyKind::Sdk => SDK_PREFIX,
        }
    }
    pub fn as_str(self) -> &'static str {
        match self {
            ApiKeyKind::Server => "server",
            ApiKeyKind::Client => "client",
            ApiKeyKind::Sdk => "sdk",
        }
    }
}

pub const SERVER_PREFIX: &str = "flg_sk_";
pub const CLIENT_PREFIX: &str = "flg_ck_";
pub const SDK_PREFIX: &str = "flg_dk_";

pub fn parse_kind(full: &str) -> Option<ApiKeyKind> {
    if full.starts_with(SERVER_PREFIX) {
        Some(ApiKeyKind::Server)
    } else if full.starts_with(CLIENT_PREFIX) {
        Some(ApiKeyKind::Client)
    } else if full.starts_with(SDK_PREFIX) {
        Some(ApiKeyKind::Sdk)
    } else {
        None
    }
}

#[derive(Debug, Clone)]
pub struct GeneratedKey {
    pub full: String,
    pub prefix: String,
    pub last4: String,
    pub hash: String,
}

pub fn generate(kind: ApiKeyKind) -> GeneratedKey {
    let mut buf = [0u8; 24];
    rand::thread_rng().fill_bytes(&mut buf);
    let body = base32_encode(&buf);
    let full = format!("{}{}", kind.prefix(), body);
    let last4 = full[full.len().saturating_sub(4)..].to_string();
    let hash = hash_full(&full);
    GeneratedKey {
        full,
        prefix: kind.prefix().to_string(),
        last4,
        hash,
    }
}

pub fn verify(full: &str, hash: &str) -> bool {
    let parsed = match PasswordHash::new(hash) {
        Ok(p) => p,
        Err(_) => return false,
    };
    Argon2::default()
        .verify_password(full.as_bytes(), &parsed)
        .is_ok()
}

fn hash_full(full: &str) -> String {
    let mut salt_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt_bytes);
    let salt = match SaltString::encode_b64(&salt_bytes) {
        Ok(s) => s,
        Err(_) => return String::new(),
    };
    Argon2::default()
        .hash_password(full.as_bytes(), &salt)
        .map(|h| h.to_string())
        .unwrap_or_default()
}

/// RFC 4648 base32 (lowercase, no padding) using the alphabet documented in
/// `docs/DECISIONS.md`. Hand-rolled to avoid an extra crate.
fn base32_encode(bytes: &[u8]) -> String {
    const ALPH: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";
    let mut out = String::with_capacity((bytes.len() * 8 + 4) / 5);
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;
    for &b in bytes {
        buffer = (buffer << 8) | (b as u32);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            let idx = ((buffer >> bits) & 0x1f) as usize;
            out.push(ALPH[idx] as char);
        }
    }
    if bits > 0 {
        let idx = ((buffer << (5 - bits)) & 0x1f) as usize;
        out.push(ALPH[idx] as char);
    }
    out
}
