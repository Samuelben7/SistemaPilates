//! Schema Postgres — tipos `FromRow` para cada tabela.
//!
//! Cada `Db*` struct aqui representa a linha crua vinda do banco.
//! O domínio (em `pilates_core`) tem os tipos "limpos" para uso nos services.
//! Conversões entre eles ficam em `db::conversions` (a ser implementado).

use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

// ============================================================
// USUARIO
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbUsuario {
    pub id: i64,
    pub password: String,
    pub last_login: Option<DateTime<Utc>>,
    pub is_superuser: bool,
    pub first_name: String,
    pub last_name: String,
    pub is_staff: bool,
    pub is_active: bool,
    pub date_joined: DateTime<Utc>,
    pub email: String,
    pub cpf_cnpj: Option<String>,
    /// "estudio" | "instrutora" | "aluno" — armazenado como VARCHAR.
    pub tipo: String,
    pub data_nascimento: Option<NaiveDate>,
    pub cep: Option<String>,
    pub estado: Option<String>,
    pub bairro: Option<String>,
    pub numero: Option<String>,
    pub complemento: Option<String>,
    pub foto_perfil: Option<String>,
    pub estudio_id: Option<i64>,
}

// ============================================================
// ESTUDIO
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbEstudio {
    pub id: i64,
    pub nome: String,
    pub endereco: Option<String>,
    pub cnpj: Option<String>,
    pub logo: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub owner_id: i64,
}

// ============================================================
// ESTUDIO_INSTRUTORA
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbEstudioInstrutora {
    pub id: i64,
    pub estudio_id: i64,
    pub instrutora_id: i64,
    pub criada_em: DateTime<Utc>,
}

// ============================================================
// DIA_DISPONIVEL
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbDiaDisponivel {
    pub id: i64,
    pub estudio_id: i64,
    pub dia_semana: i16,
    pub ativo: bool,
}

// ============================================================
// HORARIO_DISPONIVEL
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbHorarioDisponivel {
    pub id: i64,
    pub dia_id: i64,
    pub inicio: NaiveTime,
    pub fim: NaiveTime,
    pub duracao_minutos: i32,
    pub capacidade_por_instrutora: i32,
}

// ============================================================
// ATRIBUICAO_INSTRUTORA
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbAtribuicaoInstrutora {
    pub id: i64,
    pub instrutora_id: i64,
    pub horario_id: i64,
    pub criada_em: DateTime<Utc>,
}

// ============================================================
// PLANO
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbPlano {
    pub id: i64,
    pub estudio_id: i64,
    pub nome: String,
    /// "fixo" | "rotativo"
    pub tipo: String,
    /// "diario" | "semanal" | "mensal" | "trimestral" | "semestral" | "anual"
    pub periodicidade: String,
    pub vezes_por_semana: Option<i32>,
    pub quantidade_aulas: Option<i32>,
    pub valor_total: Decimal,
    pub valor_por_aula: Decimal,
    pub duracao_aula_minutos: i32,
    pub ativo: bool,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

// ============================================================
// CONTRATO_INSTRUTORA
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbContratoInstrutora {
    pub id: i64,
    pub estudio_id: i64,
    pub instrutora_id: i64,
    pub percentual_pagamento: Decimal,
    pub data_inicio: NaiveDate,
    pub data_fim: Option<NaiveDate>,
    pub ativo: bool,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

// ============================================================
// MATRICULA_PLANO
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbMatriculaPlano {
    pub id: i64,
    pub aluno_id: i64,
    pub plano_id: i64,
    pub data_inicio: NaiveDate,
    pub data_fim: NaiveDate,
    pub valor_pago: Decimal,
    /// "ativo" | "suspenso" | "cancelado" | "finalizado"
    pub status: String,
    pub aulas_restantes: Option<i32>,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

// ============================================================
// MATRICULA
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbMatricula {
    pub id: i64,
    pub aluno_id: i64,
    pub atribuicao_id: i64,
    pub matricula_plano_id: Option<i64>,
    pub criada_em: DateTime<Utc>,
}

// ============================================================
// AULA_MINISTRADA
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbAulaMinistrada {
    pub id: i64,
    pub matricula_plano_id: i64,
    pub instrutora_id: i64,
    pub atribuicao_id: Option<i64>,
    pub data_aula: NaiveDate,
    pub horario_inicio: NaiveTime,
    pub horario_fim: NaiveTime,
    /// 5 valores possíveis
    pub status: String,
    pub presente: bool,
    pub aula_dada: bool,
    pub permite_reposicao: bool,
    pub valor_aula: Decimal,
    pub valor_instrutora: Decimal,
    pub percentual_aplicado: Decimal,
    pub valor_base_aula_plano: Decimal,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

// ============================================================
// PAGAMENTO_INSTRUTORA
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbPagamentoInstrutora {
    pub id: i64,
    pub instrutora_id: i64,
    pub mes: i16,
    pub ano: i32,
    pub total_aulas: i32,
    pub valor_total: Decimal,
    /// "pendente" | "pago" | "cancelado"
    pub status: String,
    pub data_pagamento: Option<NaiveDate>,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}
