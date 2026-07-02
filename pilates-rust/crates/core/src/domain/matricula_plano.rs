//! `MatriculaPlano` — vínculo aluno ↔ plano.
//!
//! Replica `models.py:502-589`. Regras:
//! - `data_fim` é calculado automaticamente se vazio (via `Plano::calcular_data_fim`).
//! - Para planos rotativos, `aulas_restantes` é inicializado com `plano.quantidade_aulas`.
//! - Status: ativo, suspenso, cancelado, finalizado.
//! - `esta_vigente()`: hoje entre `data_inicio` e `data_fim` E status=ativo.

use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use super::status::StatusMatricula;
use crate::domain::plano::PlanoInput;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatriculaPlano {
    pub id: Option<i64>,
    pub aluno_id: i64,
    pub plano_id: i64,
    pub data_inicio: NaiveDate,
    pub data_fim: NaiveDate,
    pub valor_pago: Decimal,
    pub status: StatusMatricula,
    pub aulas_restantes: Option<i32>,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

impl MatriculaPlano {
    pub fn validate(
        data_inicio: NaiveDate,
        data_fim: NaiveDate,
    ) -> Result<(), String> {
        if data_fim < data_inicio {
            return Err("data_fim deve ser >= data_inicio".into());
        }
        Ok(())
    }

    pub fn esta_vigente(&self, hoje: NaiveDate) -> bool {
        self.status == StatusMatricula::Ativo
            && hoje >= self.data_inicio
            && hoje <= self.data_fim
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_datas_ok() {
        assert!(MatriculaPlano::validate(
            NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
            NaiveDate::from_ymd_opt(2026, 2, 1).unwrap(),
        ).is_ok());
    }

    #[test]
    fn validate_data_fim_anterior() {
        assert!(MatriculaPlano::validate(
            NaiveDate::from_ymd_opt(2026, 2, 1).unwrap(),
            NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
        ).is_err());
    }

    #[test]
    fn vigente() {
        let mp = MatriculaPlano {
            id: Some(1),
            aluno_id: 1,
            plano_id: 1,
            data_inicio: NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
            data_fim: NaiveDate::from_ymd_opt(2026, 12, 31).unwrap(),
            valor_pago: Decimal::ZERO,
            status: StatusMatricula::Ativo,
            aulas_restantes: None,
            observacoes: None,
            criado_em: Utc::now(),
            atualizado_em: Utc::now(),
        };
        assert!(mp.esta_vigente(NaiveDate::from_ymd_opt(2026, 6, 1).unwrap()));
        assert!(!mp.esta_vigente(NaiveDate::from_ymd_opt(2027, 1, 1).unwrap()));
    }
}
