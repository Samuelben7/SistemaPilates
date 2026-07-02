//! AuthService — orquestra register/login/activate/refresh/logout.
//!
//! Replica `app/views.py:RegisterView, ActivateView, LoginView, LogoutView`.

use anyhow::{anyhow, Result};
use auth::{
    blacklist, hash_argon2, hash_pbkdf2, needs_rehash, verify, JwtService,
};
use chrono::Utc;
use db::repos::usuario_repo::UsuarioRepo;
use db::repos::Repository;
use db::schema::DbUsuario;
use pilates_core::domain::status::TipoUsuario;
use serde::{Deserialize, Serialize};

use cache::redis_client::RedisCache;
use db::DbPool;

#[derive(Clone)]
pub struct AuthService {
    pub pool: DbPool,
    pub cache: RedisCache,
    pub jwt: JwtService,
}

impl std::fmt::Debug for AuthService {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AuthService")
            .field("pool", &"DbPool")
            .field("cache", &"RedisCache")
            .field("jwt", &"JwtService")
            .finish()
    }
}

impl AuthService {
    pub fn new(pool: DbPool, cache: RedisCache, jwt: JwtService) -> Self {
        Self { pool, cache, jwt }
    }

    /// Register: cria usuário com `is_active=false`, gera estudio se `tipo=estudio`.
    pub async fn register(
        &self,
        email: String,
        password: String,
        tipo: TipoUsuario,
    ) -> Result<RegisterResult> {
        let repo = UsuarioRepo::new(self.pool.inner.clone());

        // Verifica se email já existe
        if repo.find_by_email(&email).await?.is_some() {
            return Err(anyhow!("Email já cadastrado"));
        }

        let hash = hash_argon2(&password)?;
        let now = Utc::now();
        let db_user = DbUsuario {
            id: 0, // ignorado (auto-increment)
            password: hash,
            last_login: None,
            is_superuser: false,
            first_name: String::new(),
            last_name: String::new(),
            is_staff: false,
            is_active: false, // CRÍTICO: alinhado com RegisterView
            date_joined: now,
            email: email.to_lowercase(),
            cpf_cnpj: None,
            tipo: tipo.as_str().to_string(),
            data_nascimento: None,
            cep: None,
            estado: None,
            bairro: None,
            numero: None,
            complemento: None,
            foto_perfil: None,
            estudio_id: None,
        };

        let created = repo.insert(&db_user).await?;

        // Se for tipo=estudio, cria estudio (criado_em)
        // (Fase 3: implementar com transação)

        Ok(RegisterResult {
            user_id: created.id,
            email: created.email,
        })
    }

    /// Login: verifica credenciais, gera access+refresh, retorna payload.
    pub async fn login(&self, email: &str, password: &str) -> Result<LoginResponse> {
        let repo = UsuarioRepo::new(self.pool.inner.clone());
        let user = repo
            .find_by_email(email)
            .await?
            .ok_or_else(|| anyhow!("Credenciais inválidas"))?;

        if !user.is_active {
            return Err(anyhow!("Conta não ativada. Verifique seu email."));
        }

        // Verifica senha (pode ser argon2 ou pbkdf2 legado)
        let ok = verify(&user.password, password)?;
        if !ok {
            return Err(anyhow!("Credenciais inválidas"));
        }

        // Migração transparente: se era pbkdf2, re-hash com argon2
        if needs_rehash(&user.password) {
            let new_hash = hash_argon2(password)?;
            repo.update_password(user.id, &new_hash).await?;
        }

        // Gera tokens
        let tipo = TipoUsuario::from_str(&user.tipo)
            .ok_or_else(|| anyhow!("tipo de usuário inválido: {}", user.tipo))?;
        let (access, refresh, _, _) =
            self.jwt.issue_pair(user.id, &user.email, tipo)?;

        // Atualiza last_login
        sqlx::query("UPDATE usuario SET last_login = $1 WHERE id = $2")
            .bind(Utc::now())
            .bind(user.id)
            .execute(&self.pool.inner)
            .await?;

        Ok(LoginResponse {
            access,
            refresh,
            user_id: user.id,
            email: user.email.clone(),
            first_name: user.first_name.clone(),
            last_name: user.last_name.clone(),
            tipo: user.tipo.clone(),
        })
    }

    /// Ativação de conta (link do email).
    pub async fn activate(&self, user_id: i64) -> Result<()> {
        let repo = UsuarioRepo::new(self.pool.inner.clone());
        repo.activate(user_id).await?;
        Ok(())
    }

    /// Refresh: rotação (novo par + blacklist do refresh antigo).
    pub async fn refresh(&self, refresh_token: &str) -> Result<(String, String)> {
        // Decodifica e valida tipo/exp
        let claims = self.jwt.decode(refresh_token)?;
        if !claims.is_refresh() {
            return Err(anyhow!("Token não é refresh"));
        }
        if blacklist::is_revoked(&self.cache, &claims.jti.to_string()).await? {
            return Err(anyhow!("Refresh token revogado"));
        }
        // Blacklist o antigo
        blacklist::revoke(&self.cache, &claims.jti.to_string(), claims.exp).await?;

        // Carrega user (atual)
        let repo = UsuarioRepo::new(self.pool.inner.clone());
        let user = repo.find(claims.sub).await?.ok_or_else(|| anyhow!("user not found"))?;
        let tipo = TipoUsuario::from_str(&user.tipo)
            .ok_or_else(|| anyhow!("tipo inválido"))?;
        let (access, refresh, _, _) = self.jwt.issue_pair(user.id, &user.email, tipo)?;
        Ok((access, refresh))
    }

    /// Logout: adiciona JTI do refresh à blacklist.
    pub async fn logout(&self, refresh_token: &str) -> Result<()> {
        let claims = self.jwt.decode(refresh_token)?;
        blacklist::revoke(&self.cache, &claims.jti.to_string(), claims.exp).await?;
        Ok(())
    }
}

#[derive(Debug, Serialize)]
pub struct RegisterResult {
    pub user_id: i64,
    pub email: String,
}

#[derive(Debug, Serialize)]
pub struct LoginResponse {
    pub access: String,
    pub refresh: String,
    pub user_id: i64,
    pub email: String,
    pub first_name: String,
    pub last_name: String,
    pub tipo: String,
}

#[derive(Debug, Deserialize)]
pub struct RegisterRequest {
    pub email: String,
    pub password: String,
    pub tipo: String,
    pub cpf_cnpj: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct RefreshRequest {
    pub refresh: String,
}

#[derive(Debug, Serialize)]
pub struct TokenPair {
    pub access: String,
    pub refresh: String,
}
