//! PlanoService — regras de negócio (cálculos + validações).

use anyhow::{anyhow, Result};
use pilates_core::{
    date_math,
    domain::{
        plano::{Plano, PlanoInput},
        status::{Periodicidade, TipoPlano},
    },
};
use rust_decimal::Decimal;

pub struct PlanoService;

impl PlanoService {
    /// Valida e normaliza input do plano.
    pub fn validate(input: &PlanoInput) -> Result<()> {
        Plano::validate(input).map_err(|e| anyhow!(e))
    }

    /// Calcula o `valor_por_aula` (regra de negócio).
    pub fn calcular_valor_por_aula(input: &PlanoInput) -> Decimal {
        Plano::calcular_valor_por_aula(input)
    }

    /// Calcula a data_fim baseada no plano.
    pub fn calcular_data_fim(
        input: &PlanoInput,
        data_inicio: chrono::NaiveDate,
    ) -> chrono::NaiveDate {
        Plano::calcular_data_fim(input, data_inicio)
    }

    /// Helper: cria input com defaults.
    pub fn make_input(
        estudio_id: i64,
        nome: impl Into<String>,
        tipo: TipoPlano,
        periodicidade: Periodicidade,
        valor_total: Decimal,
    ) -> PlanoInput {
        PlanoInput {
            estudio_id,
            nome: nome.into(),
            tipo,
            periodicidade,
            vezes_por_semana: None,
            quantidade_aulas: None,
            valor_total,
            duracao_aula_minutos: 60,
            ativo: true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal_macros::*;
    use pilates_core::domain::status::TipoPlano;

    #[test]
    fn fixo_3_vezes_mensal() {
        let i = PlanoService::make_input(1, "3x", TipoPlano::Fixo, Periodicidade::Mensal, dec!(300));
        let i = PlanoInput { vezes_por_semana: Some(3), ..i };
        PlanoService::validate(&i).unwrap();
        assert_eq!(PlanoService::calcular_valor_por_aula(&i), dec!(25));
    }

    #[test]
    fn rotativo_10_aulas() {
        let i = PlanoService::make_input(1, "10a", TipoPlano::Rotativo, Periodicidade::Mensal, dec!(250));
        let i = PlanoInput { quantidade_aulas: Some(10), ..i };
        PlanoService::validate(&i).unwrap();
        assert_eq!(PlanoService::calcular_valor_por_aula(&i), dec!(25));
    }
}
