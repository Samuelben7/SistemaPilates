//! Pilates API — servidor HTTP axum na porta 8000.

use anyhow::Result;
use auth::{JwtConfig, JwtService};
use axum::serve;
use cache::redis_client::RedisCache;
use db::DbPool;
use http::AppState;
use std::net::SocketAddr;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,pilates=debug".into()),
        )
        .init();

    tracing::info!("🏋️  Pilates Rust API iniciando");

    // Carrega env
    let database_url = std::env::var("DATABASE_URL")
        .unwrap_or_else(|_| "postgres://pilates:pilates@localhost:5432/pilates".to_string());
    let redis_url = std::env::var("REDIS_URL")
        .unwrap_or_else(|_| "redis://localhost:6379".to_string());
    let bind_addr: SocketAddr = std::env::var("BIND_ADDR")
        .unwrap_or_else(|_| "0.0.0.0:8000".to_string())
        .parse()?;

    // Conecta DB
    tracing::info!("Conectando no Postgres...");
    let pool = DbPool::connect(&database_url).await?;
    tracing::info!("✅ Postgres conectado");

    // Conecta Redis
    tracing::info!("Conectando no Redis...");
    let cache = RedisCache::connect(&redis_url).await?;
    cache.ping().await?;
    tracing::info!("✅ Redis conectado");

    // JWT
    let jwt_config = JwtConfig::from_env()?;
    let jwt = JwtService::new(jwt_config);
    tracing::info!("✅ JWT configurado (access={}s, refresh={}s)",
        jwt.access_ttl(), jwt.refresh_ttl());

    // AppState
    let state = AppState::new(pool, cache, jwt);

    // Build router
    let app = http::router::build_router(state);
    tracing::info!("✅ Router montado");

    // Bind
    let listener = TcpListener::bind(bind_addr).await?;
    tracing::info!("🚀 Escutando em {}", bind_addr);

    serve(listener, app).await?;
    Ok(())
}
