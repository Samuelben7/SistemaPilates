//! Files — upload e armazenamento de imagens (foto_perfil, logo).
//!
//! Implementação concreta virá na Fase 3 com multipart.

use anyhow::Result;
use std::path::PathBuf;

pub struct FilesService;

impl FilesService {
    /// Gera path relativo único para um upload.
    pub fn generate_path(prefix: &str, ext: &str) -> String {
        use rand::Rng;
        let mut rng = rand::thread_rng();
        let suffix: String = (0..8)
            .map(|_| {
                let idx = rng.gen_range(0..36);
                if idx < 10 {
                    (b'0' + idx) as char
                } else {
                    (b'a' + idx - 10) as char
                }
            })
            .collect();
        let safe_ext = sanitize_filename::sanitize(ext.trim_start_matches('.'));
        format!("{}/{}.{}", prefix, suffix, safe_ext)
    }

    /// Resolve o path absoluto no filesystem.
    pub fn resolve_abs(media_root: &str, relative: &str) -> PathBuf {
        PathBuf::from(media_root).join(relative)
    }
}
