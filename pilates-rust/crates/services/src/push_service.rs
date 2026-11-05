//! PushService — envio de notificações via Expo Push API.
//!
//! O app (Expo) registra o token; aqui enviamos para
//! https://exp.host/--/api/v2/push/send (que entrega via FCM/APNs).

use anyhow::Result;
use sqlx::PgPool;

/// Envia um push para os tokens informados.
pub async fn send_push(
    tokens: &[String],
    title: &str,
    body: &str,
    data: serde_json::Value,
) -> Result<()> {
    if tokens.is_empty() {
        return Ok(());
    }
    let messages: Vec<_> = tokens
        .iter()
        .map(|t| {
            // `_displayInForeground: true` faz a notificação aparecer mesmo
            // com o app em primeiro plano (essencial p/ iOS, onde o
            // comportamento padrão é silencioso em foreground).
            // `subtitle` aparece logo abaixo do title no iOS 10+ — ideal
            // pra mostrar o nome do estúdio/remetente.
            let category_id = data
                .get("category_id")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let mut message = serde_json::json!({
                "to": t,
                "title": title,
                "body": body,
                "data": data,
                "sound": "default",
                "priority": "high",
                "channelId": "default",
                "_displayInForeground": true,
                "subtitle": "mova",
            });
            // Categorias habilitam botões de ação (ex.: Confirmar presença)
            // no iOS/Android. O app registra a categoria com esse identificador.
            if let Some(category_id) = category_id {
                message["categoryId"] = serde_json::json!(category_id);
            }
            message
        })
        .collect();

    let client = reqwest::Client::new();
    match client
        .post("https://exp.host/--/api/v2/push/send")
        .json(&messages)
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            tracing::info!("[PUSH] enviado para {} device(s): {}", tokens.len(), title);
        }
        Ok(resp) => tracing::error!("[PUSH] Expo respondeu {}", resp.status()),
        Err(e) => tracing::error!("[PUSH] falha ao enviar: {e}"),
    }
    Ok(())
}

/// Busca os tokens de um usuário e envia (fire-and-forget nos handlers).
pub async fn send_to_user(
    pool: &PgPool,
    user_id: i64,
    title: &str,
    body: &str,
    data: serde_json::Value,
) -> Result<()> {
    let tokens: Vec<String> =
        sqlx::query_scalar("SELECT token FROM push_token WHERE usuario_id = $1")
            .bind(user_id)
            .fetch_all(pool)
            .await
            .unwrap_or_default();
    send_push(&tokens, title, body, data).await
}
