//! Helpers de invalidação — wrapper sobre RedisCache::invalidate_pattern.
//!
//! Implementação concreta virá na Fase 5 (quando cache for plugado nos services).

use super::keys;
use super::redis_client::RedisCache;
use anyhow::Result;

pub async fn invalidate_dashboard(
    cache: &RedisCache,
    estudio_id: i64,
    ano: i32,
    mes: u32,
) -> Result<u64> {
    cache.delete(&keys::dashboard_key(estudio_id, ano, mes)).await
}

pub async fn invalidate_dashboard_all(
    cache: &RedisCache,
    estudio_id: i64,
) -> Result<u64> {
    cache
        .invalidate_pattern(&format!("pilates:dashboard_financeiro_{}_*", estudio_id))
        .await
}

pub async fn invalidate_estatisticas(
    cache: &RedisCache,
    estudio_id: i64,
) -> Result<u64> {
    cache
        .invalidate_pattern(&format!("pilates:estatisticas_atendimentos_{}*", estudio_id))
        .await
}

pub async fn invalidate_agenda_instrutora(
    cache: &RedisCache,
    instrutora_id: i64,
) -> Result<u64> {
    cache.delete(&keys::agenda_instrutora_key(instrutora_id)).await
}
