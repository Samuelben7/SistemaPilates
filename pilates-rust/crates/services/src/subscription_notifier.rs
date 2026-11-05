//! Notificações de assinatura + bloqueio automático.
//!
//! Jobs (deduplicados via `subscription_notification`):
//! 1. `aviso_1d`         → 1 dia antes do vencimento
//! 2. `vencimento_hoje`  → no dia
//! 3. `atrasado_1d`      → primeiro dia de atraso (dona + admin)
//! 4. `atrasado_7d`      → 7 dias após vencimento (dona + admin)
//! 5. `atrasado_15d_bloqueio` → 15 dias após vencimento: marca
//!    `subscription.status='bloqueada'` e `estudio.ativo=FALSE`.
//!
//! Roda a cada hora (chamado pelo `push_queue::run_scheduler`).

use anyhow::Result;
use chrono::Utc;
use sqlx::PgPool;
use tracing::{info, warn};

/// Constantes — fáceis de tunar.
pub const DIAS_AVISO_ANTES: i64 = 1;
pub const DIAS_APOS_VENCIMENTO_7: i64 = 7;
pub const DIAS_APOS_VENCIMENTO_15: i64 = 15;

/// Tenta inserir a notificação + envia o push. Se a UNIQUE (subscription_id,
/// tipo) dispara, já foi enviada antes — pula silenciosamente.
async fn enviar_ou_pular(
    pool: &PgPool,
    queue: &crate::push_queue::PushQueue,
    sub_id: i64,
    estudio_id: i64,
    tipo: &str,
    title: &str,
    body: &str,
) {
    // User_id que recebe: owner do estudio (dona).
    let owner: Option<i64> = sqlx::query_scalar(
        "SELECT e.owner_id FROM estudio e WHERE e.id = $1"
    )
    .bind(estudio_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();
    let Some(uid) = owner else { return; };

    // Tenta inserir na tabela de log. UNIQUE = deduplicação.
    let res = sqlx::query(
        r#"INSERT INTO subscription_notification (subscription_id, tipo) VALUES ($1, $2)"#
    )
    .bind(sub_id)
    .bind(tipo)
    .execute(pool)
    .await;

    if let Err(e) = res {
        // unique_violation (sqlx::Error::Database com code 23505) = já enviado.
        if let Some(db_err) = e.as_database_error() {
            if db_err.code().as_deref() == Some("23505") {
                return; // dedup
            }
        }
        warn!("[SUB-NOTIF] erro inserindo log de {}: {}", tipo, e);
        return;
    }

    // Marca na subscription qual foi a última notif enviada.
    let _ = sqlx::query(
        r#"UPDATE subscription SET ultima_notif_enviada = $1, ultima_notif_em = NOW() WHERE id = $2"#,
    )
    .bind(tipo)
    .bind(sub_id)
    .execute(pool)
    .await;

    // Enfileira push.
    let _ = queue.enqueue(crate::push_queue::PushJob {
        user_id: uid,
        title: title.to_string(),
        body: body.to_string(),
        data: serde_json::json!({
            "tipo": "assinatura",
            "sub_tipo": tipo,
            "subscription_id": sub_id,
            "estudio_id": estudio_id,
        }),
        attempts: 0,
    }).await;
    info!("[SUB-NOTIF] push '{}' enfileirado p/ owner uid={}", tipo, uid);
}

/// Avisa os admins da plataforma sobre atraso de uma assinatura de estúdio.
/// O admin recebe mesmo durante os 15 dias de carência.
async fn avisar_admins(
    pool: &PgPool,
    queue: &crate::push_queue::PushQueue,
    sub_id: i64,
    estudio_id: i64,
    tipo: &str,
    dias_atraso: i64,
) {
    let res = sqlx::query(
        r#"INSERT INTO subscription_notification (subscription_id, tipo) VALUES ($1, $2)"#,
    )
    .bind(sub_id)
    .bind(tipo)
    .execute(pool)
    .await;
    if let Err(e) = res {
        if let Some(db_err) = e.as_database_error() {
            if db_err.code().as_deref() == Some("23505") {
                return;
            }
        }
        warn!("[SUB-NOTIF] erro log admin {}: {}", tipo, e);
        return;
    }

    let row: Option<(String, rust_decimal::Decimal)> = sqlx::query_as(
        "SELECT e.nome, s.valor_mensal FROM estudio e JOIN subscription s ON s.estudio_id=e.id WHERE e.id=$1 AND s.id=$2",
    )
    .bind(estudio_id)
    .bind(sub_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();
    let Some((estudio_nome, valor)) = row else { return; };
    let admins: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM usuario WHERE tipo='admin' AND is_active=TRUE",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default();
    let title = if dias_atraso <= 1 {
        "Assinatura de estúdio em atraso"
    } else {
        "Estúdio inadimplente"
    };
    let body = format!(
        "{} está com a assinatura de {} atrasada há {} dia(s). Ainda há carência de 15 dias antes do bloqueio.",
        estudio_nome,
        format_brl(valor),
        dias_atraso
    );
    for uid in admins {
        let _ = queue.enqueue(crate::push_queue::PushJob {
            user_id: uid,
            title: title.to_string(),
            body: body.clone(),
            data: serde_json::json!({
                "tipo": "assinatura_admin",
                "subscription_id": sub_id,
                "estudio_id": estudio_id,
                "dias_atraso": dias_atraso,
            }),
            attempts: 0,
        }).await;
    }
    info!("[SUB-NOTIF] admins avisados sobre estúdio {} atrasado {}d", estudio_id, dias_atraso);
}

/// Bloqueia estudio: subscription.status='bloqueada' + estudio.ativo=FALSE.
async fn bloquear_estudio(pool: &PgPool, sub_id: i64, estudio_id: i64) -> Result<()> {
    sqlx::query("UPDATE subscription SET status = 'bloqueada', bloqueada_em = NOW(), atualizado_em = NOW() WHERE id = $1")
        .bind(sub_id)
        .execute(pool).await?;
    sqlx::query("UPDATE estudio SET ativo = FALSE WHERE id = $1")
        .bind(estudio_id)
        .execute(pool).await?;
    warn!("[SUB-NOTIF] estudo {} BLOQUEADO por falta de pagamento (sub {})", estudio_id, sub_id);
    Ok(())
}

fn format_brl(v: rust_decimal::Decimal) -> String {
    use std::str::FromStr;
    let s = v.round_dp(2).to_string();
    let (int, frac) = match s.split_once('.') {
        Some((a, b)) => (a.to_string(), b),
        None => (s, "00".into()),
    };
    let mut with_dots = String::new();
    for (i, c) in int.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 { with_dots.insert(0, '.'); }
        with_dots.insert(0, c);
    }
    format!("R$ {},{}", with_dots, frac)
}

/// Tick principal. Chama 4 rotinas.
pub async fn tick(pool: &PgPool, queue: &crate::push_queue::PushQueue) -> Result<()> {
    let hoje = Utc::now().date_naive();
    let limite_1d = hoje + chrono::Duration::days(DIAS_AVISO_ANTES);
    let limite_7d_atras = hoje - chrono::Duration::days(DIAS_APOS_VENCIMENTO_7);
    let limite_15d_atras = hoje - chrono::Duration::days(DIAS_APOS_VENCIMENTO_15);

    // 1) AVISO 1D ANTES
    let subs_1d: Vec<(i64, i64, rust_decimal::Decimal)> = sqlx::query_as(
        r#"SELECT s.id, s.estudio_id, s.valor_mensal
           FROM subscription s
           WHERE s.proxima_cobranca = $1
             AND s.status IN ('pendente', 'ativa', 'trial')"#,
    )
    .bind(limite_1d)
    .fetch_all(pool).await?;
    for (sub_id, estudio_id, valor) in subs_1d {
        enviar_ou_pular(
            pool, queue, sub_id, estudio_id,
            "aviso_1d",
            "💳 Sua assinatura vence amanhã",
            &format!(
                "O pagamento de {} da sua assinatura mova vence em {}. Pague em dia pra não perder o acesso.",
                format_brl(valor), limite_1d
            ),
        ).await;
    }

    // 2) VENCIMENTO HOJE
    let subs_hoje: Vec<(i64, i64, rust_decimal::Decimal)> = sqlx::query_as(
        r#"SELECT s.id, s.estudio_id, s.valor_mensal
           FROM subscription s
           WHERE s.proxima_cobranca = $1
             AND s.status IN ('pendente', 'ativa', 'trial')"#,
    )
    .bind(hoje)
    .fetch_all(pool).await?;
    for (sub_id, estudio_id, valor) in subs_hoje {
        enviar_ou_pular(
            pool, queue, sub_id, estudio_id,
            "vencimento_hoje",
            "⚠️ Sua assinatura vence hoje",
            &format!(
                "O pagamento de {} vence hoje. Pague agora pra manter o acesso.",
                format_brl(valor)
            ),
        ).await;
    }

    // 3) PRIMEIRO DIA DE ATRASO — dona + admin
    let limite_1d_atras = hoje - chrono::Duration::days(1);
    let subs_1d_atras: Vec<(i64, i64)> = sqlx::query_as(
        r#"SELECT s.id, s.estudio_id
           FROM subscription s
           WHERE s.proxima_cobranca = $1
             AND s.status IN ('pendente','ativa','trial','atrasada')"#,
    )
    .bind(limite_1d_atras)
    .fetch_all(pool).await?;
    for (sub_id, estudio_id) in subs_1d_atras {
        let _ = sqlx::query("UPDATE subscription SET status='atrasada' WHERE id=$1 AND status NOT IN ('cancelada','bloqueada')")
            .bind(sub_id).execute(pool).await;
        enviar_ou_pular(
            pool, queue, sub_id, estudio_id,
            "atrasado_1d",
            "⚠️ Assinatura atrasada",
            "Sua assinatura mova está atrasada. Regularize para evitar o bloqueio após 15 dias.",
        ).await;
        avisar_admins(pool, queue, sub_id, estudio_id, "admin_atrasado_1d", 1).await;
    }

    // 4) ATRASADO 7 DIAS
    let subs_7d: Vec<(i64, i64)> = sqlx::query_as(
        r#"SELECT s.id, s.estudio_id
           FROM subscription s
           WHERE s.proxima_cobranca = $1
             AND s.status IN ('pendente', 'ativa', 'trial', 'atrasada')"#,
    )
    .bind(limite_7d_atras)
    .fetch_all(pool).await?;
    for (sub_id, estudio_id) in subs_7d {
        // Marca como atrasada também.
        let _ = sqlx::query("UPDATE subscription SET status = 'atrasada' WHERE id = $1 AND status NOT IN ('cancelada', 'bloqueada')")
            .bind(sub_id)
            .execute(pool).await;
        enviar_ou_pular(
            pool, queue, sub_id, estudio_id,
            "atrasado_7d",
            "🚨 Sua assinatura está atrasada há 7 dias",
            "Atualize o pagamento para evitar o bloqueio. Após 15 dias, o acesso ao app é suspenso.",
        ).await;
        avisar_admins(pool, queue, sub_id, estudio_id, "admin_atrasado_7d", 7).await;
    }

    // 4) BLOQUEIO 15 DIAS (último aviso + bloqueio)
    let subs_15d: Vec<(i64, i64)> = sqlx::query_as(
        r#"SELECT s.id, s.estudio_id
           FROM subscription s
           WHERE s.proxima_cobranca = $1
             AND s.status IN ('pendente', 'ativa', 'trial', 'atrasada')"#,
    )
    .bind(limite_15d_atras)
    .fetch_all(pool).await?;
    for (sub_id, estudio_id) in subs_15d {
        enviar_ou_pular(
            pool, queue, sub_id, estudio_id,
            "atrasado_15d_bloqueio",
            "🔒 Acesso bloqueado por falta de pagamento",
            "Sua assinatura mova está atrasada há 15 dias. Regularize para reativar o acesso ao app.",
        ).await;
        avisar_admins(pool, queue, sub_id, estudio_id, "admin_atrasado_15d_bloqueio", 15).await;
        // Bloqueia o estudio.
        if let Err(e) = bloquear_estudio(pool, sub_id, estudio_id).await {
            warn!("[SUB-NOTIF] erro ao bloquear estudo {}: {}", estudio_id, e);
        }
    }

    Ok(())
}
