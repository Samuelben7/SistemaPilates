//! UsuarioRepo — CRUD básico do Usuario.
//!
//! Implementação completa de queries virá na Fase 3.
//! Aqui fica apenas a struct + um exemplo de uso do trait.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbUsuario;

/// Repo de Usuario. Queries específicas em `db::queries::usuario` (Fase 3).
pub struct UsuarioRepo {
    ctx: RepoCtx,
}

impl UsuarioRepo {
    pub fn new(pool: PgPool) -> Self {
        Self {
            ctx: RepoCtx::new(pool),
        }
    }

    /// Busca por email (case-insensitive graças ao CITEXT).
    pub async fn find_by_email(&self, email: &str) -> Result<Option<DbUsuario>, sqlx::Error> {
        sqlx::query_as::<_, DbUsuario>(
            "SELECT * FROM usuario WHERE email = $1"
        )
        .bind(email)
        .fetch_optional(&self.ctx.pool)
        .await
    }

    /// Lista usuários por tipo.
    pub async fn list_by_tipo(&self, tipo: &str) -> Result<Vec<DbUsuario>, sqlx::Error> {
        sqlx::query_as::<_, DbUsuario>(
            "SELECT * FROM usuario WHERE tipo = $1 ORDER BY first_name, last_name"
        )
        .bind(tipo)
        .fetch_all(&self.ctx.pool)
        .await
    }

    /// Lista alunos de um estúdio.
    pub async fn list_alunos_by_estudio(
        &self,
        estudio_id: i64,
    ) -> Result<Vec<DbUsuario>, sqlx::Error> {
        sqlx::query_as::<_, DbUsuario>(
            "SELECT * FROM usuario WHERE tipo = 'aluno' AND estudio_id = $1 ORDER BY first_name"
        )
        .bind(estudio_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    /// Insere novo usuário.
    pub async fn insert(&self, u: &DbUsuario) -> Result<DbUsuario, sqlx::Error> {
        sqlx::query_as::<_, DbUsuario>(
            r#"
            INSERT INTO usuario (
                password, last_login, is_superuser, first_name, last_name,
                is_staff, is_active, date_joined, email, cpf_cnpj, tipo,
                data_nascimento, cep, estado, bairro, numero, complemento,
                foto_perfil, estudio_id, must_change_password,
                activation_token, activation_expires
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
            RETURNING *
            "#,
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
        .bind(u.must_change_password)
        .bind(&u.activation_token)
        .bind(u.activation_expires)
        .fetch_one(&self.ctx.pool)
        .await
    }

    /// Marca `must_change_password=false` (após usuário redefinir).
    pub async fn clear_must_change_password(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE usuario SET must_change_password = FALSE WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }

    /// Atualiza senha (já com hash pronto).
    pub async fn set_password(&self, id: i64, new_hash: &str) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE usuario SET password = $1, must_change_password = FALSE WHERE id = $2")
            .bind(new_hash)
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }

    /// Ativa conta via token HMAC.
    pub async fn activate_by_token(&self, token: &str) -> Result<Option<DbUsuario>, sqlx::Error> {
        sqlx::query_as::<_, DbUsuario>(
            "SELECT * FROM usuario
             WHERE activation_token = $1 AND activation_expires > NOW()
             LIMIT 1",
        )
        .bind(token)
        .fetch_optional(&self.ctx.pool)
        .await
    }

    /// Consome o token (limpa activation_token) e ativa.
    pub async fn consume_activation_token(&self, user_id: i64) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE usuario SET is_active = TRUE, activation_token = NULL,
             activation_expires = NULL WHERE id = $1",
        )
        .bind(user_id)
        .execute(&self.ctx.pool)
        .await?;
        Ok(())
    }

    /// Atualiza senha (após re-hash no login).
    pub async fn update_password(&self, id: i64, new_hash: &str) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE usuario SET password = $1 WHERE id = $2")
            .bind(new_hash)
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }

    /// Marca `is_active=true` (ativação por email).
    pub async fn activate(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE usuario SET is_active = TRUE WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}

// Implementação do trait genérico (CRUD básico) para Usuario.
#[async_trait]
impl Repository<DbUsuario, i64> for UsuarioRepo {
    async fn find(&self, id: i64) -> Result<Option<DbUsuario>, sqlx::Error> {
        sqlx::query_as::<_, DbUsuario>("SELECT * FROM usuario WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    async fn list(&self) -> Result<Vec<DbUsuario>, sqlx::Error> {
        sqlx::query_as::<_, DbUsuario>("SELECT * FROM usuario ORDER BY id LIMIT 1000")
            .fetch_all(&self.ctx.pool)
            .await
    }

    async fn create(&self, entity: &DbUsuario) -> Result<DbUsuario, sqlx::Error> {
        self.insert(entity).await
    }

    async fn update(&self, entity: &DbUsuario) -> Result<DbUsuario, sqlx::Error> {
        sqlx::query_as::<_, DbUsuario>(
            r#"
            UPDATE usuario SET
                first_name = $2, last_name = $3, cpf_cnpj = $4, tipo = $5,
                data_nascimento = $6, cep = $7, estado = $8, bairro = $9,
                numero = $10, complemento = $11, foto_perfil = $12,
                estudio_id = $13, is_active = $14
            WHERE id = $1
            RETURNING *
            "#,
        )
        .bind(entity.id)
        .bind(&entity.first_name)
        .bind(&entity.last_name)
        .bind(&entity.cpf_cnpj)
        .bind(&entity.tipo)
        .bind(entity.data_nascimento)
        .bind(&entity.cep)
        .bind(&entity.estado)
        .bind(&entity.bairro)
        .bind(&entity.numero)
        .bind(&entity.complemento)
        .bind(&entity.foto_perfil)
        .bind(entity.estudio_id)
        .bind(entity.is_active)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM usuario WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
