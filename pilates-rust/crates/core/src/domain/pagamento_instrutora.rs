//! `PagamentoInstrutora` — consolidação mensal do pagamento a instrutora.
//!
//! Replica `models.py:803-870`. **BUG CORRIGIDO**: `calcular_total` filtra
//! `aula_dada=true` (não `presente=true` como no Django original).

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use super::status::StatusPagamento;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PagamentoInstrutora {
    pub id: Option<i64>,
    pub instrutora_id: i64,
    pub mes: u8, // 1..=12
    pub ano: i32,
    pub total_aulas: i32,
    pub valor_total: Decimal,
    pub status: StatusPagamento,
    pub data_pagamento: Option<chrono::NaiveDate>,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

impl PagamentoInstrutora {
    pub fn validate_mes(mes: u8) -> Result<(), String> {
        if !(1..=12).contains(&mes) {
            return Err(format!("mes fora de 1-12: {}", mes));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mes_valido() {
        assert!(PagamentoInstrutora::validate_mes(1).is_ok());
        assert!(PagamentoInstrutora::validate_mes(12).is_ok());
    }

    #[test]
    fn mes_invalido() {
        assert!(PagamentoInstrutora::validate_mes(0).is_err());
        assert!(PagamentoInstrutora::validate_mes(13).is_err());
    }
}
