//! Pilates Worker — processador de filas apalis (substitui Celery worker).
//!
//! Stub mínimo da Fase 0. Implementação completa na Fase 5.

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,pilates=debug".into()),
        )
        .init();

    tracing::info!("⚙️  Pilates Rust Worker — stub");
    tracing::info!("Aguardando Fase 5 para jobs reais.");

    tokio::time::sleep(std::time::Duration::from_secs(60)).await;
    Ok(())
}
