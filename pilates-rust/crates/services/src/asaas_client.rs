//! Cliente HTTP do Asaas (sandbox + produção).
//!
//! Endpoints cobertos:
//! - `POST /v3/customers`            → cria cliente
//! - `GET  /v3/customers/{id}`        → busca cliente
//! - `POST /v3/subscriptions`        → cria assinatura (assinatura recorrente)
//! - `GET  /v3/subscriptions/{id}`   → busca assinatura
//! - `DELETE /v3/subscriptions/{id}`  → cancela assinatura
//! - `GET  /v3/subscriptions/{id}/payments`  → lista cobranças
//! - `POST /v3/payments`              → cria cobrança avulsa (PIX/Boleto/Cartão)
//! - `GET  /v3/payments/{id}`         → busca cobrança
//!
//! Auth: header `access_token: <ASAAS_API_KEY>`.
//! Base URL: `https://api.asaas.com/` (produção) ou `https://sandbox.asaas.com/api/v3` (sandbox).
//!
//! Variáveis de ambiente (lidas em `AsaasClient::from_env`):
//!   ASAAS_API_KEY          — chave de API
//!   ASAAS_ENV               — "sandbox" (default) ou "production"
//!   ASAAS_WEBHOOK_TOKEN     — token de validação dos webhooks (opcional)

use anyhow::{anyhow, Context, Result};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct AsaasClient {
    http: Client,
    base_url: String,
    api_key: String,
    #[allow(dead_code)]
    webhook_token: Option<String>,
}

impl AsaasClient {
    pub fn new(api_key: String, sandbox: bool, webhook_token: Option<String>) -> Self {
        let base = if sandbox {
            "https://sandbox.asaas.com/api/v3"
        } else {
            "https://api.asaas.com/v3"
        };
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_default();
        Self { http, base_url: base.to_string(), api_key, webhook_token }
    }

    pub fn from_env() -> Result<Self> {
        let api_key = std::env::var("ASAAS_API_KEY")
            .context("ASAAS_API_KEY não definida no .env")?;
        let env = std::env::var("ASAAS_ENV").unwrap_or_else(|_| "sandbox".into());
        let sandbox = env != "production";
        let webhook_token = std::env::var("ASAAS_WEBHOOK_TOKEN").ok();
        Ok(Self::new(api_key, sandbox, webhook_token))
    }

    /// Ping rápido pra validar chave.
    pub async fn ping(&self) -> Result<String> {
        let r = self.http.get(format!("{}/myAccount", self.base_url))
            .header("access_token", &self.api_key)
            .send().await
            .context("falha no ping Asaas")?;
        let body: serde_json::Value = r.json().await?;
        Ok(body["name"].as_str().unwrap_or("").to_string())
    }

    pub async fn create_customer(&self, body: serde_json::Value) -> Result<String> {
        let r = self.http.post(format!("{}/customers", self.base_url))
            .header("access_token", &self.api_key)
            .json(&body).send().await?;
        let v: serde_json::Value = r.json().await?;
        v["id"].as_str().map(|s| s.to_string())
            .ok_or_else(|| anyhow!("Asaas não retornou id do customer: {v}"))
    }

    pub async fn create_subscription(&self, body: serde_json::Value) -> Result<AsaasSubscription> {
        let r = self.http.post(format!("{}/subscriptions", self.base_url))
            .header("access_token", &self.api_key)
            .json(&body).send().await?;
        let v: serde_json::Value = r.json().await?;
        Ok(AsaasSubscription {
            id: v["id"].as_str().unwrap_or_default().to_string(),
            status: v["status"].as_str().unwrap_or_default().to_string(),
            customer: v["customer"].as_str().unwrap_or_default().to_string(),
        })
    }

    pub async fn cancel_subscription(&self, asaas_id: &str) -> Result<()> {
        let r = self.http.delete(format!("{}/subscriptions/{}", self.base_url, asaas_id))
            .header("access_token", &self.api_key).send().await?;
        if !r.status().is_success() {
            return Err(anyhow!("Asaas falhou ao cancelar: {}", r.status()));
        }
        Ok(())
    }

    /// Cria cobrança avulsa. `POST /v3/payments`.
    /// Campos obrigatórios (doc Asaas): `customer`, `billingType`, `value`, `dueDate`.
    /// Retorna id + status + `invoiceUrl` (link pra compartilhar com o aluno).
    pub async fn create_payment(&self, body: serde_json::Value) -> Result<AsaasPayment> {
        let r = self
            .http
            .post(format!("{}/payments", self.base_url))
            .header("access_token", &self.api_key)
            .json(&body)
            .send()
            .await?;
        let ok = r.status().is_success();
        let v: serde_json::Value = r.json().await?;
        if !ok {
            return Err(anyhow!("Asaas recusou a cobrança: {v}"));
        }
        Ok(AsaasPayment {
            id: v["id"].as_str().unwrap_or_default().to_string(),
            status: v["status"].as_str().unwrap_or_default().to_string(),
            invoice_url: v["invoiceUrl"].as_str().unwrap_or_default().to_string(),
        })
    }

    /// Saldo da conta Asaas do estúdio. `GET /v3/finance/balance` → { balance }.
    pub async fn get_balance(&self) -> Result<f64> {
        let r = self
            .http
            .get(format!("{}/finance/balance", self.base_url))
            .header("access_token", &self.api_key)
            .send()
            .await?;
        let v: serde_json::Value = r.json().await?;
        Ok(v["balance"].as_f64().unwrap_or(0.0))
    }

    /// Consulta o status de uma cobrança (pull, sem webhook).
    /// `recorrente` = assinatura → filtra por subscription; senão tenta pagamento
    /// direto e, se não for, cai no filtro por paymentLink (cobrança rápida).
    /// Retorna o status do Asaas (RECEIVED/CONFIRMED/PENDING/OVERDUE...).
    pub async fn consultar_status(&self, cobranca_id: &str, recorrente: bool) -> Result<String> {
        if recorrente {
            return self.status_por_filtro("subscription", cobranca_id).await;
        }
        // Avulsa: GET /payments/{id}
        let r = self
            .http
            .get(format!("{}/payments/{}", self.base_url, cobranca_id))
            .header("access_token", &self.api_key)
            .send()
            .await?;
        if r.status().is_success() {
            let v: serde_json::Value = r.json().await?;
            if let Some(s) = v["status"].as_str() {
                return Ok(s.to_string());
            }
        }
        // Não era um pagamento avulso → era um link de pagamento (cobrança rápida).
        self.status_por_filtro("paymentLink", cobranca_id).await
    }

    async fn status_por_filtro(&self, key: &str, val: &str) -> Result<String> {
        let r = self
            .http
            .get(format!("{}/payments?{}={}", self.base_url, key, val))
            .header("access_token", &self.api_key)
            .send()
            .await?;
        let v: serde_json::Value = r.json().await?;
        let data = v["data"].as_array().cloned().unwrap_or_default();
        // Se qualquer cobrança do grupo está paga, considera pago.
        let pago = data.iter().any(|p| {
            matches!(
                p["status"].as_str(),
                Some("RECEIVED") | Some("CONFIRMED") | Some("RECEIVED_IN_CASH")
            )
        });
        if pago {
            return Ok("RECEIVED".to_string());
        }
        Ok(data
            .first()
            .and_then(|p| p["status"].as_str())
            .unwrap_or("PENDING")
            .to_string())
    }

    /// Link de pagamento ("cobrança rápida"): o próprio aluno preenche os dados.
    /// `POST /v3/paymentLinks`. Campos: `name`, `billingType`, `chargeType`
    /// (DETACHED=avulsa), `value`, `dueDateLimitDays`. Retorna id + `url` (link).
    pub async fn create_payment_link(&self, body: serde_json::Value) -> Result<AsaasPaymentLink> {
        let r = self
            .http
            .post(format!("{}/paymentLinks", self.base_url))
            .header("access_token", &self.api_key)
            .json(&body)
            .send()
            .await?;
        let ok = r.status().is_success();
        let v: serde_json::Value = r.json().await?;
        if !ok {
            return Err(anyhow!("Asaas recusou o link de pagamento: {v}"));
        }
        Ok(AsaasPaymentLink {
            id: v["id"].as_str().unwrap_or_default().to_string(),
            url: v["url"].as_str().unwrap_or_default().to_string(),
        })
    }

    /// Primeira cobrança de uma assinatura (pra pegar o `invoiceUrl` e compartilhar).
    /// `GET /v3/subscriptions/{id}/payments`.
    pub async fn first_subscription_payment(&self, sub_id: &str) -> Result<Option<AsaasPayment>> {
        let r = self
            .http
            .get(format!("{}/subscriptions/{}/payments", self.base_url, sub_id))
            .header("access_token", &self.api_key)
            .send()
            .await?;
        let v: serde_json::Value = r.json().await?;
        let first = v["data"].as_array().and_then(|a| a.first());
        Ok(first.map(|p| AsaasPayment {
            id: p["id"].as_str().unwrap_or_default().to_string(),
            status: p["status"].as_str().unwrap_or_default().to_string(),
            invoice_url: p["invoiceUrl"].as_str().unwrap_or_default().to_string(),
        }))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AsaasPayment {
    pub id: String,
    pub status: String,
    pub invoice_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AsaasPaymentLink {
    pub id: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AsaasSubscription {
    pub id: String,
    pub status: String,
    pub customer: String,
}
