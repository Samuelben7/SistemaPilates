//! Geradores de chaves de cache tipadas.
//!
//! Substitui os helpers de `app/cache.py`. Os TTLs seguem os valores do Django:
//! - dashboard: 1h
//! - estatisticas: 15min
//! - agenda_instrutora: 30min
//! - relatorio_instrutora: 2h
//! - aniversarios: 1h
//!
//! Todas as chaves têm o prefixo `pilates:` (como `KEY_PREFIX='pilates'` do Django).

pub const PREFIX: &str = "pilates";

/// TTLs (compat com Django).
pub mod ttl {
    use std::time::Duration;
    pub const DASHBOARD: Duration = Duration::from_secs(3600); // 1h
    pub const ESTATISTICAS: Duration = Duration::from_secs(900); // 15min
    pub const AGENDA: Duration = Duration::from_secs(1800); // 30min
    pub const RELATORIO: Duration = Duration::from_secs(7200); // 2h
    pub const ANIVERSARIOS: Duration = Duration::from_secs(3600); // 1h
}

pub fn dashboard_key(estudio_id: i64, ano: i32, mes: u32) -> String {
    format!("{}:dashboard_financeiro_{}_{:04}_{:02}", PREFIX, estudio_id, ano, mes)
}

pub fn estatisticas_key(estudio_id: i64) -> String {
    format!("{}:estatisticas_atendimentos_{}", PREFIX, estudio_id)
}

pub fn agenda_instrutora_key(instrutora_id: i64) -> String {
    format!("{}:agenda_instrutora_{}", PREFIX, instrutora_id)
}

pub fn relatorio_instrutora_key(instrutora_id: i64, ano: i32, mes: u32) -> String {
    format!("{}:relatorio_instrutora_{}_{:04}_{:02}", PREFIX, instrutora_id, ano, mes)
}

pub fn aniversarios_key(estudio_id: i64, yyyymmdd: &str) -> String {
    format!("{}:aniversarios_{}_{}", PREFIX, estudio_id, yyyymmdd)
}

/// Chave para blacklist de JWT (JTI).
pub fn jwt_blacklist_key(jti: &str) -> String {
    format!("{}:jwt:blacklist:{}", PREFIX, jti)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_contain_prefix() {
        let k = dashboard_key(42, 2026, 7);
        assert!(k.starts_with("pilates:"));
        assert!(k.contains("42"));
        assert!(k.contains("2026"));
    }

    #[test]
    fn aniversario_yyyymmdd() {
        let k = aniversarios_key(1, "20260702");
        assert_eq!(k, "pilates:aniversarios_1_20260702");
    }
}
