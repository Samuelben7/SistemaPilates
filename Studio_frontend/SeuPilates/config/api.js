/**
 * ==========================================
 * CONFIGURAÇÃO CENTRALIZADA DA API
 * ==========================================
 *
 * Todas as URLs da API ficam aqui.
 * Para mudar de ambiente (dev/prod), mude apenas API_BASE_URL!
 */

// ==========================================
// CONFIGURAÇÃO DE AMBIENTES
// ==========================================

const ENVIRONMENTS = {
  development: {
    // IP local da máquina (mude conforme necessário)
    baseURL: 'http://192.168.1.114:8000/api',
    timeout: 30000, // 30 segundos
  },

  production: {
    // URL do servidor de produção
    baseURL: 'https://mova.yoursystem.dev.br/api',
    timeout: 30000,
  },

  docker: {
    // Para testar com Docker local
    baseURL: 'http://localhost:8000/api',
    timeout: 30000,
  },

  emulator: {
    // Android Emulator
    baseURL: 'http://10.0.2.2:8000/api',
    timeout: 30000,
  }
};

// ==========================================
// AMBIENTE ATIVO (MUDE AQUI!)
// ==========================================

const CURRENT_ENVIRONMENT = 'production'; // Opções: 'development', 'production', 'docker', 'emulator'

// Configuração ativa
const config = ENVIRONMENTS[CURRENT_ENVIRONMENT];

// ==========================================
// EXPORTS
// ==========================================

/**
 * URL base da API (sem barra no final)
 * @example 'http://192.168.1.114:8000/api'
 */
export const API_BASE_URL = config.baseURL;

/**
 * Timeout padrão para requisições (em ms)
 */
export const API_TIMEOUT = config.timeout;

/**
 * Ambiente atual
 */
export const ENVIRONMENT = CURRENT_ENVIRONMENT;

/**
 * Verifica se está em produção
 */
export const IS_PRODUCTION = CURRENT_ENVIRONMENT === 'production';

/**
 * Verifica se está em desenvolvimento
 */
export const IS_DEVELOPMENT = CURRENT_ENVIRONMENT === 'development';

// ==========================================
// ENDPOINTS DA API
// ==========================================

export const API_ENDPOINTS = {
  // Autenticação
  AUTH: {
    LOGIN: '/login/',
    REGISTER: '/register/',
    LOGOUT: '/logout/',
    REFRESH: '/refresh/',
    CONFIRM_EMAIL: (uid, token) => `/confirm-email/${uid}/${token}/`,
    CHANGE_PASSWORD: '/auth/change-password',
    FORGOT_PASSWORD: '/auth/forgot-password',
    RESET_PASSWORD: '/auth/reset-password',
  },

  // Usuários
  USUARIOS: {
    BASE: '/usuarios/',
    DETAIL: (id) => `/usuarios/${id}/`,
  },

  // Estúdios
  ESTUDIOS: {
    BASE: '/estudios/',
    DETAIL: (id) => `/estudios/${id}/`,
  },

  // Instrutoras
  INSTRUTORAS: {
    BASE: '/instrutoras/',
    DETAIL: (id) => `/instrutoras/${id}/`,
  },

  // Alunos
  ALUNOS: {
    BASE: '/alunos/',
    DETAIL: (id) => `/alunos/${id}/`,
  },

  // Dias Disponíveis
  DIAS: {
    BASE: '/dias/',
    DETAIL: (id) => `/dias/${id}/`,
  },

  // Horários Disponíveis
  HORARIOS: {
    BASE: '/horarios/',
    DETAIL: (id) => `/horarios/${id}/`,
  },

  // Atribuições de Instrutoras
  ATRIBUICOES: {
    BASE: '/atribuicoes_instrutoras/',
    BATCH: '/atribuicoes_instrutoras/lote/',
    DETAIL: (id) => `/atribuicoes_instrutoras/${id}/`,
  },

  // Matrículas
  MATRICULAS: {
    BASE: '/matriculas/',
    DETAIL: (id) => `/matriculas/${id}/`,
  },

  // Planos
  PLANOS: {
    BASE: '/planos/',
    DETAIL: (id) => `/planos/${id}/`,
  },

  // Contratos de Instrutoras
  CONTRATOS: {
    BASE: '/contratos_instrutoras/',
    DETAIL: (id) => `/contratos_instrutoras/${id}/`,
  },

  // Matrículas com Plano
  MATRICULAS_PLANO: {
    BASE: '/matriculas_plano/',
    DETAIL: (id) => `/matriculas_plano/${id}/`,
  },

  // Aulas Ministradas
  AULAS: {
    BASE: '/aulas_ministradas/',
    DETAIL: (id) => `/aulas_ministradas/${id}/`,
  },

  // Pagamentos de Instrutoras
  PAGAMENTOS: {
    BASE: '/pagamentos_instrutoras/',
    DETAIL: (id) => `/pagamentos_instrutoras/${id}/`,
  },

  // Financeiro
  FINANCEIRO: {
    DASHBOARD: '/financeiro/dashboard/',
    INSTRUTORA: (id) => `/financeiro/instrutora/${id}/`,
    MEU_RESUMO: '/financeiro/meu-resumo/',
    RELATORIO_MENSAL: (id) => `/financeiro/relatorio-mensal/${id}/`,
    MEU_RELATORIO: '/financeiro/meu-relatorio/',
  },

  // Aniversários
  ANIVERSARIOS: '/aniversarios/',

  // Estatísticas
  ESTATISTICAS: {
    ATENDIMENTOS: '/estatisticas-atendimentos/',
  },
};

// ==========================================
// HELPER: Construir URL completa
// ==========================================

/**
 * Constrói a URL completa para um endpoint
 * @param {string} endpoint - Endpoint relativo (ex: '/alunos/')
 * @returns {string} URL completa
 *
 * @example
 * buildURL('/alunos/') // 'http://192.168.1.114:8000/api/alunos/'
 */
export const buildURL = (endpoint) => {
  // Remove barra dupla se endpoint começar com /
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_BASE_URL}${cleanEndpoint}`;
};

// ==========================================
// HELPER: Debug
// ==========================================

/**
 * Loga informações da configuração (útil para debug)
 */
export const logConfig = () => {
  console.log('========================================');
  console.log('📡 API Configuration');
  console.log('========================================');
  console.log('Environment:', ENVIRONMENT);
  console.log('Base URL:', API_BASE_URL);
  console.log('Timeout:', API_TIMEOUT, 'ms');
  console.log('========================================');
};

// Logar configuração ao importar (apenas em dev)
if (__DEV__) {
  logConfig();
}
