//! Domain — entidades, value objects, erros e enums compartilhados.

pub mod errors;
pub mod status;
pub mod value_objects;

// Entidades (implementadas nas próximas tarefas)
pub mod usuario;
pub mod estudio;
pub mod estudio_instrutora;
pub mod dia_disponivel;
pub mod horario_disponivel;
pub mod atribuicao_instrutora;
pub mod matricula;
pub mod plano;
pub mod contrato_instrutora;
pub mod matricula_plano;
pub mod aula_ministrada;
pub mod pagamento_instrutora;

pub use errors::*;
pub use status::*;
pub use value_objects::*;
