//! Password — dual mode (argon2 + pbkdf2_sha256).
//!
//! Formato do hash:
//! - argon2: `argon2$argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>`
//! - pbkdf2 (Django): `pbkdf2_sha256$260000$<salt_b64>$<hash_b64>`
//!
//! No login bem-sucedido com pbkdf2, re-hash transparente com argon2.

use anyhow::{anyhow, Result};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use pbkdf2::pbkdf2_hmac_array;
use sha2::Sha256;

const PBKDF2_ITERATIONS: u32 = 260_000; // mesmo do Django default
const PBKDF2_KEY_LEN: usize = 32;
const PBKDF2_SALT_LEN: usize = 16;

/// Hash com Argon2id (formato PHC).
pub fn hash_argon2(password: &str) -> Result<String> {
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    let phc = argon2
        .hash_password(password.as_bytes(), &salt)
        .map_err(|e| anyhow!("falha ao hashar com argon2: {}", e))?
        .to_string();
    Ok(phc)
}

/// Hash com PBKDF2 (formato Django: `pbkdf2_sha256$260000$<salt>$<hash>`).
pub fn hash_pbkdf2(password: &str) -> Result<String> {
    use rand::RngCore;
    let mut salt = [0u8; PBKDF2_SALT_LEN];
    OsRng.fill_bytes(&mut salt);
    let salt_b64 = B64.encode(salt);
    let hash = pbkdf2_hmac_array::<Sha256, PBKDF2_KEY_LEN>(
        password.as_bytes(),
        &salt,
        PBKDF2_ITERATIONS,
    );
    let hash_b64 = B64.encode(hash);
    Ok(format!(
        "pbkdf2_sha256${}${}${}",
        PBKDF2_ITERATIONS, salt_b64, hash_b64
    ))
}

/// Verifica um hash (detecta automaticamente argon2 ou pbkdf2).
/// Retorna `Ok(true)` se confere, `Ok(false)` caso contrário.
pub fn verify(hash: &str, password: &str) -> Result<bool> {
    if hash.starts_with("argon2$") || hash.starts_with("$argon2") {
        verify_argon2(hash, password)
    } else if hash.starts_with("pbkdf2_sha256$") {
        verify_pbkdf2(hash, password)
    } else {
        Err(anyhow!(
            "formato de hash desconhecido: {}",
            &hash[..hash.len().min(20)]
        ))
    }
}

fn verify_argon2(hash: &str, password: &str) -> Result<bool> {
    let parsed = PasswordHash::new(hash).map_err(|e| anyhow!("hash argon2 inválido: {}", e))?;
    match Argon2::default().verify_password(password.as_bytes(), &parsed) {
        Ok(()) => Ok(true),
        Err(argon2::password_hash::Error::Password) => Ok(false),
        Err(e) => Err(anyhow!("erro argon2: {}", e)),
    }
}

fn verify_pbkdf2(hash: &str, password: &str) -> Result<bool> {
    // Formato: pbkdf2_sha256$260000$<salt_b64>$<hash_b64>
    let parts: Vec<&str> = hash.split('$').collect();
    if parts.len() != 4 {
        return Err(anyhow!("hash pbkdf2 malformado"));
    }
    let iterations: u32 = parts[1].parse().map_err(|e| anyhow!("iterations inválido: {}", e))?;
    let salt = B64
        .decode(parts[2])
        .map_err(|e| anyhow!("salt b64 inválido: {}", e))?;
    let expected = B64
        .decode(parts[3])
        .map_err(|e| anyhow!("hash b64 inválido: {}", e))?;
    let actual = pbkdf2_hmac_array::<Sha256, PBKDF2_KEY_LEN>(password.as_bytes(), &salt, iterations);
    Ok(constant_time_eq(&actual, &expected))
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Indica se o hash precisa ser migrado para argon2.
pub fn needs_rehash(hash: &str) -> bool {
    hash.starts_with("pbkdf2_sha256$")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn argon2_roundtrip() {
        let h = hash_argon2("senha123").unwrap();
        assert!(h.starts_with("$argon2"));
        assert!(verify(&h, "senha123").unwrap());
        assert!(!verify(&h, "errada").unwrap());
    }

    #[test]
    fn pbkdf2_roundtrip() {
        let h = hash_pbkdf2("senha123").unwrap();
        assert!(h.starts_with("pbkdf2_sha256$"));
        assert!(verify(&h, "senha123").unwrap());
        assert!(!verify(&h, "errada").unwrap());
    }

    #[test]
    fn needs_rehash_argon2() {
        let h = hash_argon2("x").unwrap();
        assert!(!needs_rehash(&h));
    }

    #[test]
    fn needs_rehash_pbkdf2() {
        let h = hash_pbkdf2("x").unwrap();
        assert!(needs_rehash(&h));
    }

    #[test]
    fn format_desconhecido_falha() {
        assert!(verify("bcrypt$abc", "x").is_err());
    }
}

