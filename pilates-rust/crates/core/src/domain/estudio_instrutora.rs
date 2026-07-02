//! `EstudioInstrutora` — tabela M2M explícita.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EstudioInstrutora {
    pub id: Option<i64>,
    pub estudio_id: i64,
    pub instrutora_id: i64,
    pub criada_em: DateTime<Utc>,
}
