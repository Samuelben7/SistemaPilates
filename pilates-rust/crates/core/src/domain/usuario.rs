//! `Usuario` — custom user (substitui `AbstractUser`).
//!
//! Alinhado 1:1 com `app/models.py:41-81` (Django).
//! Email é o USERNAME_FIELD. Username foi removido.

use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

use super::status::TipoUsuario;

/// Representação de domínio do Usuario.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Usuario {
    pub id: Option<i64>,
    pub email: String,
    /// Hash argon2 ou pbkdf2 (nunca retornar para o cliente).
    #[serde(skip_serializing)]
    pub password_hash: String,

    pub first_name: String,
    pub last_name: String,

    pub is_active: bool,
    pub is_staff: bool,
    pub is_superuser: bool,

    pub last_login: Option<DateTime<Utc>>,
    pub date_joined: DateTime<Utc>,

    pub cpf_cnpj: Option<String>,
    pub tipo: TipoUsuario,
    pub data_nascimento: Option<NaiveDate>,

    pub cep: Option<String>,
    pub estado: Option<String>,
    pub bairro: Option<String>,
    pub numero: Option<String>,
    pub complemento: Option<String>,

    /// Path relativo do arquivo em MEDIA_ROOT (não URL).
    pub foto_perfil: Option<String>,

    /// FK para Estudio (somente `tipo=aluno`).
    pub estudio_id: Option<i64>,
}

impl Usuario {
    /// Cria usuário com `is_active=false` (alinhado com `RegisterSerializer` do Django).
    pub fn new_pending(email: String, password_hash: String, tipo: TipoUsuario) -> Self {
        Self {
            id: None,
            email: email.to_lowercase(),
            password_hash,
            first_name: String::new(),
            last_name: String::new(),
            is_active: false,
            is_staff: false,
            is_superuser: false,
            last_login: None,
            date_joined: Utc::now(),
            cpf_cnpj: None,
            tipo,
            data_nascimento: None,
            cep: None,
            estado: None,
            bairro: None,
            numero: None,
            complemento: None,
            foto_perfil: None,
            estudio_id: None,
        }
    }

    pub fn full_name(&self) -> String {
        format!("{} {}", self.first_name, self.last_name)
            .trim()
            .to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_user_is_inactive() {
        let u = Usuario::new_pending(
            "test@x.com".into(),
            "hash".into(),
            TipoUsuario::Aluno,
        );
        assert!(!u.is_active);
        assert_eq!(u.email, "test@x.com");
        assert_eq!(u.tipo, TipoUsuario::Aluno);
    }

    #[test]
    fn email_is_lowercased() {
        let u = Usuario::new_pending(
            "Test@X.COM".into(),
            "hash".into(),
            TipoUsuario::Instrutora,
        );
        assert_eq!(u.email, "test@x.com");
    }
}
