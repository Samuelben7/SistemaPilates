//! Redis client async wrapper.
//!
//! Substitui `django_redis.cache.RedisCache` + helpers do `app/cache.py`.
//! Conexão via `redis::aio::ConnectionManager` (auto-reconnect) ou deadpool.

use anyhow::Context;
use redis::AsyncCommands;
use serde::{de::DeserializeOwned, Serialize};
use std::time::Duration;

#[derive(Clone)]
pub struct RedisCache {
    conn: redis::aio::ConnectionManager,
}

impl RedisCache {
    /// Conecta com auto-reconnect.
    pub async fn connect(redis_url: &str) -> anyhow::Result<Self> {
        let client = redis::Client::open(redis_url).context("URL Redis inválida")?;
        let conn = redis::aio::ConnectionManager::new(client)
            .await
            .context("falha ao conectar no Redis")?;
        Ok(Self { conn })
    }

    /// Get JSON-deserialized value.
    pub async fn get<T: DeserializeOwned>(&self, key: &str) -> anyhow::Result<Option<T>> {
        let mut conn = self.conn.clone();
        let v: Option<String> = conn.get(key).await.context("erro no GET")?;
        match v {
            Some(s) => Ok(Some(
                serde_json::from_str(&s).context("erro ao deserializar valor do cache")?,
            )),
            None => Ok(None),
        }
    }

    /// Set JSON-serialized value com TTL em segundos.
    pub async fn set<T: Serialize + ?Sized>(
        &self,
        key: &str,
        value: &T,
        ttl: Duration,
    ) -> anyhow::Result<()> {
        let mut conn = self.conn.clone();
        let s = serde_json::to_string(value).context("erro ao serializar para cache")?;
        let ttl_secs = ttl.as_secs() as u64;
        let _: () = conn
            .set_ex(key, s, ttl_secs)
            .await
            .context("erro no SET EX")?;
        Ok(())
    }

    /// Delete uma chave.
    pub async fn delete(&self, key: &str) -> anyhow::Result<u64> {
        let mut conn = self.conn.clone();
        let n: u64 = conn.del(key).await.context("erro no DEL")?;
        Ok(n)
    }

    /// Deleta todas as chaves que casam com pattern (usa SCAN, não KEYS, em prod).
    /// `pattern` é um glob (ex: `"agenda_instrutora_*"`).
    pub async fn invalidate_pattern(&self, pattern: &str) -> anyhow::Result<u64> {
        // Coleta todas as chaves primeiro (consome o cursor antes de tentar deletar).
        let mut conn = self.conn.clone();
        let mut iter = redis::cmd("SCAN")
            .cursor_arg(0)
            .arg("MATCH")
            .arg(pattern)
            .clone()
            .iter_async::<String>(&mut conn)
            .await
            .context("erro no SCAN")?;
        let mut all_keys: Vec<String> = Vec::new();
        while let Some(k) = futures::StreamExt::next(&mut iter).await {
            all_keys.push(k);
        }
        drop(iter);

        // Agora deleta (em batches de 100) sem conflito de borrow.
        let mut count = 0u64;
        let mut conn = self.conn.clone();
        for batch in all_keys.chunks(100) {
            let n: u64 = conn.del(batch).await.context("erro no DEL em batch")?;
            count += n;
        }
        Ok(count)
    }

    /// Health check (PING).
    pub async fn ping(&self) -> anyhow::Result<()> {
        let mut conn = self.conn.clone();
        let _: String = redis::cmd("PING")
            .query_async(&mut conn)
            .await
            .context("erro no PING")?;
        Ok(())
    }

    /// Set string cru com TTL (para JWT blacklist, etc).
    pub async fn raw_set_str(
        &self,
        key: &str,
        value: &str,
        ttl: Duration,
    ) -> anyhow::Result<()> {
        let mut conn = self.conn.clone();
        let _: () = conn
            .set_ex(key, value, ttl.as_secs())
            .await
            .context("erro no raw_set_str")?;
        Ok(())
    }

    /// Get string cru.
    pub async fn raw_get_str(&self, key: &str) -> anyhow::Result<Option<String>> {
        let mut conn = self.conn.clone();
        let v: Option<String> = conn.get(key).await.context("erro no raw_get_str")?;
        Ok(v)
    }

    /// Incrementa contador e devolve o novo valor. Se a chave não existe,
    /// é criada como 0 antes do INCR (atomicamente).
    pub async fn incr(&self, key: &str) -> anyhow::Result<i64> {
        let mut conn = self.conn.clone();
        let n: i64 = redis::cmd("INCR")
            .arg(key)
            .query_async(&mut conn)
            .await
            .context("erro no INCR")?;
        Ok(n)
    }
}
