//! AulaService — registrar_aula, atualizar_status, recalcular_valores.

use anyhow::{anyhow, Result};
use chrono::{NaiveDate, NaiveTime};
use db::repos::{
    aula_repo::AulaRepo,
    matricula_plano_repo::MatriculaPlanoRepo,
    Repository,
};
use pilates_core::domain::status::StatusAula;
use rust_decimal::Decimal;

pub struct AulaService;

#[derive(Debug, Clone)]
pub struct RegistrarAulaInput {
    pub matricula_plano_id: i64,
    pub instrutora_id: i64,
    pub atribuicao_id: Option<i64>,
    pub data_aula: NaiveDate,
    pub horario_inicio: NaiveTime,
    pub horario_fim: NaiveTime,
    pub status: StatusAula,
    pub observacoes: Option<String>,
}

impl AulaService {
    /// Registra uma aula. Aplica regras:
    /// - Calcula flags (presente, aula_dada, permite_reposicao) baseado no status.
    /// - Se `aula_dada`, decrementa `aulas_restantes` da matrícula.
    /// - Atualiza valores (valor_aula, valor_instrutora) baseado no contrato.
    pub async fn registrar(
        pool: &sqlx::PgPool,
        input: RegistrarAulaInput,
    ) -> Result<i64> {
        // 1. Buscar matrícula_plano para obter plano_id
        let mp_repo = MatriculaPlanoRepo::new(pool.clone());
        let mp = mp_repo
            .find(input.matricula_plano_id)
            .await?
            .ok_or_else(|| anyhow!("matrícula_plano não encontrada"))?;

        // 2. Calcular flags a partir do status
        let (presente, aula_dada, permite_reposicao) = input.status.flags_por_status();

        // 3. Buscar valor_por_aula do plano
        let valor_aula: Decimal = sqlx::query_scalar(
            "SELECT valor_por_aula FROM plano WHERE id = $1",
        )
        .bind(mp.plano_id)
        .fetch_one(pool)
        .await?;

        // 4. Buscar contrato vigente para a instrutora
        let percentual: Decimal = sqlx::query_scalar(
            r#"SELECT COALESCE(
                (SELECT percentual_pagamento FROM contrato_instrutora
                 WHERE estudio_id = (SELECT estudio_id FROM plano WHERE id = $1)
                   AND instrutora_id = $2
                   AND ativo = TRUE
                   AND data_inicio <= $3
                   AND (data_fim IS NULL OR data_fim >= $3)
                 ORDER BY data_inicio DESC LIMIT 1), 0)"#,
        )
        .bind(mp.plano_id)
        .bind(input.instrutora_id)
        .bind(input.data_aula)
        .fetch_one(pool)
        .await?;

        let valor_instrutora = if aula_dada && percentual > Decimal::ZERO {
            (valor_aula * percentual) / Decimal::from(100)
        } else {
            Decimal::ZERO
        };

        // 5. UPSERT na aula
        let aula_id: i64 = sqlx::query_scalar(
            r#"INSERT INTO aula_ministrada
                 (matricula_plano_id, instrutora_id, atribuicao_id, data_aula,
                  horario_inicio, horario_fim, status, presente, aula_dada,
                  permite_reposicao, valor_aula, valor_instrutora,
                  percentual_aplicado, valor_base_aula_plano, observacoes,
                  criado_em, atualizado_em)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW(), NOW())
               ON CONFLICT (matricula_plano_id, data_aula, horario_inicio) DO UPDATE
                 SET status = EXCLUDED.status,
                     presente = EXCLUDED.presente,
                     aula_dada = EXCLUDED.aula_dada,
                     permite_reposicao = EXCLUDED.permite_reposicao,
                     valor_aula = EXCLUDED.valor_aula,
                     valor_instrutora = EXCLUDED.valor_instrutora,
                     percentual_aplicado = EXCLUDED.percentual_aplicado,
                     valor_base_aula_plano = EXCLUDED.valor_base_aula_plano,
                     observacoes = EXCLUDED.observacoes,
                     atualizado_em = NOW()
               RETURNING id"#,
        )
        .bind(input.matricula_plano_id)
        .bind(input.instrutora_id)
        .bind(input.atribuicao_id)
        .bind(input.data_aula)
        .bind(input.horario_inicio)
        .bind(input.horario_fim)
        .bind(input.status.as_str())
        .bind(presente)
        .bind(aula_dada)
        .bind(permite_reposicao)
        .bind(valor_aula)
        .bind(valor_instrutora)
        .bind(percentual)
        .bind(valor_aula)
        .bind(&input.observacoes)
        .fetch_one(pool)
        .await?;

        // 6. Se aula_dada (e era ausente antes), decrementa
        if aula_dada {
            let repo = MatriculaPlanoRepo::new(pool.clone());
            repo.decrementar_aulas(input.matricula_plano_id).await?;
        }

        Ok(aula_id)
    }

    /// Recalcula valores de todas as aulas do estúdio.
    pub async fn recalcular_valores_estudio(
        pool: &sqlx::PgPool,
        estudio_id: i64,
    ) -> Result<usize> {
        // Replica `recalcular_valores_aulas` do Django.
        let count: (i64,) = sqlx::query_as(
            r#"WITH contratos AS (
                 SELECT c.instrutora_id, c.percentual_pagamento, c.estudio_id, c.data_inicio, c.data_fim
                 FROM contrato_instrutora c
                 WHERE c.estudio_id = $1 AND c.ativo = TRUE
               )
               UPDATE aula_ministrada a
               SET valor_aula = p.valor_por_aula,
                   valor_base_aula_plano = p.valor_por_aula,
                   percentual_aplicado = COALESCE(c.percentual_pagamento, 0),
                   valor_instrutora = CASE
                     WHEN a.aula_dada = TRUE AND c.percentual_pagamento IS NOT NULL
                       THEN (p.valor_por_aula * c.percentual_pagamento) / 100
                     ELSE 0
                   END
               FROM matricula_plano mp
               JOIN plano p ON p.id = mp.plano_id
               LEFT JOIN contratos c
                 ON c.instrutora_id = a.instrutora_id
                AND c.estudio_id = p.estudio_id
                AND c.data_inicio <= a.data_aula
                AND (c.data_fim IS NULL OR c.data_fim >= a.data_aula)
               WHERE a.matricula_plano_id = mp.id
                 AND a.aula_dada = TRUE
                 AND p.estudio_id = $1"#,
        )
        .bind(estudio_id)
        .fetch_one(pool)
        .await?;
        Ok(count.0 as usize)
    }
}
