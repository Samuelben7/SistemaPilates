//! Sincronização da disponibilidade do Mova com ocorrências de booking TotalPass.
//!
//! O Mova é a fonte da verdade das vagas. Para cada atribuição/dia com vaga
//! disponível, criamos/atualizamos uma ocorrência na TotalPass. O número
//! publicado de `slots` é:
//!
//!   capacidade - alunos regulares presentes no dia
//!
//! O `slotsInUse` (reservas TotalPass) é contabilizado separadamente pela API;
//! por isso não subtraímos as reservas de novo no `slots` publicado.

use anyhow::{anyhow, Result};
use chrono::{NaiveTime, Timelike};
use serde_json::json;

use crate::totalpass_availability;
use crate::totalpass_client::TotalPassClient;
use crate::totalpass_credentials::TotalPassCredentials;

fn time_ampm(t: NaiveTime) -> String {
    let (h, m) = (t.hour(), t.minute());
    let suffix = if h < 12 { "AM" } else { "PM" };
    let h12 = match h % 12 {
        0 => 12,
        n => n,
    };
    format!("{:02}:{:02} {}", h12, m, suffix)
}

pub struct SyncResult {
    pub criados: usize,
    pub atualizados: usize,
    pub erros: Vec<String>,
}

pub async fn sync_availability(
    pool: &sqlx::PgPool,
    estudio_id: i64,
    creds: &TotalPassCredentials,
    dias: i64,
) -> Result<SyncResult> {
    if !creds.ativo {
        return Err(anyhow!("Integração TotalPass está inativa"));
    }

    let plan: Option<(i32, String)> = sqlx::query_as(
        "SELECT plan_id, plan_code FROM totalpass_plan
         WHERE estudio_id = $1 AND ativo = TRUE ORDER BY atualizado_em DESC LIMIT 1",
    )
    .bind(estudio_id)
    .fetch_optional(pool)
    .await?;
    let Some((plan_id, _plan_code)) = plan else {
        return Err(anyhow!(
            "Nenhum plano TotalPass mapeado. Sincronize os planos e configure o valor de repasse."
        ));
    };

    let client = TotalPassClient::new(
        creds.place_api_key.clone(),
        creds.partner_api_key.clone(),
        creds.ambiente == "staging",
    );
    let slots = totalpass_availability::proximos_dias(pool, estudio_id, dias).await?;
    let mut result = SyncResult {
        criados: 0,
        atualizados: 0,
        erros: Vec::new(),
    };

    for slot in slots {
        // O TotalPass deve ver o total de assentos disponíveis para ele
        // (livres + já reservados por TotalPass), e não apenas as vagas livres.
        let desired_slots = (slot.vagas_totalpass + slot.reservas_totalpass).max(0);
        let existing: Option<(String, i32)> = sqlx::query_as(
            r#"SELECT o.occurrence_uuid, o.slots_total
               FROM totalpass_occurrence o
               JOIN totalpass_event e ON e.id = o.totalpass_event_id
               WHERE e.estudio_id = $1 AND e.atribuicao_id = $2 AND o.data = $3"#,
        )
        .bind(estudio_id)
        .bind(slot.atribuicao_id)
        .bind(slot.data)
        .fetch_optional(pool)
        .await?;

        // Sem ocorrência e sem vaga: nada a publicar. Com ocorrência, mesmo
        // desired=0 precisa atualizar para fechar a vaga que ficou cheia.
        if existing.is_none() && desired_slots == 0 {
            continue;
        }

        if let Some((uuid, current_slots)) = existing {
            if current_slots != desired_slots {
                match client.update_occurrence_slots(&uuid, desired_slots).await {
                    Ok(_) => {
                        sqlx::query(
                            "UPDATE totalpass_occurrence SET slots_total = $2, sincronizado_em = NOW()
                             WHERE occurrence_uuid = $1",
                        )
                        .bind(&uuid)
                        .bind(desired_slots)
                        .execute(pool)
                        .await?;
                        result.atualizados += 1;
                    }
                    Err(e) => result.erros.push(format!("{} {}: {}", slot.data, slot.inicio, e)),
                }
            }
            continue;
        }

        let body = json!({
            "title": format!("Pilates - {}", slot.instrutora_nome),
            "responsible": slot.instrutora_nome,
            "duration": slot.duracao_minutos,
            "slots": desired_slots,
            "planId": plan_id,
            "timezone": "pt-BR",
            "eventDate": slot.data.format("%Y-%m-%d").to_string(),
            "startTime": time_ampm(slot.inicio),
            "description": format!(
                "Aula de Pilates com {}. Vagas abertas conforme disponibilidade do estúdio.",
                slot.instrutora_nome
            ),
            "externalReference": format!("mova:atribuicao:{}:date:{}", slot.atribuicao_id, slot.data),
            "status": "ACTIVE",
        });

        match client.create_occurrence(body).await {
            Ok(remote) => {
                let uuid = remote
                    .get("eventOccurrenceUuid")
                    .or_else(|| remote.get("occurrenceUuid"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                if uuid.is_empty() {
                    result.erros.push(format!(
                        "{} {}: TotalPass não devolveu occurrenceUuid",
                        slot.data, slot.inicio
                    ));
                    continue;
                }
                let event_id = remote
                    .get("eventId")
                    .or_else(|| remote.get("Event").and_then(|e| e.get("id")))
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);

                let event_ref: i64 = sqlx::query_scalar(
                    r#"INSERT INTO totalpass_event
                         (estudio_id, atribuicao_id, event_id, plan_id, title, duration_minutes)
                       VALUES ($1, $2, $3, $4, $5, $6)
                       ON CONFLICT (estudio_id, atribuicao_id)
                       DO UPDATE SET event_id = EXCLUDED.event_id,
                                     plan_id = EXCLUDED.plan_id,
                                     title = EXCLUDED.title,
                                     duration_minutes = EXCLUDED.duration_minutes,
                                     atualizado_em = NOW()
                       RETURNING id"#,
                )
                .bind(estudio_id)
                .bind(slot.atribuicao_id)
                .bind(event_id)
                .bind(plan_id)
                .bind(format!("Pilates - {}", slot.instrutora_nome))
                .bind(slot.duracao_minutos)
                .fetch_one(pool)
                .await?;

                sqlx::query(
                    r#"INSERT INTO totalpass_occurrence
                         (estudio_id, totalpass_event_id, occurrence_uuid, data, slots_total)
                       VALUES ($1, $2, $3, $4, $5)
                       ON CONFLICT (occurrence_uuid)
                       DO UPDATE SET slots_total = EXCLUDED.slots_total, sincronizado_em = NOW()"#,
                )
                .bind(estudio_id)
                .bind(event_ref)
                .bind(uuid)
                .bind(slot.data)
                .bind(desired_slots)
                .execute(pool)
                .await?;
                result.criados += 1;
            }
            Err(e) => result.erros.push(format!("{} {}: {}", slot.data, slot.inicio, e)),
        }
    }

    sqlx::query("UPDATE totalpass_credential SET last_sync_at = NOW() WHERE estudio_id = $1")
        .bind(estudio_id)
        .execute(pool)
        .await?;

    Ok(result)
}

pub struct PullResult {
    pub importadas: usize,
    pub ignoradas: usize,
    pub erros: Vec<String>,
}

/// Puxa as reservas (slots) da TotalPass e atualiza nosso espelho.
/// O `slotDate` é usado para achar a ocorrência; se não houver ocorrência
/// sincronizada, a reserva é ignorada e reportada (não inventamos vínculo).
pub async fn pull_reservations(
    pool: &sqlx::PgPool,
    estudio_id: i64,
    creds: &TotalPassCredentials,
    from: chrono::NaiveDate,
    to: chrono::NaiveDate,
) -> Result<PullResult> {
    let client = TotalPassClient::new(
        creds.place_api_key.clone(),
        creds.partner_api_key.clone(),
        creds.ambiente == "staging",
    );
    let query = format!(
        "slotDateFrom={}&slotDateTo={}",
        from.format("%Y-%m-%d"),
        to.format("%Y-%m-%d")
    );
    let remote = client.list_slots(&query).await?;
    let arr = remote.as_array().cloned().unwrap_or_default();
    let mut result = PullResult {
        importadas: 0,
        ignoradas: 0,
        erros: Vec::new(),
    };

    for slot in arr {
        let slot_id = slot.get("_id").and_then(|v| v.as_str()).unwrap_or("");
        if slot_id.is_empty() {
            result.ignoradas += 1;
            continue;
        }
        let event_id = slot
            .get("eventId")
            .or_else(|| slot.get("event").and_then(|e| e.get("id")))
            .and_then(|v| v.as_i64());
        let slot_date = slot
            .get("slotDate")
            .and_then(|v| v.as_str())
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.date_naive());
        let (Some(event_id), Some(data)) = (event_id, slot_date) else {
            result.ignoradas += 1;
            continue;
        };

        let occurrence: Option<i64> = sqlx::query_scalar(
            r#"SELECT o.id
               FROM totalpass_occurrence o
               JOIN totalpass_event e ON e.id = o.totalpass_event_id
               WHERE e.estudio_id = $1 AND e.event_id = $2 AND o.data = $3
               LIMIT 1"#,
        )
        .bind(estudio_id)
        .bind(event_id)
        .bind(data)
        .fetch_optional(pool)
        .await?;
        let Some(occurrence_id) = occurrence else {
            result.ignoradas += 1;
            continue;
        };

        let user = slot.get("user").cloned().unwrap_or_default();
        let status = slot
            .get("status")
            .and_then(|v| v.as_str())
            .unwrap_or("active");
        let status = match status {
            "active" | "confirmed" | "denied" | "cancelled" | "expired" => status,
            _ => "active",
        };
        let booked_at = slot
            .get("createdAt")
            .and_then(|v| v.as_str())
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.with_timezone(&chrono::Utc));

        let saved = sqlx::query(
            r#"INSERT INTO totalpass_booking
                 (estudio_id, occurrence_id, slot_id, user_external_code, user_nome,
                  user_email, user_documento, user_telefone, status, booked_at, raw_payload)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
               ON CONFLICT (slot_id) DO UPDATE SET
                 occurrence_id = EXCLUDED.occurrence_id,
                 user_external_code = EXCLUDED.user_external_code,
                 user_nome = EXCLUDED.user_nome,
                 user_email = EXCLUDED.user_email,
                 user_documento = EXCLUDED.user_documento,
                 user_telefone = EXCLUDED.user_telefone,
                 status = EXCLUDED.status,
                 booked_at = EXCLUDED.booked_at,
                 raw_payload = EXCLUDED.raw_payload,
                 atualizado_em = NOW()"#,
        )
        .bind(estudio_id)
        .bind(occurrence_id)
        .bind(slot_id)
        .bind(user.get("code").and_then(|v| v.as_str()))
        .bind(user.get("name").and_then(|v| v.as_str()))
        .bind(user.get("email").and_then(|v| v.as_str()))
        .bind(user.get("document_number").and_then(|v| v.as_str()))
        .bind(user.get("phone").and_then(|v| v.as_str()))
        .bind(status)
        .bind(booked_at)
        .bind(serde_json::to_value(&slot).unwrap_or_default())
        .execute(pool)
        .await;
        if let Err(e) = saved {
            result.erros.push(format!("slot {}: {}", slot_id, e));
        } else {
            result.importadas += 1;
        }
    }

    // Recalcula slots_in_use de todas as ocorrências do estudo no período.
    sqlx::query(
        r#"UPDATE totalpass_occurrence o
           SET slots_in_use = COALESCE((
               SELECT COUNT(*) FROM totalpass_booking b
               WHERE b.occurrence_id = o.id AND b.status IN ('active','confirmed')
           ), 0),
           sincronizado_em = NOW()
           WHERE o.estudio_id = $1 AND o.data BETWEEN $2 AND $3"#,
    )
    .bind(estudio_id)
    .bind(from)
    .bind(to)
    .execute(pool)
    .await?;

    sqlx::query("UPDATE totalpass_credential SET last_sync_at = NOW() WHERE estudio_id = $1")
        .bind(estudio_id)
        .execute(pool)
        .await?;

    Ok(result)
}
