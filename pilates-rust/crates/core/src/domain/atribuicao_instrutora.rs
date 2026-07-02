//! `AtribuicaoInstrutora` — vínculo instrutora ↔ horário.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AtribuicaoInstrutora {
    pub id: Option<i64>,
    pub instrutora_id: i64,
    pub horario_id: i64,
    pub criada_em: DateTime<Utc>,
}

impl AtribuicaoInstrutora {
    pub fn new(instrutora_id: i64, horario_id: i64) -> Self {
        Self {
            id: None,
            instrutora_id,
            horario_id,
            criada_em: Utc::now(),
        }
    }
}
