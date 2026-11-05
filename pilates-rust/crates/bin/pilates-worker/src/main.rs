//! Pilates Worker — consumidor de filas e agendador fora do processo HTTP.

use anyhow::Result;
use cache::redis_client::RedisCache;
use db::DbPool;
use services::push_queue::PushQueue;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,pilates=debug".into()),
        )
        .init();

    let database_url = std::env::var("DATABASE_URL")
        .unwrap_or_else(|_| "postgres://pilates:pilates@localhost:5432/pilates".to_string());
    let redis_url =
        std::env::var("REDIS_URL").unwrap_or_else(|_| "redis://localhost:6379".to_string());

    let pool = DbPool::connect(&database_url).await?;
    let cache = RedisCache::connect(&redis_url).await?;
    cache.ping().await?;
    let queue = PushQueue::connect(&redis_url, cache).await?;

    tracing::info!("Pilates worker conectado; iniciando consumer e scheduler");
    tokio::join!(
        queue.clone().run_consumer(pool.inner.clone()),
        queue.run_scheduler(pool.inner.clone())
    );

    Ok(())
}
