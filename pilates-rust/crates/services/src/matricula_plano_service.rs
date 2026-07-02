//! MatriculaPlanoService — stubs para Fase 3.

use anyhow::Result;
use db::DbPool;
use pilates_core::domain::status::StatusMatricula;
use rust_decimal::Decimal;
use chrono::NaiveDate;

pub struct MatriculaPlanoService;

#[derive(Debug, Clone)]
pub struct CriarMatriculaPlanoInput {
    pub aluno_id: i64,
    pub plano_id: i64,
    pub data_inicio: NaiveDate,
    pub data_fim: NaiveDate,
    pub valor_pago: Decimal,
    pub status: StatusMatricula,
    pub aulas_restantes: Option<i32>,
    pub observacoes: Option<String>,
}

impl MatriculaPlanoService {
    pub async fn criar(_pool: &DbPool, _input: CriarMatriculaPlanoInput) -> Result<i64> {
        // Implementado em Fase 3 com cálculo de data_fim automático
        Ok(0)
    }
}
