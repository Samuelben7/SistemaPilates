//! `Matricula` — vínculo aluno ↔ atribuição (horário).
//!
//! Regras (`models.py:232-245`):
//! 1. Aluno não pode estar matriculado em outra instrutora no mesmo horário.
//! 2. Capacidade respeitada (count de matrículas < horario.capacidade_por_instrutora).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Matricula {
    pub id: Option<i64>,
    pub aluno_id: i64,
    pub atribuicao_id: i64,
    /// FK opcional para MatriculaPlano.
    pub matricula_plano_id: Option<i64>,
    pub criada_em: DateTime<Utc>,
}

impl Matricula {
    pub fn new(aluno_id: i64, atribuicao_id: i64, matricula_plano_id: Option<i64>) -> Self {
        Self {
            id: None,
            aluno_id,
            atribuicao_id,
            matricula_plano_id,
            criada_em: Utc::now(),
        }
    }
}
