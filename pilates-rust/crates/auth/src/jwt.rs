//! JWT — encode/decode compat com SimpleJWT.
//!
//! Access token: 15 min
//! Refresh token: 7 dias, com rotação + blacklist no Redis.

use anyhow::{anyhow, Context, Result};
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use pilates_core::domain::status::TipoUsuario;

/// Claims do JWT (compat com SimpleJWT do Django).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: i64,        // user_id
    pub email: String,
    pub tipo: String,    // "estudio" | "instrutora" | "aluno"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estudio: Option<i64>,  // estudio_id do usuário (None para aluno)
    pub jti: Uuid,
    pub iat: i64,        // issued at (epoch)
    pub exp: i64,        // expiration (epoch)
    pub kind: String,    // "access" | "refresh"
}

impl Claims {
    pub fn new_access(user_id: i64, email: &str, tipo: TipoUsuario, ttl_secs: i64) -> Self {
        Self::new_access_with_estudio(user_id, email, tipo, None, ttl_secs)
    }

    pub fn new_access_with_estudio(
        user_id: i64,
        email: &str,
        tipo: TipoUsuario,
        estudio: Option<i64>,
        ttl_secs: i64,
    ) -> Self {
        let now = Utc::now();
        Self {
            sub: user_id,
            email: email.to_string(),
            tipo: tipo.as_str().to_string(),
            estudio,
            jti: Uuid::new_v4(),
            iat: now.timestamp(),
            exp: (now + Duration::seconds(ttl_secs)).timestamp(),
            kind: "access".to_string(),
        }
    }

    pub fn new_refresh(user_id: i64, email: &str, tipo: TipoUsuario, ttl_secs: i64) -> Self {
        let now = Utc::now();
        Self {
            sub: user_id,
            email: email.to_string(),
            tipo: tipo.as_str().to_string(),
            estudio: None,
            jti: Uuid::new_v4(),
            iat: now.timestamp(),
            exp: (now + Duration::seconds(ttl_secs)).timestamp(),
            kind: "refresh".to_string(),
        }
    }

    pub fn is_access(&self) -> bool {
        self.kind == "access"
    }

    pub fn is_refresh(&self) -> bool {
        self.kind == "refresh"
    }
}

#[derive(Clone)]
pub struct JwtConfig {
    pub secret: String,
    pub access_ttl_secs: i64,
    pub refresh_ttl_secs: i64,
}

impl JwtConfig {
    pub fn from_env() -> Result<Self> {
        let secret = std::env::var("JWT_SECRET")
            .context("JWT_SECRET não definido")?;
        if secret.len() < 32 {
            return Err(anyhow!("JWT_SECRET deve ter >= 32 bytes"));
        }
        let access_ttl_secs = std::env::var("JWT_ACCESS_TTL")
            .unwrap_or_else(|_| "900".to_string())
            .parse()
            .context("JWT_ACCESS_TTL inválido")?;
        let refresh_ttl_secs = std::env::var("JWT_REFRESH_TTL")
            .unwrap_or_else(|_| "604800".to_string())
            .parse()
            .context("JWT_REFRESH_TTL inválido")?;
        Ok(Self {
            secret,
            access_ttl_secs,
            refresh_ttl_secs,
        })
    }
}

pub struct JwtService {
    config: JwtConfig,
    enc: EncodingKey,
    dec: DecodingKey,
}

impl Clone for JwtService {
    fn clone(&self) -> Self {
        Self {
            config: self.config.clone(),
            enc: EncodingKey::from_secret(self.config.secret.as_bytes()),
            dec: DecodingKey::from_secret(self.config.secret.as_bytes()),
        }
    }
}

impl JwtService {
    pub fn new(config: JwtConfig) -> Self {
        let enc = EncodingKey::from_secret(config.secret.as_bytes());
        let dec = DecodingKey::from_secret(config.secret.as_bytes());
        Self { config, enc, dec }
    }

    pub fn access_ttl(&self) -> i64 {
        self.config.access_ttl_secs
    }

    pub fn refresh_ttl(&self) -> i64 {
        self.config.refresh_ttl_secs
    }

    /// Gera par (access, refresh) para o usuário.
    pub fn issue_pair(
        &self,
        user_id: i64,
        email: &str,
        tipo: TipoUsuario,
    ) -> Result<(String, String, Claims, Claims)> {
        let access = Claims::new_access(user_id, email, tipo, self.config.access_ttl_secs);
        let refresh = Claims::new_refresh(user_id, email, tipo, self.config.refresh_ttl_secs);
        let access_token = self.encode(&access)?;
        let refresh_token = self.encode(&refresh)?;
        Ok((access_token, refresh_token, access, refresh))
    }

    pub fn encode(&self, claims: &Claims) -> Result<String> {
        encode(&Header::default(), claims, &self.enc).context("falha ao encodar JWT")
    }

    pub fn decode(&self, token: &str) -> Result<Claims> {
        let mut validation = Validation::default();
        validation.leeway = 5; // 5s tolerância
        let data = decode::<Claims>(token, &self.dec, &validation)
            .context("JWT inválido ou expirado")?;
        Ok(data.claims)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg() -> JwtConfig {
        JwtConfig {
            secret: "x".repeat(64),
            access_ttl_secs: 900,
            refresh_ttl_secs: 604800,
        }
    }

    #[test]
    fn issue_and_decode() {
        let svc = JwtService::new(cfg());
        let (access, refresh, ac, rc) = svc
            .issue_pair(42, "a@b.com", TipoUsuario::Estudio)
            .unwrap();
        assert!(ac.is_access());
        assert!(rc.is_refresh());
        let decoded = svc.decode(&access).unwrap();
        assert_eq!(decoded.sub, 42);
        assert_eq!(decoded.email, "a@b.com");
        assert_eq!(decoded.tipo, "estudio");
        let decoded_r = svc.decode(&refresh).unwrap();
        assert!(decoded_r.is_refresh());
    }

    #[test]
    fn decode_rejects_tampered() {
        let svc = JwtService::new(cfg());
        let (token, _, _, _) = svc.issue_pair(1, "a@b.com", TipoUsuario::Aluno).unwrap();
        let tampered = format!("{}x", token);
        assert!(svc.decode(&tampered).is_err());
    }
}
