//! AuthService — orquestra register/login/activate/refresh/logout.
//!
//! Replica `app/views.py:RegisterView, ActivateView, LoginView, LogoutView`.

use anyhow::{anyhow, Result};
use auth::{blacklist, hash_argon2, hash_pbkdf2, needs_rehash, verify, JwtService};
use chrono::{Duration, NaiveDate, Utc};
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

fn normalize_registration_email(raw: &str) -> Result<String> {
    let email = raw.trim().to_lowercase();
    let mut parts = email.split("@");
    let local = parts.next().unwrap_or_default();
    let domain = parts.next().unwrap_or_default();
    let valid = !local.is_empty()
        && !domain.is_empty()
        && domain.contains(".")
        && parts.next().is_none()
        && email.len() <= 254
        && !email
            .chars()
            .any(|ch| ch.is_whitespace() || ch.is_control());
    if !valid {
        return Err(anyhow!("Email inválido"));
    }
    Ok(email)
}

fn validate_registration_password(password: &str) -> Result<()> {
    let length = password.chars().count();
    if !(12..=128).contains(&length) {
        return Err(anyhow!("A senha deve ter entre 12 e 128 caracteres"));
    }
    Ok(())
}

/// Retorna uma mensagem se o tenant do usuário estiver suspenso ou fora da
/// carência de 15 dias. Admin da plataforma nunca é bloqueado por esta regra.
/// Não bloqueia usuários sem estúdio (ex.: admin ou dado legado).
pub async fn tenant_access_error(
    pool: &sqlx::PgPool,
    user_id: i64,
    tipo: &str,
    estudio_id: Option<i64>,
) -> Option<String> {
    if tipo == "admin" {
        return None;
    }
    let eid: Option<i64> = if tipo == "estudio" {
        sqlx::query_scalar("SELECT id FROM estudio WHERE owner_id = $1 ORDER BY id LIMIT 1")
            .bind(user_id)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()
    } else if tipo == "instrutora" {
        sqlx::query_scalar("SELECT estudio_id FROM estudio_instrutora WHERE instrutora_id = $1 LIMIT 1")
            .bind(user_id)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()
    } else {
        estudio_id
    };
    let Some(eid) = eid else { return None; };

    let row: Option<(bool, Option<String>, Option<NaiveDate>)> = sqlx::query_as(
        r#"SELECT e.ativo, s.status, s.proxima_cobranca
           FROM estudio e
           LEFT JOIN LATERAL (
             SELECT status, proxima_cobranca
             FROM subscription
             WHERE estudio_id = e.id
               AND status IN ('pendente','ativa','atrasada','trial','bloqueada','cancelada')
             ORDER BY criado_em DESC LIMIT 1
           ) s ON TRUE
           WHERE e.id = $1"#,
    )
    .bind(eid)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();
    let Some((ativo, status, proxima)) = row else { return None; };
    if !ativo {
        return Some("Acesso suspenso: o estúdio está bloqueado. Fale com a plataforma.".into());
    }
    let hoje = (Utc::now() - Duration::hours(3)).date_naive();
    match status.as_deref() {
        Some("bloqueada") | Some("cancelada") => {
            Some("Acesso suspenso: assinatura do estúdio bloqueada.".into())
        }
        Some("atrasada") => {
            if let Some(due) = proxima {
                if due + Duration::days(15) < hoje {
                    return Some("Acesso suspenso: assinatura atrasada há mais de 15 dias.".into());
                }
            }
            None
        }
        Some("trial") => {
            if let Some(due) = proxima {
                if due < hoje {
                    return Some("Acesso suspenso: período de teste encerrado.".into());
                }
            }
            None
        }
        _ => None,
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
        let email = normalize_registration_email(&email)?;
        validate_registration_password(&password)?;
        let repo = UsuarioRepo::new(self.pool.inner.clone());

        // Verifica se email já existe
        if repo.find_by_email(&email).await?.is_some() {
            return Err(anyhow!("Email já cadastrado"));
        }

        let hash = hash_argon2(&password)?;
        let now = Utc::now();
        // Token de confirmação de email (24h).
        let token = uuid::Uuid::new_v4().simple().to_string();
        let expires = now + Duration::hours(24);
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
            must_change_password: false,
            activation_token: Some(token.clone()),
            activation_expires: Some(expires),
        };

        let created = repo.insert(&db_user).await?;

        // tipo=estudio → cria o ESTÚDIO do dono e vincula (usuario.estudio_id).
        // Sem isto, o dono fica sem estúdio e "herda" dados de outro (bug de tenancy).
        if tipo == TipoUsuario::Estudio {
            let nome_estudio = format!(
                "Estúdio de {}",
                created.email.split('@').next().unwrap_or("novo")
            );
            let estudio_id: i64 = sqlx::query_scalar(
                "INSERT INTO estudio (nome, owner_id, criado_em) VALUES ($1, $2, now()) RETURNING id",
            )
            .bind(nome_estudio)
            .bind(created.id)
            .fetch_one(&self.pool.inner)
            .await?;
            sqlx::query("UPDATE usuario SET estudio_id = $1 WHERE id = $2")
                .bind(estudio_id)
                .bind(created.id)
                .execute(&self.pool.inner)
                .await?;
        }

        Ok(RegisterResult {
            user_id: created.id,
            email: created.email,
            activation_token: token,
        })
    }

    /// Login: verifica credenciais, gera access+refresh, retorna payload.
    pub async fn login(&self, email: &str, password: &str) -> Result<LoginResponse> {
        let repo = UsuarioRepo::new(self.pool.inner.clone());
        let normalized_email = email.trim().to_lowercase();
        let user = repo
            .find_by_email(&normalized_email)
            .await?
            .ok_or_else(|| anyhow!("Credenciais inválidas"))?;

        if !user.is_active {
            return Err(anyhow!("Credenciais inválidas"));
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

        if let Some(reason) =
            tenant_access_error(&self.pool.inner, user.id, &user.tipo, user.estudio_id).await
        {
            return Err(anyhow!(reason));
        }

        // Gera tokens
        let tipo = TipoUsuario::from_str(&user.tipo)
            .ok_or_else(|| anyhow!("tipo de usuário inválido: {}", user.tipo))?;
        let (access, refresh, _, _) = self.jwt.issue_pair(user.id, &user.email, tipo)?;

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
        let user = repo
            .find(claims.sub)
            .await?
            .ok_or_else(|| anyhow!("user not found"))?;
        let tipo = TipoUsuario::from_str(&user.tipo).ok_or_else(|| anyhow!("tipo inválido"))?;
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
    pub activation_token: String,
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

#[cfg(test)]
mod validation_tests {
    use super::*;

    #[test]
    fn registration_email_is_normalized_and_validated() {
        assert_eq!(
            normalize_registration_email("  User@Example.COM ").unwrap(),
            "user@example.com"
        );
        assert!(normalize_registration_email("sem-arroba").is_err());
        assert!(normalize_registration_email("a@localhost").is_err());
        assert!(normalize_registration_email("a@@example.com").is_err());
    }

    #[test]
    fn registration_password_has_safe_bounds() {
        assert!(validate_registration_password("longa-segura-123").is_ok());
        assert!(validate_registration_password("curta").is_err());
        assert!(validate_registration_password(&"x".repeat(129)).is_err());
    }
}
