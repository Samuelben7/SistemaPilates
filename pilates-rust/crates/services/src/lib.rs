//! Camada de serviços (regras de negócio).
//! Implementação completa nas Fases 3-4.

pub mod auth_service;
pub mod usuario_service;
pub mod email_service;
pub mod agenda_service;
pub mod matricula_service;
pub mod plano_service;
pub mod contrato_service;
pub mod matricula_plano_service;
pub mod aula_service;
pub mod pagamento_service;
pub mod pagamento_periodo;
pub mod financeiro_service;
pub mod aniversario_service;
pub mod estatistica_service;
pub mod files;
pub mod url_helper;

pub mod evolucao_service;
pub mod evolucao_cache;
pub mod notif_config_cache;
pub mod push_service;
pub mod push_queue;
pub mod asaas_client;
pub mod asaas_credentials;
pub mod totalpass_credentials;
pub mod totalpass_client;
pub mod totalpass_booking_sync;
pub mod totalpass_availability;
pub mod subscription_notifier;
