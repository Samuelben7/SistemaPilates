//! `HorarioDisponivel` — slot de horário dentro de um dia.
//!
//! Regras de validação (`clean()` no Django, `models.py:162-185`):
//! 1. `inicio < fim` (já garantido por CHECK constraint, mas validado em código também).
//! 2. Horário entre 00:00 e 23:59.
//! 3. Duração real (em minutos) deve bater com `duracao_minutos`.
//! 4. Sem sobreposição com outros horários do mesmo dia.

use chrono::NaiveTime;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HorarioDisponivel {
    pub id: Option<i64>,
    pub dia_id: i64,
    pub inicio: NaiveTime,
    pub fim: NaiveTime,
    pub duracao_minutos: i32,
    pub capacidade_por_instrutora: i32,
}

impl HorarioDisponivel {
    pub fn new(
        dia_id: i64,
        inicio: NaiveTime,
        fim: NaiveTime,
        duracao_minutos: i32,
        capacidade: i32,
    ) -> Self {
        Self {
            id: None,
            dia_id,
            inicio,
            fim,
            duracao_minutos,
            capacidade_por_instrutora: capacidade,
        }
    }

    /// Calcula duração real em minutos.
    pub fn duracao_real_minutos(&self) -> i64 {
        let secs = (self.fim - self.inicio).num_seconds();
        secs / 60
    }

    /// Validação estrutural (sem query — sem sobreposição).
    pub fn validate_estrutura(&self) -> Result<(), String> {
        if self.inicio >= self.fim {
            return Err("inicio deve ser menor que fim".into());
        }
        if self.duracao_minutos <= 0 {
            return Err("duracao_minutos deve ser positivo".into());
        }
        if self.capacidade_por_instrutora <= 0 {
            return Err("capacidade_por_instrutora deve ser positivo".into());
        }
        if self.duracao_real_minutos() != self.duracao_minutos as i64 {
            return Err(format!(
                "duracao real ({} min) difere de duracao_minutos ({} min)",
                self.duracao_real_minutos(),
                self.duracao_minutos
            ));
        }
        Ok(())
    }

    /// Validação de sobreposição com outro horário do mesmo dia.
    /// Critério: sobrepõe se `outro.inicio < self.fim AND outro.fim > self.inicio`.
    pub fn sobrepoe(&self, outro: &HorarioDisponivel) -> bool {
        outro.inicio < self.fim && outro.fim > self.inicio
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveTime;

    #[test]
    fn duracao_real() {
        let h = HorarioDisponivel::new(
            1,
            NaiveTime::from_hms_opt(8, 0, 0).unwrap(),
            NaiveTime::from_hms_opt(9, 0, 0).unwrap(),
            60,
            4,
        );
        assert_eq!(h.duracao_real_minutos(), 60);
        assert!(h.validate_estrutura().is_ok());
    }

    #[test]
    fn duracao_errada() {
        let h = HorarioDisponivel::new(
            1,
            NaiveTime::from_hms_opt(8, 0, 0).unwrap(),
            NaiveTime::from_hms_opt(9, 30, 0).unwrap(),
            60, // errado: real é 90
            4,
        );
        assert!(h.validate_estrutura().is_err());
    }

    #[test]
    fn inicio_maior_que_fim() {
        let h = HorarioDisponivel::new(
            1,
            NaiveTime::from_hms_opt(10, 0, 0).unwrap(),
            NaiveTime::from_hms_opt(9, 0, 0).unwrap(),
            60,
            4,
        );
        assert!(h.validate_estrutura().is_err());
    }

    #[test]
    fn sobreposicao_direta() {
        let a = HorarioDisponivel::new(
            1,
            NaiveTime::from_hms_opt(8, 0, 0).unwrap(),
            NaiveTime::from_hms_opt(9, 0, 0).unwrap(),
            60,
            4,
        );
        let b = HorarioDisponivel::new(
            1,
            NaiveTime::from_hms_opt(8, 30, 0).unwrap(),
            NaiveTime::from_hms_opt(9, 30, 0).unwrap(),
            60,
            4,
        );
        assert!(a.sobrepoe(&b));
    }

    #[test]
    fn sem_sobreposicao_justaposto() {
        let a = HorarioDisponivel::new(
            1,
            NaiveTime::from_hms_opt(8, 0, 0).unwrap(),
            NaiveTime::from_hms_opt(9, 0, 0).unwrap(),
            60,
            4,
        );
        let b = HorarioDisponivel::new(
            1,
            NaiveTime::from_hms_opt(9, 0, 0).unwrap(),
            NaiveTime::from_hms_opt(10, 0, 0).unwrap(),
            60,
            4,
        );
        assert!(!a.sobrepoe(&b));
    }
}
