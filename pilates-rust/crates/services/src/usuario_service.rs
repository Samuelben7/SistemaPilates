//! UsuarioService — regras de negócio (criação com FK estudio, edição, etc).

use anyhow::{anyhow, Result};
use auth::hash_argon2;
use chrono::{Duration, Utc};
use db::{
    repos::{usuario_repo::UsuarioRepo, Repository},
    DbPool,
};
use pilates_core::domain::status::TipoUsuario;

pub struct UsuarioService;

impl UsuarioService {
    /// Cria aluno. Apenas estúdio pode criar.
    pub async fn create_aluno(
        pool: &DbPool,
        estudio_id: i64,
        first_name: impl Into<String>,
        last_name: impl Into<String>,
        email: &str,
        cpf_cnpj: &str,
        password: &str,
    ) -> Result<i64> {
        let hash = hash_argon2(password)?;
        let repo = UsuarioRepo::new(pool.inner.clone());
        let now = chrono::Utc::now();
        let u = db::schema::DbUsuario {
            id: 0,
            password: hash,
            last_login: None,
            is_superuser: false,
            first_name: first_name.into(),
            last_name: last_name.into(),
            is_staff: false,
            is_active: true,
            date_joined: now,
            email: email.to_lowercase(),
            cpf_cnpj: Some(cpf_cnpj.to_string()),
            tipo: TipoUsuario::Aluno.as_str().to_string(),
            data_nascimento: None,
            cep: None,
            estado: None,
            bairro: None,
            numero: None,
            complemento: None,
            foto_perfil: None,
            estudio_id: Some(estudio_id),
            // Aluno entra com senha provisória e é forçado a trocar no 1º login.
            must_change_password: true,
            activation_token: None,
            activation_expires: None,
        };
        let created = repo.create(&u).await?;
        Ok(created.id)
    }

    /// Cria instrutora. Apenas estúdio pode criar.
    /// + Gera `activation_token` (HMAC), marca `is_active=false` e `must_change_password=true`.
    /// Quando ela clicar no link do email, ativa a conta e força a troca de senha no 1º login.
    pub async fn create_instrutora(
        pool: &DbPool,
        estudio_id: i64,
        first_name: impl Into<String>,
        last_name: impl Into<String>,
        email: &str,
        cpf_cnpj: Option<&str>,
        password: &str,
    ) -> Result<(i64, String)> {
        // Senha provisória — a instrutora troca no primeiro login
        let hash = hash_argon2(password)?;
        // Token de ativação (24h)
        let token = uuid::Uuid::new_v4().simple().to_string();
        let expires_at = Utc::now() + Duration::hours(24);
        let now = chrono::Utc::now();

        let mut tx = pool.inner.begin().await?;
        let created = sqlx::query_as::<_, db::schema::DbUsuario>(
            r#"INSERT INTO usuario
                 (password, last_login, is_superuser, first_name, last_name,
                  is_staff, is_active, date_joined, email, cpf_cnpj, tipo,
                  data_nascimento, cep, estado, bairro, numero, complemento,
                  foto_perfil, estudio_id, must_change_password,
                  activation_token, activation_expires)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
               RETURNING *"#,
        )
        .bind(&hash)
        .bind(Option::<chrono::DateTime<Utc>>::None)
        .bind(false)
        .bind(first_name.into())
        .bind(last_name.into())
        .bind(false)
        .bind(false) // is_active=false até clicar no link
        .bind(now)
        .bind(email.to_lowercase())
        .bind(cpf_cnpj.map(String::from))
        .bind(TipoUsuario::Instrutora.as_str())
        .bind(Option::<chrono::NaiveDate>::None)
        .bind(Option::<String>::None)
        .bind(Option::<String>::None)
        .bind(Option::<String>::None)
        .bind(Option::<String>::None)
        .bind(Option::<String>::None)
        .bind(Option::<String>::None)
        .bind(Option::<i64>::None)
        .bind(true) // must_change_password = true
        .bind(&token)
        .bind(expires_at)
        .fetch_one(&mut *tx)
        .await?;

        sqlx::query(
            r#"INSERT INTO estudio_instrutora (estudio_id, instrutora_id, criada_em)
               VALUES ($1, $2, NOW())
               ON CONFLICT (estudio_id, instrutora_id) DO NOTHING"#,
        )
        .bind(estudio_id)
        .bind(created.id)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;

        // TODO Fase F: enfileirar job "instrutoras:enviar_email_ativacao"
        // Por ora logamos a ativação; em produção, Apalis worker chama SMTP.
        tracing::info!(
            "[ACTIVATION] instrutora_id={} email={} token_gerado=true",
            created.id,
            email
        );

        Ok((created.id, token))
    }

    /// Redefine senha (após ativação ou solicitação de reset).
    pub async fn set_password(pool: &DbPool, user_id: i64, new_password: &str) -> Result<()> {
        let hash = auth::hash_argon2(new_password)?;
        let repo = UsuarioRepo::new(pool.inner.clone());
        repo.set_password(user_id, &hash).await?;
        Ok(())
    }

    /// Ativa conta via token (chamado pelo endpoint /confirm-email/<uid>/<token>/).
    pub async fn activate_by_token(pool: &DbPool, token: &str) -> Result<i64> {
        let repo = UsuarioRepo::new(pool.inner.clone());
        let user = repo
            .activate_by_token(token)
            .await?
            .ok_or_else(|| anyhow!("Token inválido ou expirado"))?;
        repo.consume_activation_token(user.id).await?;
        Ok(user.id)
    }
}
