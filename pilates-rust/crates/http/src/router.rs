//! Router principal — montado no `pilates-api/src/main.rs`.

use axum::{
    routing::{get, post},
    Router,
};

pub fn build_router(state: crate::state::AppState) -> Router {
    Router::new().nest("/api", api_routes()).with_state(state)
}

fn api_routes() -> Router<crate::state::AppState> {
    Router::new()
        // === AUTH (Fase 2) ===
        .route("/login", post(crate::handlers::auth::login))
        .route("/register", post(crate::handlers::auth::register))
        .route("/refresh", post(crate::handlers::auth::refresh))
        .route("/logout", post(crate::handlers::auth::logout))
        // === PLANOS (Fase 3) ===
        .route("/planos", get(crate::handlers::planos::list).post(crate::handlers::planos::create))
        .route(
            "/planos/{id}",
            get(crate::handlers::planos::retrieve)
                .patch(crate::handlers::planos::update)
                .delete(crate::handlers::planos::delete),
        )
        // === AULAS MINISTRADAS (Fase 3) ===
        .route(
            "/aulas_ministradas",
            get(crate::handlers::aulas_ministradas::list),
        )
        .route(
            "/aulas_ministradas/registrar_aula",
            post(crate::handlers::aulas_ministradas::registrar),
        )
        .route(
            "/aulas_ministradas/recalcular_valores",
            post(crate::handlers::aulas_ministradas::recalcular_valores),
        )
        .route(
            "/aulas_ministradas/{id}",
            get(crate::handlers::aulas_ministradas::retrieve),
        )
        .route(
            "/aulas_ministradas/{id}/atualizar_status",
            post(crate::handlers::aulas_ministradas::atualizar_status),
        )
        // === MATRICULAS PLANO (Fase 3) ===
        .route(
            "/matriculas_plano",
            get(crate::handlers::matriculas_plano::list).post(crate::handlers::matriculas_plano::create),
        )
        .route(
            "/matriculas_plano/ativas",
            get(crate::handlers::matriculas_plano::ativas),
        )
        .route(
            "/matriculas_plano/{id}",
            get(crate::handlers::matriculas_plano::retrieve)
                .patch(crate::handlers::matriculas_plano::patch)
                .delete(crate::handlers::matriculas_plano::delete),
        )
        .route(
            "/matriculas_plano/{id}/renovar",
            post(crate::handlers::matriculas_plano::renovar),
        )
}
