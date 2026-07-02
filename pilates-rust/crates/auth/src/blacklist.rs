//! Blacklist de JTI no Redis.
//!
//! Quando um refresh token é usado (logout ou rotação), seu JTI é
//! adicionado à blacklist com TTL = exp - now.

use cache::keys::jwt_blacklist_key;
use cache::redis_client::RedisCache;
use anyhow::Result;

/// Adiciona JTI à blacklist com TTL = exp - now (em segundos).
pub async fn revoke(cache: &RedisCache, jti: &str, exp_epoch: i64) -> Result<()> {
    let now = chrono::Utc::now().timestamp();
    let ttl_secs = (exp_epoch - now).max(0) as u64;
    if ttl_secs == 0 {
        return Ok(()); // já expirado, sem necessidade
    }
    cache
        .raw_set_str(
            &jwt_blacklist_key(jti),
            "1",
            std::time::Duration::from_secs(ttl_secs),
        )
        .await
}

/// Verifica se o JTI está na blacklist.
pub async fn is_revoked(cache: &RedisCache, jti: &str) -> Result<bool> {
    Ok(cache.raw_get_str(&jwt_blacklist_key(jti)).await?.is_some())
}
