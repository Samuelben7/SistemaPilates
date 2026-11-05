//! Teste isolado do router (sem DB).
//!
//! Roda: `cargo test -p http --test router_test -- --nocapture`

use axum::{
    body::Body,
    http::{Request, StatusCode},
    routing::get,
    Router,
};
use tower::util::ServiceExt;

async fn hello() -> &'static str {
    "world"
}

async fn hello_id(id: axum::extract::Path<String>) -> String {
    format!("id={}", id.0)
}

fn app() -> Router {
    Router::new()
        .route("/hello", get(hello))
        .route("/hello/{id}", get(hello_id))
}

#[tokio::test]
async fn test_hello() {
    let response = app()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/hello")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    let body = axum::body::to_bytes(response.into_body(), 1024).await.unwrap();
    assert_eq!(&body[..], b"world");
}

#[tokio::test]
async fn test_hello_id() {
    let response = app()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/hello/abc")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    let body = axum::body::to_bytes(response.into_body(), 1024).await.unwrap();
    assert_eq!(&body[..], b"id=abc");
}
