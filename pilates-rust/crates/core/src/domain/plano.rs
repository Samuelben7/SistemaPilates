//! `Plano` — modelo com cálculos complexos (replica `models.py:259-432`).
//!
//! Cálculos:
//! - `calcular_valor_por_aula()`: fixo divide por total_aulas_periodo, rotativo divide por quantidade_aulas.
//! - `calcular_data_fim(data_inicio)`: usa relativedelta via módulo `date_math` (substitui python-dateutil).
//! - `calcular_total_aulas_periodo()`: rotativo = quantidade_aulas; fixo = semanas_por_periodo × vezes_por_semana.

use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use super::status::{Periodicidade, TipoPlano};
use crate::domain::date_math;

/// Representação de domínio do Plano.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Plano {
    pub id: Option<i64>,
    pub estudio_id: i64,
    pub nome: String,
    pub tipo: TipoPlano,
    pub periodicidade: Periodicidade,
    /// Apenas para fixo.
    pub vezes_por_semana: Option<i32>,
    /// Apenas para rotativo.
    pub quantidade_aulas: Option<i32>,
    pub valor_total: Decimal,
    /// Calculado automaticamente (editable=False no Django).
    pub valor_por_aula: Decimal,
    pub duracao_aula_minutos: i32,
    pub ativo: bool,
}

/// Argumentos de entrada para criar/atualizar um Plano.
#[derive(Debug, Clone)]
pub struct PlanoInput {
    pub estudio_id: i64,
    pub nome: String,
    pub tipo: TipoPlano,
    pub periodicidade: Periodicidade,
    pub vezes_por_semana: Option<i32>,
    pub quantidade_aulas: Option<i32>,
    pub valor_total: Decimal,
    pub duracao_aula_minutos: i32,
    pub ativo: bool,
}

impl Plano {
    /// Total de aulas no período. Replica `calcular_total_aulas_periodo()`.
    pub fn calcular_total_aulas_periodo(input: &PlanoInput) -> u32 {
        match input.tipo {
            TipoPlano::Rotativo => input.quantidade_aulas.unwrap_or(0).max(0) as u32,
            TipoPlano::Fixo => {
                let v = input.vezes_por_semana.unwrap_or(0).max(0) as u32;
                v * input.periodicidade.semanas_por_periodo()
            }
        }
    }

    /// Calcula `valor_por_aula`. Replica `calcular_valor_por_aula()`.
    pub fn calcular_valor_por_aula(input: &PlanoInput) -> Decimal {
        let total_aulas = Self::calcular_total_aulas_periodo(input);
        if total_aulas == 0 {
            Decimal::ZERO
        } else {
            input.valor_total / Decimal::from(total_aulas)
        }
    }

    /// Calcula `data_fim` baseado em periodicidade.
    /// Replica `calcular_data_fim(data_inicio)`.
    pub fn calcular_data_fim(input: &PlanoInput, data_inicio: NaiveDate) -> NaiveDate {
        match input.periodicidade {
            Periodicidade::Diario => date_math::add_days(data_inicio, 1),
            Periodicidade::Semanal => date_math::add_weeks(data_inicio, 1),
            Periodicidade::Mensal => date_math::add_months(data_inicio, 1),
            Periodicidade::Trimestral => date_math::add_months(data_inicio, 3),
            Periodicidade::Semestral => date_math::add_months(data_inicio, 6),
            Periodicidade::Anual => date_math::add_years(data_inicio, 1),
        }
    }

    /// Validação estrutural. Replica `Plano.clean()`.
    pub fn validate(input: &PlanoInput) -> Result<(), String> {
        if input.nome.trim().is_empty() {
            return Err("nome é obrigatório".into());
        }
        if input.valor_total < Decimal::ZERO {
            return Err("valor_total não pode ser negativo".into());
        }
        if input.duracao_aula_minutos <= 0 {
            return Err("duracao_aula_minutos deve ser positivo".into());
        }
        match input.tipo {
            TipoPlano::Fixo => {
                if input.vezes_por_semana.is_none() || input.vezes_por_semana.unwrap() <= 0 {
                    return Err("plano fixo exige vezes_por_semana > 0".into());
                }
                if input.periodicidade == Periodicidade::Diario {
                    return Err("plano fixo não pode ter periodicidade diario".into());
                }
            }
            TipoPlano::Rotativo => {
                if input.quantidade_aulas.is_none() || input.quantidade_aulas.unwrap() <= 0 {
                    return Err("plano rotativo exige quantidade_aulas > 0".into());
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal_macros::*;

    fn input_fixo() -> PlanoInput {
        PlanoInput {
            estudio_id: 1,
            nome: "3x semana".into(),
            tipo: TipoPlano::Fixo,
            periodicidade: Periodicidade::Mensal,
            vezes_por_semana: Some(3),
            quantidade_aulas: None,
            valor_total: dec!(300),
            duracao_aula_minutos: 60,
            ativo: true,
        }
    }

    fn input_rotativo() -> PlanoInput {
        PlanoInput {
            estudio_id: 1,
            nome: "10 aulas".into(),
            tipo: TipoPlano::Rotativo,
            periodicidade: Periodicidade::Mensal,
            vezes_por_semana: None,
            quantidade_aulas: Some(10),
            valor_total: dec!(250),
            duracao_aula_minutos: 60,
            ativo: true,
        }
    }

    #[test]
    fn fixo_total_aulas_3_por_semana_mensal() {
        // 3 vezes/semana × 4 semanas = 12 aulas
        assert_eq!(Plano::calcular_total_aulas_periodo(&input_fixo()), 12);
        // 300 / 12 = 25
        assert_eq!(Plano::calcular_valor_por_aula(&input_fixo()), dec!(25));
    }

    #[test]
    fn rotativo_total_aulas_quantidade() {
        assert_eq!(Plano::calcular_total_aulas_periodo(&input_rotativo()), 10);
        // 250 / 10 = 25
        assert_eq!(Plano::calcular_valor_por_aula(&input_rotativo()), dec!(25));
    }

    #[test]
    fn fixo_sem_vezes_por_semana_falha() {
        let mut i = input_fixo();
        i.vezes_por_semana = None;
        assert!(Plano::validate(&i).is_err());
    }

    #[test]
    fn fixo_diario_falha() {
        let mut i = input_fixo();
        i.periodicidade = Periodicidade::Diario;
        assert!(Plano::validate(&i).is_err());
    }

    #[test]
    fn rotativo_sem_quantidade_falha() {
        let mut i = input_rotativo();
        i.quantidade_aulas = None;
        assert!(Plano::validate(&i).is_err());
    }

    #[test]
    fn calcular_data_fim_mensal() {
        let d = chrono::NaiveDate::from_ymd_opt(2026, 1, 15).unwrap();
        let fim = Plano::calcular_data_fim(&input_fixo(), d);
        assert_eq!(fim, chrono::NaiveDate::from_ymd_opt(2026, 2, 15).unwrap());
    }

    #[test]
    fn calcular_data_fim_anual_31_jan() {
        let d = chrono::NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        let mut i = input_fixo();
        i.periodicidade = Periodicidade::Anual;
        let fim = Plano::calcular_data_fim(&i, d);
        assert_eq!(fim, chrono::NaiveDate::from_ymd_opt(2027, 1, 31).unwrap());
    }
}
