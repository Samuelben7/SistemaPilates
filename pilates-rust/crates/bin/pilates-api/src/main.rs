//! Pilates API — servidor HTTP axum na porta 8000.

use anyhow::Result;
use auth::{JwtConfig, JwtService};
use axum::{
    http::{header, HeaderValue, Method},
    Router,
};
use cache::redis_client::RedisCache;
use db::DbPool;
use http::AppState;
use std::net::SocketAddr;
use tokio::net::TcpListener;
use tower_http::cors::{AllowOrigin, CorsLayer};

fn cors_layer() -> Result<CorsLayer> {
    let configured = std::env::var("ALLOWED_ORIGINS")
        .unwrap_or_else(|_| "https://mova.yoursystem.dev.br".to_string());
    let configured = configured.trim();

    let layer = CorsLayer::new()
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
            Method::HEAD,
        ])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE, header::ACCEPT]);

    if configured == "*" {
        tracing::warn!("ALLOWED_ORIGINS=*; use apenas em desenvolvimento");
        return Ok(layer.allow_origin(AllowOrigin::any()));
    }

    let origins = configured
        .split(',')
        .map(str::trim)
        .filter(|origin| !origin.is_empty())
        .map(str::parse::<HeaderValue>)
        .collect::<Result<Vec<_>, _>>()?;

    if origins.is_empty() {
        anyhow::bail!("ALLOWED_ORIGINS não pode ser vazio");
    }

    Ok(layer.allow_origin(AllowOrigin::list(origins)))
}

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
    let redis_url =
        std::env::var("REDIS_URL").unwrap_or_else(|_| "redis://localhost:6379".to_string());
    let bind_addr: SocketAddr = std::env::var("BIND_ADDR")
        .unwrap_or_else(|_| "0.0.0.0:8000".to_string())
        .parse()?;

    // Conecta DB
    tracing::info!("Conectando no Postgres...");
    let pool = DbPool::connect(&database_url).await?;
    tracing::info!("✅ Postgres conectado");
    tracing::info!("Aplicando migrations pendentes...");
    sqlx::migrate!("../../../migrations")
        .run(&pool.inner)
        .await?;
    tracing::info!("✅ Migrations em dia");

    // Conecta Redis
    tracing::info!("Conectando no Redis...");
    let cache = RedisCache::connect(&redis_url).await?;
    cache.ping().await?;
    tracing::info!("✅ Redis conectado");

    // JWT
    let jwt_config = JwtConfig::from_env()?;
    let jwt = JwtService::new(jwt_config);
    tracing::info!(
        "✅ JWT configurado (access={}s, refresh={}s)",
        jwt.access_ttl(),
        jwt.refresh_ttl()
    );

    // Email (SMTP via lettre; modo mock se SMTP_* vazio)
    let email = services::email_service::EmailService::from_env();
    tracing::info!("✅ EmailService: {:?}", email);

    // Fila de push (Redis) + consumidor + agendador
    let push_queue = services::push_queue::PushQueue::connect(&redis_url, cache.clone()).await?;
    tracing::info!("✅ Push queue conectada (consumidor executado no pilates-worker)");

    // Asaas (opcional — só ativa se ASAAS_API_KEY estiver no .env)
    let asaas = services::asaas_client::AsaasClient::from_env().ok();
    if asaas.is_some() {
        tracing::info!("💳 Asaas configurado");
    } else {
        tracing::info!(
            "ℹ️  Asaas NÃO configurado (ASAAS_API_KEY ausente) — recursos de billing desabilitados"
        );
    }

    // AppState
    let state = AppState::new(pool, cache, jwt, email, push_queue, asaas);
    let auth_state = state.clone();

    // Diretório de mídia (fotos de perfil, logos) servido em /media.
    let media_root = std::env::var("MEDIA_ROOT").unwrap_or_else(|_| "./media".to_string());
    std::fs::create_dir_all(format!("{}/perfil", media_root)).ok();
    tracing::info!("🖼️  Media servida em /media (root: {})", media_root);

    // Build router com autenticação fail-closed, CORS, trace e fallback 404.
    let app: Router = http::router::build_router(state)
        .nest_service("/media", tower_http::services::ServeDir::new(&media_root))
        .layer(axum::extract::DefaultBodyLimit::max(10 * 1024 * 1024))
        .layer(axum::middleware::from_fn_with_state(
            auth_state,
            http::middleware::require_api_auth,
        ))
        .layer(cors_layer()?)
        .layer(tower_http::trace::TraceLayer::new_for_http())
        .fallback(|req: axum::http::Request<axum::body::Body>| async move {
            let method = req.method().to_string();
            let path = req.uri().path().to_string();
            tracing::warn!("404 fallback acionado para {} {}", method, path);
            let body = serde_json::json!({
                "error": "Not Found",
                "method": method,
                "path": path,
            });
            (
                axum::http::StatusCode::NOT_FOUND,
                [("content-type", "application/json")],
                axum::Json(body),
            )
        });

    tracing::info!("✅ Router montado (auth fail-closed + CORS + fallback JSON 404)");

    // Bind
    let listener = TcpListener::bind(bind_addr).await?;
    tracing::info!("🚀 Escutando em {}", bind_addr);

    axum::serve(listener, app).await?;
    Ok(())
}
