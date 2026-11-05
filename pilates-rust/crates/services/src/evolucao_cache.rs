//! Cache do prontuário de evolução.
//!
//! Modelo: cache-aside com versionamento por estúdio.
//!
//! - Versão do estúdio: chave `evolucao:ver:estudio:{id}` (INCR atômico). Toda
//!   escrita (create/update/delete) BUMPA a versão — isso torna todas as chaves
//!   antigas de cache desse estúdio instantaneamente inúteis (o `v` na chave
//!   mudou, então o GET bate numa chave nova → cache miss → repopula). Sem
//!   race condition, sem precisar varrer chaves.
//! - Chave do prontuário: `evolucao:cache:v{VER}:aluno:{aluno_id}`.
//! - TTL de 24h — caso raro de bypass da invalidação, expira sozinho.
//!
//! Falha no Redis (down, timeout) é silenciosa: o sistema cai no caminho
//! normal do banco. Cache é otimização, não fonte de verdade.

use anyhow::Result;
use cache::redis_client::RedisCache;
use std::time::Duration;

const TTL: Duration = Duration::from_secs(86_400); // 24h

fn ver_key(estudio_id: i64) -> String {
    format!("evolucao:ver:estudio:{}", estudio_id)
}

fn cache_key(ver: i64, aluno_id: i64) -> String {
    format!("evolucao:cache:v{}:aluno:{}", ver, aluno_id)
}

/// Tenta ler o cache do prontuário. Retorna:
/// - `Ok(Some(json))` em cache hit (dados + chave da versão).
/// - `Ok(None)` em cache miss (a chave não existe ou a versão rolou).
/// - `Err(_)` em erro do Redis (o caller cai no banco).
pub async fn get_prontuario(
    cache: &RedisCache,
    estudio_id: i64,
    aluno_id: i64,
) -> Result<Option<serde_json::Value>> {
    // Primeiro pega a versão atual. Se não existe, INCR cria como 0 — mas isso
    // POLLUIRIA o contador. Melhor: GET puro; se não existe, é um cache miss
    // verdadeiro (nunca houve nenhuma escrita → não tem nada pra cachear).
    let ver: Option<i64> = cache
        .raw_get_str(&ver_key(estudio_id))
        .await
        .ok()
        .flatten()
        .and_then(|s| s.parse().ok());
    let Some(ver) = ver else {
        return Ok(None);
    };
    let json: Option<serde_json::Value> = cache
        .get(&cache_key(ver, aluno_id))
        .await
        .unwrap_or(None);
    Ok(json)
}

/// Salva o prontuário recém-baixado do banco. Usa a versão atual.
pub async fn set_prontuario(
    cache: &RedisCache,
    estudio_id: i64,
    aluno_id: i64,
    data: &serde_json::Value,
) -> Result<()> {
    let ver: Option<i64> = cache
        .raw_get_str(&ver_key(estudio_id))
        .await
        .ok()
        .flatten()
        .and_then(|s| s.parse().ok());
    let ver = ver.unwrap_or(0);
    cache
        .set(&cache_key(ver, aluno_id), data, TTL)
        .await?;
    Ok(())
}

/// BUMPA a versão do estúdio. Chamado em create/update/delete.
/// Operação atômica (INCR) — seguro em concorrência.
pub async fn invalidate_estudio(cache: &RedisCache, estudio_id: i64) -> Result<()> {
    let _ = cache.incr(&ver_key(estudio_id)).await?;
    Ok(())
}

