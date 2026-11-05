//! Credenciais TotalPass por estúdio.
//!
//! As chaves são criptografadas com AES-256-GCM pelo módulo de credenciais
//! já existente (`asaas_credentials`), usando a mesma `ASAAS_ENCRYPTION_KEY`.
//! Não há cache em Redis porque são segredos de longa duração; a leitura é
//! feita direto do banco e o plaintext nunca é devolvido pela API.

use anyhow::Result;
use sqlx::PgPool;

use crate::asaas_credentials::{decrypt_api_key, encrypt_api_key};

#[derive(Debug, Clone)]
pub struct TotalPassCredentials {
    pub place_api_key: String,
    pub partner_api_key: String,
    pub ambiente: String,
    pub ativo: bool,
}

pub fn encrypt_totalpass_keys(place: &str, partner: &str) -> Result<(String, String, String, String)> {
    let (place_cript, place_nonce) = encrypt_api_key(place)?;
    let (partner_cript, partner_nonce) = encrypt_api_key(partner)?;
    Ok((place_cript, place_nonce, partner_cript, partner_nonce))
}

pub async fn lookup_for_estudio(
    pool: &PgPool,
    estudio_id: i64,
) -> Result<Option<TotalPassCredentials>> {
    let row: Option<(String, String, String, String, String, bool)> = sqlx::query_as(
        r#"SELECT place_api_key_criptografada, place_api_key_nonce_b64,
                  partner_api_key_criptografada, partner_api_key_nonce_b64,
                  ambiente, ativo
           FROM totalpass_credential
           WHERE estudio_id = $1"#,
    )
    .bind(estudio_id)
    .fetch_optional(pool)
    .await?;

    let Some((place_cript, place_nonce, partner_cript, partner_nonce, ambiente, ativo)) = row
    else {
        return Ok(None);
    };

    Ok(Some(TotalPassCredentials {
        place_api_key: decrypt_api_key(&place_cript, &place_nonce)?,
        partner_api_key: decrypt_api_key(&partner_cript, &partner_nonce)?,
        ambiente,
        ativo,
    }))
}
