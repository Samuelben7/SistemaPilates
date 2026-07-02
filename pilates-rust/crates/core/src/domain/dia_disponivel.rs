//! `DiaDisponivel` — dia da semana ativo/inativo por estúdio.

use serde::{Deserialize, Serialize};

use super::status::DiaSemana;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiaDisponivel {
    pub id: Option<i64>,
    pub estudio_id: i64,
    pub dia_semana: DiaSemana,
    pub ativo: bool,
}

impl DiaDisponivel {
    pub fn new(estudio_id: i64, dia_semana: DiaSemana) -> Self {
        Self {
            id: None,
            estudio_id,
            dia_semana,
            ativo: true,
        }
    }
}
