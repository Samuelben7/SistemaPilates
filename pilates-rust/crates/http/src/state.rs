//! AppState compartilhado entre todos os handlers.

use auth::JwtService;
use cache::redis_client::RedisCache;
use db::DbPool;
use std::sync::Arc;

#[derive(Clone)]
pub struct AppState {
    pub pool: DbPool,
    pub cache: RedisCache,
    pub jwt: JwtService,
}

impl AppState {
    pub fn new(pool: DbPool, cache: RedisCache, jwt: JwtService) -> Self {
        Self { pool, cache, jwt }
    }
}

/// Helper para compartilhar via Arc quando necessário.
pub type SharedState = Arc<AppState>;
