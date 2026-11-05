//! Cliente mínimo da TotalPass (Auth, Webhook e Booking).
//!
//! Não guarda credenciais: recebe as chaves já descriptografadas pelo chamador.
//! O JWT da TotalPass vale 24h; para operações administrativas pontuais
//! autenticamos na hora. Um worker pode reutilizar o token depois.

use anyhow::{anyhow, Context, Result};
use reqwest::Client;
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct TotalPassClient {
    http: Client,
    staging: bool,
    place_api_key: String,
    partner_api_key: String,
}

impl TotalPassClient {
    pub fn new(place_api_key: String, partner_api_key: String, staging: bool) -> Self {
        Self {
            http: Client::builder()
                .timeout(Duration::from_secs(25))
                .build()
                .unwrap_or_default(),
            staging,
            place_api_key,
            partner_api_key,
        }
    }

    fn gym_base(&self) -> &'static str {
        if self.staging {
            "https://gym-service-api.staging.totalpass.com"
        } else {
            "https://gym-service-api.totalpass.com"
        }
    }

    fn booking_base(&self) -> &'static str {
        if self.staging {
            "https://booking-api.staging.totalpass.com"
        } else {
            "https://booking-api.totalpass.com"
        }
    }

    /// POST /partner/auth. Devolve o JWT de 24h.
    pub async fn authenticate(&self) -> Result<String> {
        let response = self
            .http
            .post(format!("{}/partner/auth", self.gym_base()))
            .json(&json!({
                "place_api_key": self.place_api_key,
                "partner_api_key": self.partner_api_key,
            }))
            .send()
            .await
            .context("falha ao autenticar na TotalPass")?;

        let status = response.status();
        let body: Value = response.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            return Err(anyhow!("TotalPass auth {}: {}", status, body));
        }
        body["token"]
            .as_str()
            .map(str::to_string)
            .ok_or_else(|| anyhow!("TotalPass auth não retornou token: {body}"))
    }

    async fn get_with_token(&self, url: String, token: &str) -> Result<Value> {
        let r = self
            .http
            .get(url)
            .bearer_auth(token)
            .send()
            .await
            .context("falha no GET TotalPass")?;
        let status = r.status();
        let body: Value = r.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            return Err(anyhow!("TotalPass GET {}: {}", status, body));
        }
        Ok(body)
    }

    async fn send_with_token(
        &self,
        method: reqwest::Method,
        url: String,
        token: &str,
        body: Option<Value>,
    ) -> Result<Value> {
        let mut req = self.http.request(method, url).bearer_auth(token);
        if let Some(body) = body {
            req = req.json(&body);
        }
        let r = req.send().await.context("falha no POST/PUT TotalPass")?;
        let status = r.status();
        let value: Value = r.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            return Err(anyhow!("TotalPass {}: {}", status, value));
        }
        Ok(value)
    }

    /// Lista os webhooks já registrados no place.
    pub async fn list_webhooks(&self) -> Result<Value> {
        let token = self.authenticate().await?;
        self.get_with_token(format!("{}/partner/webhook/get", self.gym_base()), &token)
            .await
    }

    /// Cria ou atualiza o webhook CHECKIN. A API da TotalPass tem endpoints
    /// distintos para create/update; este método tenta listar antes para não
    /// duplicar o registro.
    pub async fn ensure_checkin_webhook(&self, webhook_url: &str) -> Result<Value> {
        let token = self.authenticate().await?;
        let current = self
            .get_with_token(format!("{}/partner/webhook/get", self.gym_base()), &token)
            .await
            .unwrap_or(Value::Null);
        let exists = current["webhooks"]
            .as_array()
            .map(|arr| {
                arr.iter().any(|w| {
                    w["webhook_type"].as_str() == Some("CHECKIN")
                        && w["webhook_url"].as_str() == Some(webhook_url)
                })
            })
            .unwrap_or(false);

        let path = if exists {
            "/partner/webhook/update"
        } else {
            "/partner/webhook/create"
        };
        let method = if exists {
            reqwest::Method::PUT
        } else {
            reqwest::Method::POST
        };
        self.send_with_token(
            method,
            format!("{}{}", self.gym_base(), path),
            &token,
            Some(json!({
                "webhook_url": webhook_url,
                "webhook_type": "CHECKIN",
            })),
        )
        .await
    }

    /// GET /partner/plans no host de booking.
    pub async fn list_plans(&self) -> Result<Value> {
        let token = self.authenticate().await?;
        self.get_with_token(format!("{}/partner/plans", self.booking_base()), &token)
            .await
    }

    /// POST /partner/event-occurrence (occurrence individual, sem recorrência).
    pub async fn create_occurrence(&self, body: Value) -> Result<Value> {
        let token = self.authenticate().await?;
        self.send_with_token(
            reqwest::Method::POST,
            format!("{}/partner/event-occurrence", self.booking_base()),
            &token,
            Some(body),
        )
        .await
    }

    /// PUT /partner/event-occurrence/{uuid}/slot.
    pub async fn update_occurrence_slots(&self, occurrence_uuid: &str, slots: i32) -> Result<Value> {
        let token = self.authenticate().await?;
        self.send_with_token(
            reqwest::Method::PUT,
            format!(
                "{}/partner/event-occurrence/{}/slot",
                self.booking_base(),
                occurrence_uuid
            ),
            &token,
            Some(json!({ "slots": slots })),
        )
        .await
    }

    /// GET /partner/slot — reservas do lugar.
    pub async fn list_slots(&self, query: &str) -> Result<Value> {
        let token = self.authenticate().await?;
        let url = if query.is_empty() {
            format!("{}/partner/slot", self.booking_base())
        } else {
            format!("{}/partner/slot?{}", self.booking_base(), query)
        };
        self.get_with_token(url, &token).await
    }

    /// PUT /partner/slot/confirmSlot/{slot_id}.
    pub async fn confirm_slot(&self, slot_id: &str, state: &str, reason: Option<&str>) -> Result<Value> {
        let token = self.authenticate().await?;
        let mut body = json!({ "state": state });
        if let Some(reason) = reason {
            body["reason"] = json!(reason);
        }
        self.send_with_token(
            reqwest::Method::PUT,
            format!(
                "{}/partner/slot/confirmSlot/{}",
                self.booking_base(),
                slot_id
            ),
            &token,
            Some(body),
        )
        .await
    }
}
