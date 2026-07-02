//! ContratoService — stubs para Fase 3 (CRUD básico via repos).
//! Implementação completa virá na Fase 4 com queries de vigentes.

use anyhow::Result;
use db::DbPool;

pub struct ContratoService;

impl ContratoService {
    pub async fn list_vigentes(_pool: &DbPool, _estudio_id: i64) -> Result<()> {
        // Implementado em Fase 4 com queries SQL específicas
        Ok(())
    }
}
