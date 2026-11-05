//! EvolucaoService — regras de negócio do prontuário.
//!
//! Quem registra: **estúdio** (apenas). Quem vê: estúdio (todos os alunos) + instrutora
//! (apenas alunos atribuídos a ela). Aluno vê o próprio (futuro).

use anyhow::{anyhow, Result};
use cache::redis_client::RedisCache;
use chrono::Utc;
use db::repos::evolucao_repo::EvolucaoRepo;
use db::DbPool;
use pilates_core::domain::status::TipoUsuario;
use serde_json::json;
use std::collections::HashMap;

pub struct EvolucaoService;

pub struct CreateEvolucao {
    pub aluno_id: i64,
    pub matricula_plano_id: i64,
    pub estudio_id: i64,
    pub registrado_por_id: i64,
    pub data_sessao: Option<chrono::NaiveDate>,
    pub dor_chegada_tem: bool,
    pub dor_chegada_escala: Option<i16>,
    pub dor_saida_tem: bool,
    pub dor_saida_escala: Option<i16>,
    pub power_house: Option<String>,
    pub observacoes: Option<String>,
    /// Formato: {parte: {along, fort, mob}}
    pub mapa_corporal: serde_json::Value,
}

/// Validações estruturais.
pub fn validate(input: &CreateEvolucao) -> Result<()> {
    if input.dor_chegada_tem && input.dor_chegada_escala.is_none() {
        return Err(anyhow!("Se tem dor na chegada, escala é obrigatória"));
    }
    if input.dor_chegada_escala.is_some() && !input.dor_chegada_tem {
        return Err(anyhow!("Escala de dor na chegada sem flag 'tem dor'"));
    }
    if let Some(s) = input.dor_chegada_escala {
        if !(1..=10).contains(&s) {
            return Err(anyhow!("dor_chegada_escala deve ser 1..=10"));
        }
    }
    if input.dor_saida_tem && input.dor_saida_escala.is_none() {
        return Err(anyhow!("Se tem dor na saída, escala é obrigatória"));
    }
    if input.dor_saida_escala.is_some() && !input.dor_saida_tem {
        return Err(anyhow!("Escala de dor na saída sem flag 'tem dor'"));
    }
    if let Some(s) = input.dor_saida_escala {
        if !(1..=10).contains(&s) {
            return Err(anyhow!("dor_saida_escala deve ser 1..=10"));
        }
    }
    if let Some(ref ph) = input.power_house {
        if !["otimo", "bom", "ruim"].contains(&ph.as_str()) {
            return Err(anyhow!("power_house deve ser 'otimo' | 'bom' | 'ruim'"));
        }
    }
    if let Some(data) = input.data_sessao {
        // A dona pode marcar a aula de amanhã como dada; a evolução dessa aula
        // também precisa ser aceita. Datas além de amanhã continuam inválidas.
        let hoje = (chrono::Utc::now() - chrono::Duration::hours(3)).date_naive();
        if data > hoje + chrono::Duration::days(1) {
            return Err(anyhow!("data_sessao não pode ser futura"));
        }
    }
    Ok(())
}

/// As 8 partes do mapa corporal, com grupo (para o front).
pub const MAPA_CORPORAL: &[(&str, &str)] = &[
    ("MMII", "Quadril"),
    ("MMII", "Joelho"),
    ("MMII", "Tornozelo e pé"),
    ("MMSS", "Cintura escapular"),
    ("MMSS", "Ombro"),
    ("MMSS", "Cotovelo"),
    ("MMSS", "Punho e mãos"),
    ("MMSS", "Tronco"),
];

/// Schema do mapa corporal para o front.
pub fn mapa_corporal_schema() -> serde_json::Value {
    let mut map: HashMap<String, serde_json::Value> = HashMap::new();
    for (grupo, parte) in MAPA_CORPORAL {
        map.insert(
            parte.to_string(),
            json!({
                "grupo": grupo,
                "alongamento": false,
                "fortalecimento": false,
                "mobilidade": false,
            }),
        );
    }
    json!(map)
}

pub struct EvolucaoServiceImpl {
    pool: DbPool,
    cache: RedisCache,
}

impl EvolucaoServiceImpl {
    pub fn new(pool: DbPool, cache: RedisCache) -> Self {
        Self { pool, cache }
    }

    pub async fn create(
        &self,
        input: CreateEvolucao,
    ) -> Result<db::schema::DbEvolucao> {
        validate(&input)?;
        let repo = EvolucaoRepo::new(self.pool.inner.clone());
        let now = Utc::now();
        let e = db::schema::DbEvolucao {
            id: 0,
            aluno_id: input.aluno_id,
            estudio_id: input.estudio_id,
            registrado_por_id: input.registrado_por_id,
            data_sessao: input
                .data_sessao
                .unwrap_or_else(|| chrono::Utc::now().date_naive()),
            criado_em: now,
            dor_chegada_tem: input.dor_chegada_tem,
            dor_chegada_escala: input.dor_chegada_escala,
            dor_saida_tem: input.dor_saida_tem,
            dor_saida_escala: input.dor_saida_escala,
            power_house: input.power_house,
            observacoes: input.observacoes,
            mapa_corporal: input.mapa_corporal,
        };
        let created = repo.create(&e).await?;

        // 🎯 RESOLVE PENDÊNCIA: ao criar evolução, marca
        // a matricula_plano do aluno como sem pendência.
        sqlx::query("UPDATE matricula_plano SET precisa_evolucao = FALSE WHERE id = $1")
            .bind(input.matricula_plano_id)
            .execute(&self.pool.inner)
            .await
            .ok();

        // Invalida o cache de prontuário do estúdio (bumpa a versão).
        // Best-effort: erro no Redis não bloqueia a operação.
        if let Err(e) = crate::evolucao_cache::invalidate_estudio(&self.cache, input.estudio_id).await {
            tracing::warn!("[EVOLUCAO-CACHE] invalidate create: {e}");
        }

        Ok(created)
    }

    /// Lista com cache-aside. Em miss, busca no banco e popula.
    pub async fn list_by_aluno(&self, aluno_id: i64) -> Result<Vec<db::schema::DbEvolucao>> {
        // Descobre o estudio_id do aluno (necessário pra montar a chave do cache).
        let estudio_id: Option<i64> = sqlx::query_scalar(
            "SELECT estudio_id FROM usuario WHERE id = $1",
        )
        .bind(aluno_id)
        .fetch_optional(&self.pool.inner)
        .await?;
        let Some(estudio_id) = estudio_id else {
            return Ok(vec![]);
        };

        // Tenta o cache.
        if let Ok(Some(json)) = crate::evolucao_cache::get_prontuario(&self.cache, estudio_id, aluno_id).await {
            if let Some(arr) = json.as_array() {
                let mut out: Vec<db::schema::DbEvolucao> = Vec::with_capacity(arr.len());
                for v in arr {
                    if let Ok(e) = serde_json::from_value(v.clone()) {
                        out.push(e);
                    }
                }
                if !out.is_empty() {
                    return Ok(out);
                }
            }
        }

        // Miss: busca no banco, salva no cache, devolve.
        let repo = EvolucaoRepo::new(self.pool.inner.clone());
        let list = repo.list_by_aluno(aluno_id).await?;
        if let Ok(json) = serde_json::to_value(&list) {
            if let Err(e) = crate::evolucao_cache::set_prontuario(&self.cache, estudio_id, aluno_id, &json).await {
                tracing::warn!("[EVOLUCAO-CACHE] set: {e}");
            }
        }
        Ok(list)
    }

    pub async fn detail(&self, id: i64) -> Result<db::schema::DbEvolucao> {
        let repo = EvolucaoRepo::new(self.pool.inner.clone());
        repo.find(id)
            .await?
            .ok_or_else(|| anyhow!("Evolução {} não encontrada", id))
    }

    /// Atualiza uma evolução. Bumpa a versão do cache do estúdio.
    pub async fn update(
        &self,
        id: i64,
        data_sessao: Option<chrono::NaiveDate>,
        dor_chegada_tem: Option<bool>,
        dor_chegada_escala: Option<Option<i16>>,
        dor_saida_tem: Option<bool>,
        dor_saida_escala: Option<Option<i16>>,
        power_house: Option<Option<String>>,
        observacoes: Option<Option<String>>,
        mapa_corporal: Option<serde_json::Value>,
    ) -> Result<db::schema::DbEvolucao> {
        let repo = EvolucaoRepo::new(self.pool.inner.clone());
        let updated = repo
            .update(
                id,
                data_sessao,
                dor_chegada_tem,
                dor_chegada_escala,
                dor_saida_tem,
                dor_saida_escala,
                power_house,
                observacoes,
                mapa_corporal,
            )
            .await?;
        if let Err(e) = crate::evolucao_cache::invalidate_estudio(&self.cache, updated.estudio_id).await {
            tracing::warn!("[EVOLUCAO-CACHE] invalidate update: {e}");
        }
        Ok(updated)
    }

    pub async fn delete(&self, id: i64) -> Result<()> {
        let repo = EvolucaoRepo::new(self.pool.inner.clone());
        // Descobre o estudio_id ANTES de deletar pra invalidar o cache.
        let estudio_id: Option<i64> = sqlx::query_scalar(
            "SELECT estudio_id FROM evolucao WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool.inner)
        .await?;
        repo.delete(id).await?;
        if let Some(estudio_id) = estudio_id {
            if let Err(e) = crate::evolucao_cache::invalidate_estudio(&self.cache, estudio_id).await {
                tracing::warn!("[EVOLUCAO-CACHE] invalidate delete: {e}");
            }
        }
        Ok(())
    }

    /// Verifica se o usuário pode ver evoluções do aluno:
    /// - estúdio (qualquer um) pode ver todos os seus alunos
    /// - instrutora só vê se tem atribuição ativa com o aluno
    /// - aluno vê o próprio (futuro)
    pub async fn can_view_aluno(
        &self,
        user_id: i64,
        user_tipo: &str,
        aluno_id: i64,
    ) -> Result<bool> {
        // Estúdio dono do aluno: sim
        if user_tipo == "estudio" {
            let aluno: Option<(Option<i64>, Option<i64>)> = sqlx::query_as(
                "SELECT estudio_id, estudio_id FROM usuario WHERE id = $1",
            )
            .bind(aluno_id)
            .fetch_optional(&self.pool.inner)
            .await?;
            if let Some((Some(est_aluno), _)) = aluno {
                let owner: Option<i64> = sqlx::query_scalar(
                    "SELECT owner_id FROM estudio WHERE id = $1",
                )
                .bind(est_aluno)
                .fetch_optional(&self.pool.inner)
                .await?;
                if let Some(owner) = owner {
                    return Ok(owner == user_id);
                }
            }
        }
        // Instrutora: precisa de atribuição ativa com o aluno
        if user_tipo == "instrutora" {
            let exists: (i64,) = sqlx::query_as(
                r#"SELECT COUNT(*) FROM matricula m
                   JOIN atribuicao_instrutora ai ON ai.id = m.atribuicao_id
                   WHERE ai.instrutora_id = $1 AND m.aluno_id = $2
                     AND m.matricula_plano_id IN (
                       SELECT id FROM matricula_plano WHERE status = 'ativo'
                     )"#,
            )
            .bind(user_id)
            .bind(aluno_id)
            .fetch_one(&self.pool.inner)
            .await?;
            return Ok(exists.0 > 0);
        }
        Ok(false)
    }
}

pub fn _force_tipo(t: TipoUsuario) {
    let _ = t;
}
