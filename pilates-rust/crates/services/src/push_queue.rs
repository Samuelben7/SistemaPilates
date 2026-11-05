//! Fila de push notifications no Redis (List) + consumidor + agendador.
//!
//! - `enqueue`: LPUSH de um `PushJob` na fila.
//! - `run_consumer`: RPOP em loop → envia via `push_service` (retry até 3x).
//! - `run_scheduler`: tick horário → matrículas vencendo (7 dias / hoje) → dona + aluno,
//!   com dedup no Redis (INCR+EXPIRE) pra não reenviar.

use anyhow::Result;
use cache::redis_client::RedisCache;
use chrono::Datelike;
use redis::aio::ConnectionManager;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::PgPool;
use std::time::Duration;

const QUEUE_KEY: &str = "push:queue";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushJob {
    pub user_id: i64,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub data: serde_json::Value,
    #[serde(default)]
    pub attempts: u32,
}

#[derive(Clone)]
pub struct PushQueue {
    conn: ConnectionManager,
    /// Cache Redis (reusado do `AppState`) para ler `notif:cfg:{estudio_id}`
    /// no scheduler de vencimentos. Cloneable, sem custo de conexão.
    cache: RedisCache,
}

impl PushQueue {
    pub async fn connect(redis_url: &str, cache: RedisCache) -> Result<Self> {
        let client = redis::Client::open(redis_url)?;
        let conn = ConnectionManager::new(client).await?;
        Ok(Self { conn, cache })
    }

    /// Enfileira um job (não bloqueia o handler).
    pub async fn enqueue(&self, job: PushJob) -> Result<()> {
        let mut conn = self.conn.clone();
        let payload = serde_json::to_string(&job)?;
        redis::cmd("LPUSH")
            .arg(QUEUE_KEY)
            .arg(payload)
            .query_async::<()>(&mut conn)
            .await?;
        Ok(())
    }

    /// Dedup: retorna true na PRIMEIRA vez que `key` é visto (INCR==1), com TTL.
    async fn first_time(&self, key: &str, ttl_secs: i64) -> bool {
        let mut conn = self.conn.clone();
        let n: i64 = redis::cmd("INCR")
            .arg(key)
            .query_async(&mut conn)
            .await
            .unwrap_or(0);
        if n == 1 {
            let _ = redis::cmd("EXPIRE")
                .arg(key)
                .arg(ttl_secs)
                .query_async::<i64>(&mut conn)
                .await;
            true
        } else {
            false
        }
    }

    /// Enfileira uma única vez. Se o Redis falhar ao gravar o job, remove a
    /// chave de deduplicação para o próximo tick poder tentar novamente.
    async fn enqueue_once(&self, key: &str, ttl_secs: i64, job: PushJob) -> bool {
        if !self.first_time(key, ttl_secs).await {
            return false;
        }

        if let Err(error) = self.enqueue(job).await {
            let mut conn = self.conn.clone();
            let _ = redis::cmd("DEL")
                .arg(key)
                .query_async::<i64>(&mut conn)
                .await;
            tracing::error!("[PUSH-SCHED] falha ao enfileirar {key}: {error}");
            return false;
        }

        true
    }

    /// Loop consumidor — puxa e envia. Rodar em `tokio::spawn`.
    pub async fn run_consumer(self, pool: PgPool) {
        tracing::info!("📤 Push consumer iniciado");
        loop {
            let mut conn = self.conn.clone();
            let popped: Option<String> = redis::cmd("RPOP")
                .arg(QUEUE_KEY)
                .query_async(&mut conn)
                .await
                .unwrap_or(None);

            match popped {
                Some(raw) => {
                    if let Ok(mut job) = serde_json::from_str::<PushJob>(&raw) {
                        let sent = crate::push_service::send_to_user(
                            &pool,
                            job.user_id,
                            &job.title,
                            &job.body,
                            job.data.clone(),
                        )
                        .await
                        .is_ok();
                        if !sent && job.attempts < 3 {
                            job.attempts += 1;
                            let _ = self.enqueue(job).await;
                        }
                    }
                }
                None => tokio::time::sleep(Duration::from_secs(2)).await,
            }
        }
    }

    /// Loop agendador — roda a cada hora. Rodar em `tokio::spawn`.
    pub async fn run_scheduler(self, pool: PgPool) {
        tracing::info!("⏰ Push scheduler iniciado");
        loop {
            if let Err(e) = self.tick_vencimentos(&pool).await {
                tracing::error!("[PUSH-SCHED] vencimentos: {e}");
            }
            if let Err(e) = self.tick_lembretes(&pool).await {
                tracing::error!("[PUSH-SCHED] lembretes: {e}");
            }
            if let Err(e) = self.tick_pagamentos(&pool).await {
                tracing::error!("[PUSH-SCHED] pagamentos: {e}");
            }
            // Notificações de assinatura: 1d antes, no dia, +7d, +15d (bloqueio).
            if let Err(e) = crate::subscription_notifier::tick(&pool, &self).await {
                tracing::error!("[PUSH-SCHED] subscription: {e}");
            }
            tokio::time::sleep(Duration::from_secs(3600)).await;
        }
    }

    /// Lembrete de aula: avisa o aluno ~X horas antes (X = estudio.lembrete_aula_horas).
    /// Gera as aulas a partir da grade recorrente; pula quem já avisou ausência.
    async fn tick_lembretes(&self, pool: &PgPool) -> Result<()> {
        let rows: Vec<(i64, String, i16, chrono::NaiveTime, chrono::NaiveTime, i32, i64, i64)> =
            sqlx::query_as(
                r#"SELECT m.aluno_id,
                          TRIM(u.first_name || ' ' || u.last_name) AS instrutora,
                          d.dia_semana, h.inicio, h.fim, e.lembrete_aula_horas,
                          m.matricula_plano_id, m.atribuicao_id
                   FROM matricula m
                   JOIN matricula_plano mp ON mp.id = m.matricula_plano_id AND mp.status = 'ativo'
                   JOIN atribuicao_instrutora ai ON ai.id = m.atribuicao_id
                   JOIN horario_disponivel h ON h.id = ai.horario_id
                   JOIN dia_disponivel d ON d.id = h.dia_id
                   JOIN usuario u ON u.id = ai.instrutora_id
                   JOIN plano p ON p.id = mp.plano_id
                   JOIN estudio e ON e.id = p.estudio_id"#,
            )
            .fetch_all(pool)
            .await
            .unwrap_or_default();

        let agora = (chrono::Utc::now() - chrono::Duration::hours(3)).naive_utc(); // Brasil (UTC-3)
        let hoje = agora.date();
        let hoje_dow = hoje.weekday().num_days_from_monday() as i64;

        for (aluno_id, instrutora, dia_semana, inicio, fim, lembrete_horas, mp_id, atribuicao_id) in rows {
            // Próxima ocorrência do slot (hoje se ainda não passou, senão +7 dias).
            let alvo = dia_semana as i64;
            let delta = (alvo - hoje_dow).rem_euclid(7);
            let mut data = hoje + chrono::Duration::days(delta);
            let mut dt = data.and_time(inicio);
            if dt <= agora {
                data += chrono::Duration::days(7);
                dt = data.and_time(inicio);
            }
            let horas_ate = (dt - agora).num_minutes() as f64 / 60.0;
            // Janela [X, X+1) horas antes — casa com o tick horário.
            if horas_ate < lembrete_horas as f64 || horas_ate >= lembrete_horas as f64 + 1.0 {
                continue;
            }
            // Não lembra quem já avisou ausência / aula já registrada.
            let ja: Option<String> = sqlx::query_scalar(
                "SELECT status FROM aula_ministrada \
                 WHERE matricula_plano_id = $1 AND data_aula = $2 AND horario_inicio = $3",
            )
            .bind(mp_id)
            .bind(data)
            .bind(inicio)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten();
            if let Some(s) = ja {
                if s != "aguardando" {
                    continue;
                }
            }
            // Dedup por (aluno, data, hora) — 6h de TTL.
            let key = format!("push:sent:lembrete:{}:{}:{}", aluno_id, data, inicio);
            if !self.first_time(&key, 6 * 3600).await {
                continue;
            }
            let _ = self
                .enqueue(PushJob {
                    user_id: aluno_id,
                    title: "Sua aula está chegando 🧘".into(),
                    body: format!(
                        "Você tem aula às {} com {}. Te esperamos!",
                        inicio.format("%H:%M"),
                        instrutora
                    ),
                    data: json!({
                        "tipo": "lembrete_aula",
                        "category_id": "aula_confirmacao",
                        "aluno_id": aluno_id,
                        "matricula_plano_id": mp_id,
                        "atribuicao_id": atribuicao_id,
                        "data_aula": data.to_string(),
                        "horario_inicio": inicio.to_string(),
                        "horario_fim": fim.to_string(),
                    }),
                    attempts: 0,
                })
                .await;
        }
        Ok(())
    }

    /// No dia configurado pelo estúdio, gera a folha e avisa as instrutoras.
    /// A competência e o vencimento seguem `pagamento_periodo`:
    /// - dia >= 25: mês corrente, último dia útil;
    /// - dia 1: mês anterior, primeiro dia útil;
    /// - dia 5: mês anterior, dia 5 (ou próximo dia útil).
    async fn tick_pagamentos(&self, pool: &PgPool) -> Result<()> {
        let hoje = (chrono::Utc::now() - chrono::Duration::hours(3)).date_naive();
        let estudios: Vec<(i64, i16)> = sqlx::query_as(
            "SELECT id, dia_pagamento FROM estudio WHERE ativo = TRUE",
        )
        .fetch_all(pool)
        .await
        .unwrap_or_default();

        for (estudio_id, dia_pagamento) in estudios {
            if !crate::pagamento_periodo::is_due_today(hoje, dia_pagamento) {
                continue;
            }
            let (ano_ref, mes_ref) = crate::pagamento_periodo::competencia(hoje, dia_pagamento);

            let pagamento_service = crate::pagamento_service::PagamentoService::new(
                db::DbPool::from_existing(pool.clone()),
            );
            if let Err(e) = pagamento_service
                .gerar_mes(estudio_id, mes_ref, ano_ref)
                .await
            {
                tracing::error!("[PAGAMENTO] gerar folha estudio={estudio_id}: {e}");
                continue;
            }

            let instrutoras: Vec<(i64, i64)> = sqlx::query_as(
                r#"SELECT instrutora_id, total_aulas::bigint
                   FROM pagamento_instrutora
                   WHERE mes = $1 AND ano = $2 AND total_aulas > 0
                     AND instrutora_id IN (
                       SELECT instrutora_id FROM estudio_instrutora WHERE estudio_id = $3
                     )"#,
            )
            .bind(mes_ref)
            .bind(ano_ref)
            .bind(estudio_id)
            .fetch_all(pool)
            .await
            .unwrap_or_default();

            for (instrutora_id, _) in instrutoras {
                let key = format!(
                    "push:sent:pagamento:{}:{}:{:04}-{:02}",
                    estudio_id, instrutora_id, ano_ref, mes_ref
                );
                self.enqueue_once(
                    &key,
                    32 * 24 * 3600,
                    PushJob {
                        user_id: instrutora_id,
                        title: "Pagamento disponível 💰".into(),
                        body: format!(
                            "Seu relatório de {:02}/{} está disponível para conferir e baixar o PDF no app.",
                            mes_ref, ano_ref
                        ),
                        data: json!({
                            "tipo": "pagamento_disponivel",
                            "estudio_id": estudio_id,
                            "mes": mes_ref,
                            "ano": ano_ref,
                        }),
                        attempts: 0,
                    },
                )
                .await;
            }
        }
        Ok(())
    }

    /// Matrículas que vencem hoje ou em 5 dias → notifica dona + aluno (1x cada).
    async fn tick_vencimentos(&self, pool: &PgPool) -> Result<()> {
        let rows: Vec<(
            i64,
            i64,
            i64,
            i64,
            String,
            String,
            chrono::NaiveDate,
            bool,
            bool,
        )> = sqlx::query_as(
            r#"SELECT mp.id,
                      mp.aluno_id,
                      e.id,
                      e.owner_id,
                      p.nome,
                      COALESCE(
                          NULLIF(BTRIM(CONCAT_WS(' ', aluno.first_name, aluno.last_name)), ''),
                          'Aluno'
                      ) AS aluno_nome,
                      mp.data_fim,
                      EXISTS(
                          SELECT 1 FROM push_token pt_aluno
                          WHERE pt_aluno.usuario_id = mp.aluno_id
                      ) AS aluno_tem_push,
                      EXISTS(
                          SELECT 1 FROM push_token pt_owner
                          WHERE pt_owner.usuario_id = e.owner_id
                      ) AS owner_tem_push
               FROM matricula_plano mp
               JOIN plano p ON p.id = mp.plano_id
               JOIN estudio e ON e.id = p.estudio_id
               JOIN usuario aluno ON aluno.id = mp.aluno_id
               WHERE mp.status = 'ativo'
                 AND mp.data_fim IN (CURRENT_DATE, CURRENT_DATE + 5)"#,
        )
        .fetch_all(pool)
        .await
        .unwrap_or_default();

        let hoje = chrono::Utc::now().date_naive();
        for (
            mp_id,
            aluno_id,
            estudio_id,
            owner_id,
            plano,
            aluno_nome,
            data_fim,
            aluno_tem_push,
            owner_tem_push,
        ) in rows
        {
            let dias = (data_fim - hoje).num_days();
            let quando = if dias <= 0 {
                "vence hoje".to_string()
            } else {
                format!("vence em {} dias", dias)
            };
            // Gate por flag do estúdio (plano_vencendo) — desliga os 2 pushes.
            let cfg = crate::notif_config_cache::get(&self.cache, pool, estudio_id)
                .await
                .unwrap_or(crate::notif_config_cache::NotifCfg::all_on());
            if !cfg.plano_vencendo {
                continue;
            }

            // O aluno mantém a chave legada para não receber push duplicado
            // quando esta versão for implantada no meio do dia.
            if aluno_tem_push {
                let aluno_key = format!("push:sent:venc:{}:{}:{}", mp_id, data_fim, dias);
                self.enqueue_once(
                    &aluno_key,
                    8 * 24 * 3600,
                    PushJob {
                        user_id: aluno_id,
                        title: "Plano vencendo ⏰".into(),
                        body: format!(
                            "Seu plano {} {}. Renove pra não perder as aulas!",
                            plano, quando
                        ),
                        data: json!({
                            "tipo": "vencimento",
                            "matricula_plano_id": mp_id,
                            "estudio_id": estudio_id,
                            "destinatario": "aluno"
                        }),
                        attempts: 0,
                    },
                )
                .await;
            }

            // Dedup separado da dona: uma falha/token ausente do aluno nunca
            // pode impedir a notificação da responsável pelo mesmo estúdio.
            // Se ainda não houver token da dona, o próximo tick horário tenta
            // novamente assim que o app registrar o aparelho dela.
            if owner_tem_push {
                let owner_key = format!(
                    "push:sent:venc:owner:{}:{}:{}:{}",
                    mp_id, data_fim, dias, owner_id
                );
                self.enqueue_once(
                    &owner_key,
                    8 * 24 * 3600,
                    PushJob {
                        user_id: owner_id,
                        title: "Matrícula vencendo ⏰".into(),
                        body: format!("{}: a matrícula do plano {} {}.", aluno_nome, plano, quando),
                        data: json!({
                            "tipo": "vencimento",
                            "matricula_plano_id": mp_id,
                            "estudio_id": estudio_id,
                            "aluno_id": aluno_id,
                            "aluno_nome": aluno_nome,
                            "destinatario": "dona"
                        }),
                        attempts: 0,
                    },
                )
                .await;
            }
        }
        Ok(())
    }
}
