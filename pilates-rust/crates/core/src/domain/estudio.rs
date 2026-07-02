//! `Estudio` — modelo de domínio.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// Representação de domínio do Estúdio.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Estudio {
    pub id: Option<i64>,
    pub nome: String,
    pub owner_id: i64,
    pub endereco: Option<String>,
    pub cnpj: Option<String>,
    /// Path relativo em MEDIA_ROOT.
    pub logo: Option<String>,
    pub criado_em: DateTime<Utc>,
}

impl Estudio {
    pub fn new(nome: String, owner_id: i64) -> Self {
        Self {
            id: None,
            nome,
            owner_id,
            endereco: None,
            cnpj: None,
            logo: None,
            criado_em: Utc::now(),
        }
    }
}
