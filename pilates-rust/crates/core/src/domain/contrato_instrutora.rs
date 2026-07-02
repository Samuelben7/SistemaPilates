//! `ContratoInstrutora` — percentual de pagamento da instrutora.
//!
//! Replica `models.py:439-495`. Regras:
//! - `percentual_pagamento` entre 0 e 100.
//! - `data_fim >= data_inicio` (ou NULL).

use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContratoInstrutora {
    pub id: Option<i64>,
    pub estudio_id: i64,
    pub instrutora_id: i64,
    pub percentual_pagamento: u8, // 0..=100
    pub data_inicio: NaiveDate,
    pub data_fim: Option<NaiveDate>,
    pub ativo: bool,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

impl ContratoInstrutora {
    pub fn validate(
        percentual: u8,
        data_inicio: NaiveDate,
        data_fim: Option<NaiveDate>,
    ) -> Result<(), String> {
        if percentual > 100 {
            return Err(format!("percentual_pagamento fora de 0-100: {}", percentual));
        }
        if let Some(fim) = data_fim {
            if fim < data_inicio {
                return Err("data_fim deve ser >= data_inicio".into());
            }
        }
        Ok(())
    }

    /// Verifica se o contrato está vigente em uma data.
    pub fn vigente_em(&self, data: NaiveDate) -> bool {
        self.ativo
            && self.data_inicio <= data
            && self.data_fim.map_or(true, |f| f >= data)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percentual_valido() {
        assert!(ContratoInstrutora::validate(50, NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(), None).is_ok());
        assert!(ContratoInstrutora::validate(0, NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(), None).is_ok());
        assert!(ContratoInstrutora::validate(100, NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(), None).is_ok());
    }

    #[test]
    fn percentual_invalido() {
        assert!(ContratoInstrutora::validate(101, NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(), None).is_err());
    }

    #[test]
    fn data_fim_anterior_falha() {
        let d = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();
        assert!(ContratoInstrutora::validate(50, d, Some(NaiveDate::from_ymd_opt(2025, 12, 31).unwrap())).is_err());
    }
}
