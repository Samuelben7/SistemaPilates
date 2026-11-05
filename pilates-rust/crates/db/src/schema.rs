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
    pub must_change_password: bool,
    pub activation_token: Option<String>,
    pub activation_expires: Option<DateTime<Utc>>,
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
    pub ativo: bool,
    /// Cor primária do estudio (white-label). Default #8b3dff (roxo mova).
    pub cor_primaria: String,
    // Notificações (opt-out; default true na DB).
    pub notif_aluno_faltou: bool,
    pub notif_aluno_marcou_ausencia: bool,
    pub notif_reposicao_agendada: bool,
    pub notif_plano_vencendo: bool,
    pub notif_aula_finalizada: bool,
    pub notif_aniversariantes: bool,
    #[sqlx(default)]
    pub notif_substituicao: bool,
    /// Dia do mês em que a folha fica disponível para as instrutoras.
    #[sqlx(default)]
    pub dia_pagamento: i16,
    /// "livre" | "obrigatorio" — define se toda atribuição precisa de sala.
    #[sqlx(default)]
    pub salas_modo: String,
    /// "manual" | "asaas" — define se o estúdio cobra alunos pelo Asaas.
    #[sqlx(default)]
    pub billing_mode: String,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbSala {
    pub id: i64,
    pub estudio_id: i64,
    pub nome: String,
    pub ativo: bool,
    pub criado_em: DateTime<Utc>,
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
    #[sqlx(default)]
    pub percentual_totalpass: Decimal,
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

// ============================================================
// EVOLUCAO (prontuário fisioterapêutico do aluno)
// ============================================================
#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbEvolucao {
    pub id: i64,
    pub aluno_id: i64,
    pub estudio_id: i64,
    pub registrado_por_id: i64,
    pub data_sessao: NaiveDate,
    pub criado_em: DateTime<Utc>,
    pub dor_chegada_tem: bool,
    pub dor_chegada_escala: Option<i16>,
    pub dor_saida_tem: bool,
    pub dor_saida_escala: Option<i16>,
    /// "otimo" | "bom" | "ruim"
    pub power_house: Option<String>,
    pub observacoes: Option<String>,
    /// JSONB: {parte: {along, fort, mob}, ...}
    pub mapa_corporal: serde_json::Value,
}

// =============================================================================
// SAAS (admin da plataforma)
// =============================================================================

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbSaasPlan {
    pub id: i64,
    pub nome: String,
    pub descricao: Option<String>,
    pub valor_mensal: Decimal,
    pub limite_alunos: Option<i32>,
    pub limite_estudios: Option<i32>,
    pub ativo: bool,
    pub asaas_product_id: Option<String>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbSubscription {
    pub id: i64,
    pub estudio_id: i64,
    pub plan_id: i64,
    pub status: String, // pendente|ativa|atrasada|cancelada|trial|bloqueada
    pub valor_mensal: Decimal,
    pub data_inicio: NaiveDate,
    pub proxima_cobranca: Option<NaiveDate>,
    pub data_cancelamento: Option<NaiveDate>,
    pub periodicidade: String, // mensal|trimestral|semestral|anual
    pub asaas_subscription_id: Option<String>,
    pub asaas_customer_id: Option<String>,
    pub bloqueada_em: Option<DateTime<Utc>>,
    pub ultima_notif_enviada: Option<String>,
    pub ultima_notif_em: Option<DateTime<Utc>>,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbSubscriptionNotification {
    pub id: i64,
    pub subscription_id: i64,
    pub tipo: String,
    pub enviado_em: DateTime<Utc>,
    pub asaas_payment_id: Option<String>,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbSaasRevenue {
    pub id: i64,
    pub subscription_id: Option<i64>,
    pub estudio_id: i64,
    pub valor: Decimal,
    pub data_pagamento: NaiveDate,
    pub competencia: NaiveDate,
    pub metodo: String,
    pub asaas_payment_id: Option<String>,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbSaasExpense {
    pub id: i64,
    pub categoria: String,
    pub descricao: String,
    pub valor: Decimal,
    pub data_pagamento: NaiveDate,
    pub observacoes: Option<String>,
    pub criado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbManualPayment {
    pub id: i64,
    pub matricula_plano_id: i64,
    pub valor: Decimal,
    pub data_pagamento: NaiveDate,
    pub metodo: String,
    pub observacoes: Option<String>,
    pub registrado_por_id: Option<i64>,
    pub criado_em: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbEstudioExpense {
    pub id: i64,
    pub estudio_id: i64,
    pub categoria: String,
    pub descricao: String,
    pub valor: Decimal,
    pub data_pagamento: NaiveDate,
    pub observacoes: Option<String>,
    pub registrado_por_id: Option<i64>,
    pub criado_em: DateTime<Utc>,
}

// =============================================================================
// ASAAS_CREDENTIAL (token criptografado por escopo)
// =============================================================================

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct DbAsaasCredential {
    pub id: i64,
    pub escopo: String,        // 'admin' | 'estudio'
    pub estudio_id: Option<i64>,
    pub ambiente: String,      // 'sandbox' | 'production'
    #[serde(skip_serializing)]  // NUNCA vaza na serialização
    pub api_key_criptografada: String,
    #[serde(skip_serializing)]
    pub nonce_b64: String,
    pub cadastrado_por_id: Option<i64>,
    pub ultimo_ping_em: Option<DateTime<Utc>>,
    pub ultimo_ping_ok: Option<bool>,
    pub ativo: bool,
    pub criado_em: DateTime<Utc>,
    pub atualizado_em: DateTime<Utc>,
}

// View `asaas_credential_summary` (no SELECT só campos seguros).
pub type DbAsaasCredentialSummary = (i64, String, Option<i64>, String, Option<DateTime<Utc>>, Option<bool>, bool, DateTime<Utc>, Option<String>);

