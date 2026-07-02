//! Pool de conexões Postgres.

use anyhow::Context;
use sqlx::postgres::{PgPool, PgPoolOptions};
use std::time::Duration;

#[derive(Clone)]
pub struct DbPool {
    pub inner: PgPool,
}

impl DbPool {
    pub async fn connect(database_url: &str) -> anyhow::Result<Self> {
        let pool = PgPoolOptions::new()
            .max_connections(20)
            .min_connections(2)
            .acquire_timeout(Duration::from_secs(5))
            .connect(database_url)
            .await
            .context("falha ao conectar no Postgres")?;
        Ok(Self { inner: pool })
    }

    pub fn from_existing(pool: PgPool) -> Self {
        Self { inner: pool }
    }
}
