//! AulaService — registrar_aula, atualizar_status, recalcular_valores.

use anyhow::{anyhow, Result};
use chrono::{Datelike, NaiveDate, NaiveTime};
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
    /// Dona concedendo reposição: ignora antecedência, mas só vale no mês vigente.
    pub forcar_reposicao: bool,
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

        // 2b. Antecedência mínima p/ reposição (regra do estúdio).
        //     Se o aluno cancelar (ausencia_justificada) com MENOS que
        //     `antecedencia_reposicao_horas` de antecedência, a falta vale mas NÃO
        //     gera crédito de reposição. Ausência profissional (culpa do estúdio)
        //     sempre permite reposição. Demais status: mantém o flag original.
        let permite_reposicao = if matches!(input.status, StatusAula::AusenciaJustificada)
            && input.forcar_reposicao
        {
            // Dona concede: ignora antecedência, mas só no MÊS VIGENTE.
            let hoje = (chrono::Utc::now().naive_utc() - chrono::Duration::hours(3)).date();
            input.data_aula.year() == hoje.year() && input.data_aula.month() == hoje.month()
        } else if matches!(input.status, StatusAula::AusenciaJustificada) {
            let antecedencia_horas: i32 = sqlx::query_scalar(
                r#"SELECT e.antecedencia_reposicao_horas
                   FROM plano p JOIN estudio e ON e.id = p.estudio_id
                   WHERE p.id = $1"#,
            )
            .bind(mp.plano_id)
            .fetch_optional(pool)
            .await?
            .unwrap_or(24);
            let aula_dt = input.data_aula.and_time(input.horario_inicio);
            let agora = chrono::Utc::now().naive_utc() - chrono::Duration::hours(3); // BRT
            aula_dt.signed_duration_since(agora)
                >= chrono::Duration::hours(antecedencia_horas as i64)
        } else {
            permite_reposicao
        };

        // 2c. Substituição: se existe uma substituição ACEITA para (origem, data),
        //     a aula é creditada à SUBSTITUTA — o valor segue quem deu a aula — e
        //     marcamos `substituicao_de_instrutora_id` (razão do valor não ir p/ a origem).
        let estudio_do_plano: i64 =
            sqlx::query_scalar("SELECT estudio_id FROM plano WHERE id = $1")
                .bind(mp.plano_id)
                .fetch_one(pool)
                .await?;
        // Casa o dia todo (horario_inicio NULL) OU o horário específico da aula.
        let substituta: Option<i64> = sqlx::query_scalar(
            r#"SELECT instrutora_substituta_id FROM substituicao
               WHERE estudio_id = $1 AND instrutora_origem_id = $2 AND data = $3
                 AND status = 'aceita' AND instrutora_substituta_id IS NOT NULL
                 AND (horario_inicio IS NULL OR horario_inicio = $4)
               ORDER BY (horario_inicio IS NOT NULL) DESC, id DESC LIMIT 1"#,
        )
        .bind(estudio_do_plano)
        .bind(input.instrutora_id)
        .bind(input.data_aula)
        .bind(input.horario_inicio)
        .fetch_optional(pool)
        .await?;
        let (instrutora_efetiva, substituicao_de): (i64, Option<i64>) = match substituta {
            Some(sub) if sub != input.instrutora_id => (sub, Some(input.instrutora_id)),
            _ => {
                // Caso a própria substituta esteja lançando uma aula de uma turma
                // que ainda não tinha linha em aula_ministrada, descobre a origem.
                let origem: Option<i64> = sqlx::query_scalar(
                    r#"SELECT instrutora_origem_id FROM substituicao
                       WHERE estudio_id = $1 AND instrutora_substituta_id = $2
                         AND data = $3 AND status = 'aceita'
                         AND (horario_inicio IS NULL OR horario_inicio = $4)
                       ORDER BY (horario_inicio IS NOT NULL) DESC, id DESC LIMIT 1"#,
                )
                .bind(estudio_do_plano)
                .bind(input.instrutora_id)
                .bind(input.data_aula)
                .bind(input.horario_inicio)
                .fetch_optional(pool)
                .await?;
                match origem {
                    Some(orig) if orig != input.instrutora_id => {
                        (input.instrutora_id, Some(orig))
                    }
                    _ => (input.instrutora_id, None),
                }
            }
        };

        // 3. Buscar valor_por_aula do plano
        let valor_aula: Decimal = sqlx::query_scalar(
            "SELECT valor_por_aula FROM plano WHERE id = $1",
        )
        .bind(mp.plano_id)
        .fetch_one(pool)
        .await?;

        // 4. Buscar contrato da instrutora. Preferimos o que COBRE a data da aula,
        //    mas caímos no contrato ativo mais recente se nenhum cobrir (ex.: dona
        //    definiu o % depois da aula já ter acontecido).
        let percentual: Decimal = sqlx::query_scalar(
            r#"SELECT COALESCE(
                (SELECT percentual_pagamento FROM contrato_instrutora
                 WHERE estudio_id = (SELECT estudio_id FROM plano WHERE id = $1)
                   AND instrutora_id = $2
                   AND ativo = TRUE
                   AND (data_fim IS NULL OR data_fim >= $3)
                 ORDER BY (data_inicio <= $3) DESC, data_inicio DESC
                 LIMIT 1), 0)"#,
        )
        .bind(mp.plano_id)
        .bind(instrutora_efetiva)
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
                  substituicao_de_instrutora_id, criado_em, atualizado_em)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW())
               ON CONFLICT (matricula_plano_id, data_aula, horario_inicio) DO UPDATE
                 SET instrutora_id = EXCLUDED.instrutora_id,
                     atribuicao_id = EXCLUDED.atribuicao_id,
                     status = EXCLUDED.status,
                     presente = EXCLUDED.presente,
                     aula_dada = EXCLUDED.aula_dada,
                     permite_reposicao = EXCLUDED.permite_reposicao,
                     valor_aula = EXCLUDED.valor_aula,
                     valor_instrutora = EXCLUDED.valor_instrutora,
                     percentual_aplicado = EXCLUDED.percentual_aplicado,
                     valor_base_aula_plano = EXCLUDED.valor_base_aula_plano,
                     observacoes = EXCLUDED.observacoes,
                     substituicao_de_instrutora_id = EXCLUDED.substituicao_de_instrutora_id,
                     atualizado_em = NOW()
               RETURNING id"#,
        )
        .bind(input.matricula_plano_id)
        .bind(instrutora_efetiva)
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
        .bind(substituicao_de)
        .fetch_one(pool)
        .await?;

        // 6. Se aula_dada (e era ausente antes), decrementa
        if aula_dada {
            let repo = MatriculaPlanoRepo::new(pool.clone());
            repo.decrementar_aulas(input.matricula_plano_id).await?;
        }

        // 7. PENDÊNCIA DE EVOLUÇÃO: aula com aula_dada=true (finalizada
        // ou nao_compareceu — que são as que contam) marca a matricula_plano
        // como precisando de evolução. Instrutoras veem só as suas; estúdio vê todas.
        if aula_dada {
            sqlx::query("UPDATE matricula_plano SET precisa_evolucao = TRUE WHERE id = $1")
                .bind(input.matricula_plano_id)
                .execute(pool)
                .await
                .ok(); // best-effort: falha não bloqueia registro da aula
        }

        Ok(aula_id)
    }

    /// Recalcula valores de todas as aulas do estúdio.
    pub async fn recalcular_valores_estudio(
        pool: &sqlx::PgPool,
        estudio_id: i64,
    ) -> Result<usize> {
        // UPDATE ... FROM não pode referenciar a tabela-alvo (`a`) nos JOINs do
        // FROM (erro "invalid reference to FROM-clause entry"). O contrato é
        // resolvido por subquery correlacionada no SET (que PODE ver `a` e `p`).
        let result = sqlx::query(
            r#"UPDATE aula_ministrada a
               SET valor_aula = p.valor_por_aula,
                   valor_base_aula_plano = p.valor_por_aula,
                   percentual_aplicado = COALESCE((
                     SELECT c.percentual_pagamento FROM contrato_instrutora c
                     WHERE c.instrutora_id = a.instrutora_id
                       AND c.estudio_id = p.estudio_id AND c.ativo = TRUE
                       AND (c.data_fim IS NULL OR c.data_fim >= a.data_aula)
                     ORDER BY (c.data_inicio <= a.data_aula) DESC, c.data_inicio DESC
                     LIMIT 1
                   ), 0),
                   valor_instrutora = CASE WHEN a.aula_dada = TRUE THEN
                     (p.valor_por_aula * COALESCE((
                       SELECT c.percentual_pagamento FROM contrato_instrutora c
                       WHERE c.instrutora_id = a.instrutora_id
                         AND c.estudio_id = p.estudio_id AND c.ativo = TRUE
                         AND (c.data_fim IS NULL OR c.data_fim >= a.data_aula)
                       ORDER BY (c.data_inicio <= a.data_aula) DESC, c.data_inicio DESC
                       LIMIT 1
                     ), 0)) / 100
                   ELSE 0 END
               FROM matricula_plano mp
               JOIN plano p ON p.id = mp.plano_id
               WHERE a.matricula_plano_id = mp.id
                 AND a.aula_dada = TRUE
                 AND p.estudio_id = $1"#,
        )
        .bind(estudio_id)
        .execute(pool)
        .await?;
        Ok(result.rows_affected() as usize)
    }
}
