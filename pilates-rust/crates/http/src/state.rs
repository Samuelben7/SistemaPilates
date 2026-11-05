//! AppState compartilhado entre todos os handlers.

use auth::JwtService;
use cache::redis_client::RedisCache;
use db::DbPool;
use services::asaas_client::AsaasClient;
use services::email_service::EmailService;
use services::push_queue::PushQueue;
use std::sync::Arc;

#[derive(Clone)]
pub struct AppState {
    pub pool: DbPool,
    pub cache: RedisCache,
    pub jwt: JwtService,
    pub email: EmailService,
    pub push_queue: PushQueue,
    /// Cliente Asaas. `None` se `ASAAS_API_KEY` não estiver configurada
    /// — handlers que dependem dele devem checar antes de chamar.
    pub asaas: Option<AsaasClient>,
}

impl AppState {
    pub fn new(
        pool: DbPool,
        cache: RedisCache,
        jwt: JwtService,
        email: EmailService,
        push_queue: PushQueue,
        asaas: Option<AsaasClient>,
    ) -> Self {
        Self {
            pool,
            cache,
            jwt,
            email,
            push_queue,
            asaas,
        }
    }
}

/// Helper para compartilhar via Arc quando necessário.
pub type SharedState = Arc<AppState>;
