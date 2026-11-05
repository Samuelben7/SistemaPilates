//! Credenciais Asaas — armazenamento CRIPTOGRAFADO (AES-256-GCM).
//!
//! Chave: `ASAAS_ENCRYPTION_KEY` (env, **32 bytes em hex**, 64 chars).
//!   Exemplo de geração: `openssl rand -hex 32`.
//!   Se não estiver setada, **falha fechado** (nenhuma credencial pode ser
//!   descriptografada).
//!
//! Formato guardado: `nonce (12B) || ciphertext || tag (16B)`, tudo em base64.
//!
//! Helpers públicos:
//!   - `encrypt_api_key(plain)` → `(api_key_criptografada, nonce_b64)`
//!   - `decrypt_api_key(criptografada, nonce_b64)` → plain
//!   - `lookup_for_admin(pool, cache)` → Option<(api_key_plain, ambiente)>
//!   - `lookup_for_estudio(pool, cache, estudio_id)` → idem

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Key, Nonce,
};
use anyhow::{anyhow, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use cache::redis_client::RedisCache;
use sqlx::PgPool;
use std::time::Duration;
use zeroize::Zeroize;

fn master_key() -> Result<[u8; 32]> {
    let raw = std::env::var("ASAAS_ENCRYPTION_KEY")
        .map_err(|_| anyhow!("ASAAS_ENCRYPTION_KEY não definida no .env (32 bytes hex ou base64)"))?;
    let raw = raw.trim();
    let bytes: Vec<u8> = if raw.len() == 64 && raw.chars().all(|c| c.is_ascii_hexdigit()) {
        (0..raw.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&raw[i..i + 2], 16))
            .collect::<Result<Vec<_>, _>>()
            .context("falha ao decodificar hex")?
    } else {
        B64.decode(raw)
            .context("ASAAS_ENCRYPTION_KEY inválida (espera 32 bytes hex=64chars ou base44)")?
    };
    if bytes.len() != 32 {
        return Err(anyhow!(
            "ASAAS_ENCRYPTION_KEY deve ter 32 bytes (atual: {})",
            bytes.len()
        ));
    }
    let mut k = [0u8; 32];
    k.copy_from_slice(&bytes);
    Ok(k)
}

pub fn encrypt_api_key(plain: &str) -> Result<(String, String)> {
    let mut key_bytes = master_key()?;
    let key = Key::<Aes256Gcm>::from_slice(&key_bytes);
    let cipher = Aes256Gcm::new(key);
    key_bytes.zeroize();

    use rand::RngCore;
    let mut rng = rand::thread_rng();
    let mut nonce_bytes = [0u8; 12];
    rng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plain.as_bytes())
        .map_err(|e| anyhow!("falha ao cifrar: {e}"))?;

    Ok((B64.encode(ciphertext), B64.encode(nonce_bytes)))
}

pub fn decrypt_api_key(criptografada: &str, nonce_b64: &str) -> Result<String> {
    let mut key_bytes = master_key()?;
    let key = Key::<Aes256Gcm>::from_slice(&key_bytes);
    let cipher = Aes256Gcm::new(key);
    key_bytes.zeroize();

    let ciphertext = B64.decode(criptografada).context("ciphertext base64 inválido")?;
    let nonce_bytes = B64.decode(nonce_b64).context("nonce base64 inválido")?;
    if nonce_bytes.len() != 12 {
        return Err(anyhow!("nonce deve ter 12 bytes"));
    }
    let nonce = Nonce::from_slice(&nonce_bytes);

    let plain_bytes = cipher
        .decrypt(nonce, ciphertext.as_ref())
        .map_err(|_| anyhow!("falha ao decifrar (chave errada ou ciphertext corrompido)"))?;
    let s = String::from_utf8(plain_bytes).context("api_key descriptografada não é UTF-8")?;
    Ok(s)
}

/// Gera uma chave nova (32 bytes hex) — útil pra seed inicial.
pub fn generate_key_hex() -> String {
    use rand::RngCore;
    let mut rng = rand::thread_rng();
    let mut b = [0u8; 32];
    rng.fill_bytes(&mut b);
    let mut s = String::with_capacity(64);
    for byte in b {
        s.push_str(&format!("{:02x}", byte));
    }
    s
}

// =============================================================================
// LOOKUP COM CACHE REDIS
// =============================================================================

/// Retorna `(api_key_plain, ambiente, sandbox?)` da credencial admin
/// (cache Redis 1h). None se não cadastrada.
pub async fn lookup_for_admin(
    pool: &PgPool,
    cache: &RedisCache,
) -> Result<Option<(String, String, bool)>> {
    let key = "asaas:creds:admin";
    if let Ok(Some(s)) = cache.raw_get_str(key).await {
        if let Some(parsed) = parse_cred_string(&s) {
            return Ok(Some(parsed));
        }
    }
    let row: Option<(String, String, bool)> = sqlx::query_as(
        "SELECT api_key_criptografada, nonce_b64, (ambiente = 'sandbox')
         FROM asaas_credential WHERE escopo = 'admin' AND ativo = TRUE"
    )
    .fetch_optional(pool).await?;
    let Some((cript, nonce, sandbox)) = row else { return Ok(None); };
    let plain = decrypt_api_key(&cript, &nonce)?;
    let _ = cache
        .raw_set_str(key, &format!("{plain}|{}|{}", if sandbox { "sandbox" } else { "production" }, if sandbox { "1" } else { "0" }), Duration::from_secs(3600))
        .await;
    Ok(Some((plain, if sandbox { "sandbox".to_string() } else { "production".to_string() }, sandbox)))
}

/// Retorna `(api_key_plain, ambiente, sandbox?)` da credencial do estúdio
/// (cache Redis 1h). None se não cadastrada.
pub async fn lookup_for_estudio(
    pool: &PgPool,
    cache: &RedisCache,
    estudio_id: i64,
) -> Result<Option<(String, String, bool)>> {
    let key = format!("asaas:creds:estudio:{}", estudio_id);
    if let Ok(Some(s)) = cache.raw_get_str(&key).await {
        if let Some(parsed) = parse_cred_string(&s) {
            return Ok(Some(parsed));
        }
    }
    let row: Option<(String, String, bool)> = sqlx::query_as(
        "SELECT api_key_criptografada, nonce_b64, (ambiente = 'sandbox')
         FROM asaas_credential WHERE escopo = 'estudio' AND estudio_id = $1 AND ativo = TRUE"
    )
    .bind(estudio_id)
    .fetch_optional(pool).await?;
    let Some((cript, nonce, sandbox)) = row else { return Ok(None); };
    let plain = decrypt_api_key(&cript, &nonce)?;
    let _ = cache
        .raw_set_str(&key, &format!("{plain}|{}|{}", if sandbox { "sandbox" } else { "production" }, if sandbox { "1" } else { "0" }), Duration::from_secs(3600))
        .await;
    Ok(Some((plain, if sandbox { "sandbox".to_string() } else { "production".to_string() }, sandbox)))
}

/// Invalida o cache (chamado após PUT/DELETE da credencial).
pub async fn invalidate_admin(cache: &RedisCache) {
    let _ = cache.delete("asaas:creds:admin").await;
}
pub async fn invalidate_estudio(cache: &RedisCache, estudio_id: i64) {
    let _ = cache.delete(&format!("asaas:creds:estudio:{}", estudio_id)).await;
}

fn parse_cred_string(s: &str) -> Option<(String, String, bool)> {
    let mut parts = s.splitn(3, '|');
    let key = parts.next()?.to_string();
    let amb = parts.next()?.to_string();
    let sandbox = parts.next()? == "1";
    Some((key, amb, sandbox))
}
