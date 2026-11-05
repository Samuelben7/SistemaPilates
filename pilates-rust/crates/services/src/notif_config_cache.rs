//! Cache Redis das configurações de notificação por estúdio.
//!
//! Chave: `notif:cfg:{estudio_id}` (string JSON, TTL 60s).
//! Falha no Redis é silenciosa (cai no banco). Toggle entra em vigor em
//! até 60s sem invalidar manualmente.

use anyhow::Result;
use cache::redis_client::RedisCache;
use serde::{Deserialize, Serialize};
use std::time::Duration;

const TTL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotifCfg {
    pub aluno_faltou: bool,
    pub aluno_marcou_ausencia: bool,
    pub reposicao_agendada: bool,
    pub plano_vencendo: bool,
    pub aula_finalizada: bool,
    pub aniversariantes: bool,
    #[serde(default = "default_true")]
    pub substituicao: bool,
}

fn default_true() -> bool {
    true
}

impl NotifCfg {
    pub fn all_on() -> Self {
        Self {
            aluno_faltou: true,
            aluno_marcou_ausencia: true,
            reposicao_agendada: true,
            plano_vencendo: true,
            aula_finalizada: true,
            aniversariantes: true,
            substituicao: true,
        }
    }
}

fn key(estudio_id: i64) -> String {
    format!("notif:cfg:{}", estudio_id)
}

/// Lê do Redis; se não tiver, busca no banco e popula.
pub async fn get(cache: &RedisCache, pool: &sqlx::PgPool, estudio_id: i64) -> Result<NotifCfg> {
    if let Ok(Some(c)) = cache.get::<NotifCfg>(&key(estudio_id)).await {
        return Ok(c);
    }
    // Cache miss: busca no banco.
    let row: Option<(
        bool,
        bool,
        bool,
        bool,
        bool,
        bool,
        bool,
    )> = sqlx::query_as(
        r#"SELECT notif_aluno_faltou, notif_aluno_marcou_ausencia,
                  notif_reposicao_agendada, notif_plano_vencendo,
                  notif_aula_finalizada, notif_aniversariantes,
                  notif_substituicao
           FROM estudio WHERE id = $1"#,
    )
    .bind(estudio_id)
    .fetch_optional(pool)
    .await?;
    let cfg = match row {
        Some((a, b, c, d, e, f, g)) => NotifCfg {
            aluno_faltou: a,
            aluno_marcou_ausencia: b,
            reposicao_agendada: c,
            plano_vencendo: d,
            aula_finalizada: e,
            aniversariantes: f,
            substituicao: g,
        },
        None => NotifCfg::all_on(),
    };
    // Best-effort: popula o cache.
    let _ = cache.set(&key(estudio_id), &cfg, TTL).await;
    Ok(cfg)
}

/// Invalida a entrada (chamar no PATCH pra toggle entrar em vigor imediato).
pub async fn invalidate(cache: &RedisCache, estudio_id: i64) -> Result<()> {
    cache.delete(&key(estudio_id)).await?;
    Ok(())
}
