//! `AulaMinistrada` — registro de uma aula.
//!
//! Replica `models.py:596-796` (modelo mais complexo).
//! - `atualizar_campos_por_status()` (já em `StatusAula::flags_por_status`).
//! - `calcular_valores()`: busca ContratoInstrutora vigente do estúdio do plano.
//! - `save()`: se `aula_dada=true`, decrementa `MatriculaPlano.aulas_restantes`.

use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use super::status::StatusAula;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AulaMinistrada {
    pub id: Option<i64>,
    pub matricula_plano_id: i64,
    pub instrutora_id: i64,
    pub atribuicao_id: Option<i64>,
    pub data_aula: NaiveDate,
    pub horario_inicio: NaiveTime,
    pub horario_fim: NaiveTime,
    pub status: StatusAula,
    pub presente: bool,
    pub aula_dada: bool,
    pub permite_reposicao: bool,
    pub valor_aula: Decimal,
    pub valor_base_aula_plano: Decimal,
    pub valor_instrutora: Decimal,
    pub percentual_aplicado: Decimal,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

impl AulaMinistrada {
    /// Sigla curta do status (compat com `get_sigla_status` do Django).
    pub fn sigla_status(&self) -> &'static str {
        self.status.sigla()
    }

    /// Cálculo de `valor_instrutora` baseado no percentual do contrato.
    /// `valor_aula` × percentual / 100.
    pub fn calcular_valor_instrutora(valor_aula: Decimal, percentual: Decimal) -> Decimal {
        if percentual <= Decimal::ZERO {
            Decimal::ZERO
        } else {
            (valor_aula * percentual) / Decimal::from(100)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal_macros::*;

    #[test]
    fn sigla() {
        let a = AulaMinistrada {
            id: Some(1),
            matricula_plano_id: 1,
            instrutora_id: 1,
            atribuicao_id: Some(1),
            data_aula: NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
            horario_inicio: NaiveTime::from_hms_opt(8, 0, 0).unwrap(),
            horario_fim: NaiveTime::from_hms_opt(9, 0, 0).unwrap(),
            status: StatusAula::NaoCompareceu,
            presente: false,
            aula_dada: true,
            permite_reposicao: false,
            valor_aula: dec!(25),
            valor_base_aula_plano: dec!(25),
            valor_instrutora: dec!(10),
            percentual_aplicado: dec!(40),
            observacoes: None,
            criado_em: Utc::now(),
            atualizado_em: Utc::now(),
        };
        assert_eq!(a.sigla_status(), "N");
    }

    #[test]
    fn flags_nao_compareceu() {
        // Conforme port 1:1 do Django (corrige o bug de "presente"):
        // NaoCompareceu → presente=false, aula_dada=true, permite_reposicao=false
        let (presente, aula_dada, permite_reposicao) = StatusAula::NaoCompareceu.flags_por_status();
        assert!(!presente);
        assert!(aula_dada);
        assert!(!permite_reposicao);
    }

    #[test]
    fn flags_finalizada() {
        let (p, a, r) = StatusAula::Finalizada.flags_por_status();
        assert!(p);
        assert!(a);
        assert!(!r);
    }

    #[test]
    fn flags_ausencia_justificada() {
        let (p, a, r) = StatusAula::AusenciaJustificada.flags_por_status();
        assert!(!p);
        assert!(!a);
        assert!(r);
    }

    #[test]
    fn calcular_valor_instrutora() {
        // 25 × 40 / 100 = 10
        let v = AulaMinistrada::calcular_valor_instrutora(dec!(25), dec!(40));
        assert_eq!(v, dec!(10));
    }

    #[test]
    fn calcular_valor_instrutora_zero_percentual() {
        let v = AulaMinistrada::calcular_valor_instrutora(dec!(25), dec!(0));
        assert_eq!(v, dec!(0));
    }
}
