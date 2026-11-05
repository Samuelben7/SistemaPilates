//! Enums de status compartilhados.
//!
//! Implementação manual do mapping para sqlx para evitar dependência cíclica
//! com o crate `db` (que importa `core`).

use serde::{Deserialize, Serialize};

/// Tipo de usuário (alinhado com `AbstractUser.tipo` do Django).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TipoUsuario {
    Estudio,
    Instrutora,
    Aluno,
    /// Admin da plataforma mova (só o `contato@yoursystem.dev.br`).
    Admin,
}

impl TipoUsuario {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Estudio => "estudio",
            Self::Instrutora => "instrutora",
            Self::Aluno => "aluno",
            Self::Admin => "admin",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "estudio" => Some(Self::Estudio),
            "instrutora" => Some(Self::Instrutora),
            "aluno" => Some(Self::Aluno),
            "admin" => Some(Self::Admin),
            _ => None,
        }
    }
}

impl std::fmt::Display for TipoUsuario {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Status de uma MatriculaPlano.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StatusMatricula {
    Ativo,
    Suspenso,
    Cancelado,
    Finalizado,
}

impl StatusMatricula {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ativo => "ativo",
            Self::Suspenso => "suspenso",
            Self::Cancelado => "cancelado",
            Self::Finalizado => "finalizado",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "ativo" => Some(Self::Ativo),
            "suspenso" => Some(Self::Suspenso),
            "cancelado" => Some(Self::Cancelado),
            "finalizado" => Some(Self::Finalizado),
            _ => None,
        }
    }
}

/// Status de uma AulaMinistrada.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusAula {
    Aguardando,
    Confirmado,
    Finalizada,
    NaoCompareceu,
    AusenciaJustificada,
    AusenciaProfissional,
}

impl StatusAula {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Aguardando => "aguardando",
            Self::Confirmado => "confirmado",
            Self::Finalizada => "finalizada",
            Self::NaoCompareceu => "nao_compareceu",
            Self::AusenciaJustificada => "ausencia_justificada",
            Self::AusenciaProfissional => "ausencia_profissional",
        }
    }

    /// Sigla curta (usada em `get_sigla_status` do Django).
    pub fn sigla(self) -> &'static str {
        match self {
            Self::Aguardando => "A",
            Self::Confirmado => "C",
            Self::Finalizada => "F",
            Self::NaoCompareceu => "N",
            Self::AusenciaJustificada => "AJ",
            Self::AusenciaProfissional => "AP",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "aguardando" => Some(Self::Aguardando),
            "confirmado" => Some(Self::Confirmado),
            "finalizada" => Some(Self::Finalizada),
            "nao_compareceu" => Some(Self::NaoCompareceu),
            "ausencia_justificada" => Some(Self::AusenciaJustificada),
            "ausencia_profissional" => Some(Self::AusenciaProfissional),
            _ => None,
        }
    }

    /// Atualiza flags (presente, aula_dada, permite_reposicao) baseado no status.
    /// Réplica exata do `atualizar_campos_por_status` do Django (models.py:734-755).
    pub fn flags_por_status(self) -> (bool, bool, bool) {
        match self {
            Self::Aguardando => (false, false, false),
            Self::Confirmado => (true, false, false),
            Self::Finalizada => (true, true, false),
            Self::NaoCompareceu => (false, true, false), // BUG CORRIGIDO: aula_dada=true
            Self::AusenciaJustificada => (false, false, true),
            Self::AusenciaProfissional => (false, false, true),
        }
    }
}

/// Status de um PagamentoInstrutora.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StatusPagamento {
    Pendente,
    Pago,
    Cancelado,
}

impl StatusPagamento {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pendente => "pendente",
            Self::Pago => "pago",
            Self::Cancelado => "cancelado",
        }
    }
}

/// Tipo de plano.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TipoPlano {
    Fixo,
    Rotativo,
}

impl TipoPlano {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Fixo => "fixo",
            Self::Rotativo => "rotativo",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "fixo" => Some(Self::Fixo),
            "rotativo" => Some(Self::Rotativo),
            _ => None,
        }
    }
}

/// Periodicidade de um plano.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Periodicidade {
    Diario,
    Semanal,
    Mensal,
    Trimestral,
    Semestral,
    Anual,
}

impl Periodicidade {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Diario => "diario",
            Self::Semanal => "semanal",
            Self::Mensal => "mensal",
            Self::Trimestral => "trimestral",
            Self::Semestral => "semestral",
            Self::Anual => "anual",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "diario" => Some(Self::Diario),
            "semanal" => Some(Self::Semanal),
            "mensal" => Some(Self::Mensal),
            "trimestral" => Some(Self::Trimestral),
            "semestral" => Some(Self::Semestral),
            "anual" => Some(Self::Anual),
            _ => None,
        }
    }

    /// Semanas por período (assumindo 4 semanas/mês, mesmo cálculo do Django).
    pub fn semanas_por_periodo(self) -> u32 {
        match self {
            Self::Diario => 1, // não usado para fixo (proibido pelo model)
            Self::Semanal => 1,
            Self::Mensal => 4,
            Self::Trimestral => 12,
            Self::Semestral => 24,
            Self::Anual => 48,
        }
    }
}

/// Dia da semana (0 = segunda, 6 = domingo).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct DiaSemana(pub u8);

impl DiaSemana {
    pub const SEGUNDA: Self = Self(0);
    pub const TERCA: Self = Self(1);
    pub const QUARTA: Self = Self(2);
    pub const QUINTA: Self = Self(3);
    pub const SEXTA: Self = Self(4);
    pub const SABADO: Self = Self(5);
    pub const DOMINGO: Self = Self(6);

    pub fn as_str(self) -> &'static str {
        match self.0 {
            0 => "Segunda",
            1 => "Terça",
            2 => "Quarta",
            3 => "Quinta",
            4 => "Sexta",
            5 => "Sábado",
            6 => "Domingo",
            _ => "Desconhecido",
        }
    }
}

impl From<u8> for DiaSemana {
    fn from(v: u8) -> Self {
        Self(v.min(6))
    }
}

impl From<DiaSemana> for u8 {
    fn from(d: DiaSemana) -> u8 {
        d.0
    }
}
