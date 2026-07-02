//! UsuarioService — regras de negócio (criação com FK estudio, edição, etc).

use anyhow::{anyhow, Result};
use auth::hash_argon2;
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
            is_active: true, // criado por estúdio já entra ativo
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
        };
        let created = repo.create(&u).await?;
        Ok(created.id)
    }

    /// Cria instrutora. Apenas estúdio pode criar. Requer criar EstudioInstrutora também.
    pub async fn create_instrutora(
        pool: &DbPool,
        estudio_id: i64,
        first_name: impl Into<String>,
        last_name: impl Into<String>,
        email: &str,
        cpf_cnpj: Option<&str>,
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
            cpf_cnpj: cpf_cnpj.map(String::from),
            tipo: TipoUsuario::Instrutora.as_str().to_string(),
            data_nascimento: None,
            cep: None,
            estado: None,
            bairro: None,
            numero: None,
            complemento: None,
            foto_perfil: None,
            estudio_id: None, // instrutora não tem estudio_id; usa EstudioInstrutora
        };
        let mut tx = pool.inner.begin().await?;
        let created = sqlx::query_as::<_, db::schema::DbUsuario>(
            r#"INSERT INTO usuario
                 (password, last_login, is_superuser, first_name, last_name,
                  is_staff, is_active, date_joined, email, cpf_cnpj, tipo,
                  data_nascimento, cep, estado, bairro, numero, complemento,
                  foto_perfil, estudio_id)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
               RETURNING *"#,
        )
        .bind(&u.password)
        .bind(u.last_login)
        .bind(u.is_superuser)
        .bind(&u.first_name)
        .bind(&u.last_name)
        .bind(u.is_staff)
        .bind(u.is_active)
        .bind(u.date_joined)
        .bind(&u.email)
        .bind(&u.cpf_cnpj)
        .bind(&u.tipo)
        .bind(u.data_nascimento)
        .bind(&u.cep)
        .bind(&u.estado)
        .bind(&u.bairro)
        .bind(&u.numero)
        .bind(&u.complemento)
        .bind(&u.foto_perfil)
        .bind(u.estudio_id)
        .fetch_one(&mut *tx)
        .await?;

        // Vincula à estudio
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
        Ok(created.id)
    }
}
