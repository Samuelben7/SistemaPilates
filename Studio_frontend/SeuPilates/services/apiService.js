/**
 * ==========================================
 * SERVIÇO CENTRALIZADO DE API
 * ==========================================
 *
 * **Único ponto de entrada para chamadas HTTP no front.**
 * Todas as telas devem importar daqui — nunca usar `fetch` direto.
 *
 * Vantagens:
 * - 1 lugar para trocar IP/porta
 * - 1 lugar para tratar erros
 * - 1 lugar para trailing slash, token, headers
 * - 1 lugar para mock em testes
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, API_TIMEOUT, API_ENDPOINTS, buildURL } from '../config/api';

// ==========================================
// CONSTANTE GLOBAL: usa SEMPRE isto nos componentes
// ==========================================
export const API_URL = API_BASE_URL;

// Origem sem o sufixo /api (para servir /media/...). Ex.: http://IP:8000
export const MEDIA_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

/**
 * Resolve uma foto_perfil vinda da API para uma URL absoluta utilizável no <Image>.
 * - já absoluta (http...) → usa como está
 * - caminho relativo (/media/...) → prefixa a origem
 * - vazio/nulo → ''
 */
export const resolveFotoUrl = (foto) => {
  if (!foto || typeof foto !== 'string') return '';
  if (foto.startsWith('http')) return foto;
  if (foto.startsWith('/')) return `${MEDIA_ORIGIN}${foto}`;
  return `${MEDIA_ORIGIN}/${foto}`;
};

/**
 * Faz upload da foto de perfil (multipart) para /usuarios/{id}/foto.
 * Retorna { success, data: { foto_perfil, foto_perfil_url } }.
 */
export const uploadUserPhoto = (userId, uri) => {
  const name = (uri.split('/').pop() || 'foto.jpg').split('?')[0];
  const ext = (name.split('.').pop() || 'jpg').toLowerCase();
  const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  const form = new FormData();
  form.append('foto', { uri, name, type });
  return createResource(`/usuarios/${userId}/foto/`, form, true);
};

// ==========================================
// TRATAMENTO DE ERRO PADRONIZADO
// ==========================================
function handleAPIError(error, response) {
  if (!response) {
    return {
      success: false,
      error: 'Erro de conexão. Verifique sua internet.',
      details: error?.message || String(error),
    };
  }

  let errorMessage = 'Erro desconhecido';
  try {
    if (typeof error === 'string') errorMessage = error;
    else if (error?.error) errorMessage = error.error; // backend Rust: {"error": "..."}
    else if (error?.detail) errorMessage = error.detail;
    else if (error?.message) errorMessage = error.message;
  } catch (e) {
    errorMessage = 'Erro ao processar resposta';
  }

  return {
    success: false,
    error: errorMessage,
    statusCode: response?.status,
    details: error,
  };
}

// ==========================================
// HELPERS DE REQUEST
// ==========================================
async function getDefaultHeaders(includeAuth = true) {
  const headers = { 'Content-Type': 'application/json' };
  if (includeAuth) {
    const token = await AsyncStorage.getItem('@accessToken');
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

// Refresh de token compartilhado (evita várias chamadas simultâneas ao /refresh).
let refreshingPromise = null;
async function tentarRefresh() {
  if (refreshingPromise) return refreshingPromise;
  refreshingPromise = (async () => {
    try {
      const refresh = await AsyncStorage.getItem('@refreshToken');
      if (!refresh) return false;
      const resp = await fetch(buildURL(API_ENDPOINTS.AUTH.REFRESH), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      });
      if (!resp.ok) return false;
      const data = await resp.json().catch(() => ({}));
      if (data.access) {
        await AsyncStorage.setItem('@accessToken', data.access);
        if (data.refresh) await AsyncStorage.setItem('@refreshToken', data.refresh);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  })();
  const ok = await refreshingPromise;
  refreshingPromise = null;
  return ok;
}

const isAuthPath = (p) => /\/(login|refresh|register|forgot-password|reset-password)\/?$/.test(p);
const temAuthHeader = (init) =>
  !!(init.headers && (init.headers.Authorization || init.headers.authorization));

async function request(path, init = {}, allowRefresh = true) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

  try {
    const url = buildURL(path);
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    // Token de acesso expirou (15min) → tenta 1x renovar com o refresh e repetir.
    if (response.status === 401 && allowRefresh && temAuthHeader(init) && !isAuthPath(path)) {
      const renovou = await tentarRefresh();
      if (renovou) {
        const novoToken = await AsyncStorage.getItem('@accessToken');
        const novoInit = {
          ...init,
          headers: { ...(init.headers || {}), Authorization: `Bearer ${novoToken}` },
        };
        return request(path, novoInit, false);
      }
    }

    let data;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json().catch(() => ({}));
    } else {
      data = { raw: await response.text() };
    }

    if (!response.ok) {
      return handleAPIError(data, response);
    }

    return { success: true, data, statusCode: response.status };
  } catch (error) {
    clearTimeout(timeoutId);
    return handleAPIError(error, null);
  }
}

// ==========================================
// AUTH
// ==========================================
export const login = (email, password) =>
  request(API_ENDPOINTS.AUTH.LOGIN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

export const register = (userData) =>
  request(API_ENDPOINTS.AUTH.REGISTER, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(userData),
  });

export const logout = (refreshToken) =>
  request(API_ENDPOINTS.AUTH.LOGOUT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh: refreshToken }),
  });

export const refreshToken = (refreshToken) =>
  request(API_ENDPOINTS.AUTH.REFRESH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh: refreshToken }),
  });

export const forgotPassword = (email) =>
  request(API_ENDPOINTS.AUTH.FORGOT_PASSWORD, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });

export const resetPassword = (email, code, newPassword) =>
  request(API_ENDPOINTS.AUTH.RESET_PASSWORD, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code, new_password: newPassword }),
  });

export const changePassword = async (userId, oldPassword, newPassword) =>
  request(API_ENDPOINTS.AUTH.CHANGE_PASSWORD, {
    method: 'POST',
    headers: await getDefaultHeaders(true),
    body: JSON.stringify({
      user_id: userId,
      old_password: oldPassword,
      new_password: newPassword,
    }),
  });

// ==========================================
// CRUD GENÉRICO
// ==========================================
async function crud(ep, method, body) {
  const init = {
    method,
    headers: await getDefaultHeaders(true), // sempre inclui o token (inclusive DELETE)
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  return request(ep, init);
}

export const list = (ep, params = null) => {
  const url = params ? `${ep}?${new URLSearchParams(params)}` : ep;
  return crud(url, 'GET');
};

export const detail = (ep) => crud(ep, 'GET');
export const create = (ep, data) => crud(ep, 'POST', data);
export const update = (ep, data) => crud(ep, 'PATCH', data);
export const replace = (ep, data) => crud(ep, 'PUT', data);
export const remove = (ep) => crud(ep, 'DELETE');

// ==========================================
// ALIASES LEGADOS (para compatibilidade com código antigo)
// ==========================================
// Envio multipart (FormData) — NÃO seta Content-Type (o fetch define o boundary).
async function crudForm(ep, method, formData) {
  const headers = {};
  const token = await AsyncStorage.getItem('@accessToken');
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return request(ep, { method, headers, body: formData });
}

export const fetchList = (ep, params = null) => list(ep, params);
export const fetchDetail = (ep) => detail(ep);
export const createResource = (ep, data, isFormData = false) =>
  isFormData ? crudForm(ep, 'POST', data) : create(ep, data);
export const updateResource = (ep, data, isFormData = false) =>
  isFormData ? crudForm(ep, 'PATCH', data) : update(ep, data);
export const patchResource = (ep, data, isFormData = false) =>
  isFormData ? crudForm(ep, 'PATCH', data) : update(ep, data);
export const putResource = (ep, data, isFormData = false) =>
  isFormData ? crudForm(ep, 'PUT', data) : replace(ep, data);
export const deleteResource = (ep) => remove(ep);

// ==========================================
// SHORTCUTS POR DOMÍNIO (API tipada)
// ==========================================
export const api = {
  // === Auth ===
  login,
  register,
  logout,
  refreshToken,
  changePassword,

  // === Estudios ===
  estudios: {
    list: (q) => list(API_ENDPOINTS.ESTUDIOS.BASE, q),
    detail: (id) => detail(API_ENDPOINTS.ESTUDIOS.DETAIL(id)),
    create: (data) => create(API_ENDPOINTS.ESTUDIOS.BASE, data),
    update: (id, data) => update(API_ENDPOINTS.ESTUDIOS.DETAIL(id), data),
    delete: (id) => remove(API_ENDPOINTS.ESTUDIOS.DETAIL(id)),
  },

  // === Usuarios (perfil) ===
  usuarios: {
    detail: (id) => detail(API_ENDPOINTS.USUARIOS.DETAIL(id)),
    update: (id, data) => update(API_ENDPOINTS.USUARIOS.DETAIL(id), data),
  },

  // === Instrutoras ===
  instrutoras: {
    list: (q) => list(API_ENDPOINTS.INSTRUTORAS.BASE, q),
    detail: (id) => detail(API_ENDPOINTS.INSTRUTORAS.DETAIL(id)),
    agendaCompleta: (id) => detail(`/api/instrutoras/${id}/agenda_completa`),
    alunos: (id) => detail(`/api/instrutoras/${id}/alunos`),
    create: (data) => create(API_ENDPOINTS.INSTRUTORAS.BASE, data),
    update: (id, data) => update(API_ENDPOINTS.INSTRUTORAS.DETAIL(id), data),
    delete: (id) => remove(API_ENDPOINTS.INSTRUTORAS.DETAIL(id)),
  },

  // === Alunos ===
  alunos: {
    list: (q) => list(API_ENDPOINTS.ALUNOS.BASE, q),
    detail: (id) => detail(API_ENDPOINTS.ALUNOS.DETAIL(id)),
    horarios: (id) => detail(`/api/alunos/${id}/horarios`),
    create: (data) => create(API_ENDPOINTS.ALUNOS.BASE, data),
    update: (id, data) => update(API_ENDPOINTS.ALUNOS.DETAIL(id), data),
    delete: (id) => remove(API_ENDPOINTS.ALUNOS.DETAIL(id)),
  },

  // === Dias ===
  dias: {
    list: () => list(API_ENDPOINTS.DIAS.BASE),
    detail: (id) => detail(API_ENDPOINTS.DIAS.DETAIL(id)),
    disponiveis: () => list('/api/dias_disponiveis'),
    create: (data) => create(API_ENDPOINTS.DIAS.BASE, data),
    delete: (id) => remove(API_ENDPOINTS.DIAS.DETAIL(id)),
  },

  // === Horários ===
  horarios: {
    list: () => list(API_ENDPOINTS.HORARIOS.BASE),
    detail: (id) => detail(API_ENDPOINTS.HORARIOS.DETAIL(id)),
    disponiveis: () => list('/api/horarios_disponiveis'),
    vagas: (id) => detail(`/api/horarios/${id}/vagas`),
    create: (data) => create(API_ENDPOINTS.HORARIOS.BASE, data),
    delete: (id) => remove(API_ENDPOINTS.HORARIOS.DETAIL(id)),
  },

  // === Atribuições ===
  atribuicoes: {
    list: (q) => list('/api/atribuicoes_instrutoras', q),
    detail: (id) => detail(`/api/atribuicoes_instrutoras/${id}`),
    create: (data) => create('/api/atribuicoes_instrutoras', data),
    delete: (id) => remove(`/api/atribuicoes_instrutoras/${id}`),
  },

  // === Matriculas (horário) ===
  matriculas: {
    list: (q) => list(API_ENDPOINTS.MATRICULAS.BASE, q),
    porInstrutora: () => detail('/api/matriculas/por_instrutora'),
    create: (data) => create(API_ENDPOINTS.MATRICULAS.BASE, data),
    delete: (id) => remove(API_ENDPOINTS.MATRICULAS.DETAIL(id)),
  },

  // === Planos ===
  planos: {
    list: (q) => list(API_ENDPOINTS.PLANOS.BASE, q),
    detail: (id) => detail(API_ENDPOINTS.PLANOS.DETAIL(id)),
    estatisticas: (id) => detail(`/api/planos/${id}/estatisticas`),
    create: (data) => create(API_ENDPOINTS.PLANOS.BASE, data),
    update: (id, data) => update(API_ENDPOINTS.PLANOS.DETAIL(id), data),
    delete: (id) => remove(API_ENDPOINTS.PLANOS.DETAIL(id)),
  },

  // === Contratos ===
  contratos: {
    list: () => list(API_ENDPOINTS.CONTRATOS.BASE),
    detail: (id) => detail(API_ENDPOINTS.CONTRATOS.DETAIL(id)),
    vigentes: () => list('/api/contratos_instrutoras/vigentes'),
    create: (data) => create(API_ENDPOINTS.CONTRATOS.BASE, data),
    update: (id, data) => update(API_ENDPOINTS.CONTRATOS.DETAIL(id), data),
  },

  // === Matriculas Plano ===
  matriculasPlano: {
    list: (q) => list(API_ENDPOINTS.MATRICULAS_PLANO.BASE, q),
    detail: (id) => detail(API_ENDPOINTS.MATRICULAS_PLANO.DETAIL(id)),
    ativas: (q) => list('/api/matriculas_plano/ativas', q),
    renovar: (id, data) => create(`/api/matriculas_plano/${id}/renovar`, data),
    create: (data) => create(API_ENDPOINTS.MATRICULAS_PLANO.BASE, data),
    update: (id, data) => update(API_ENDPOINTS.MATRICULAS_PLANO.DETAIL(id), data),
    delete: (id) => remove(API_ENDPOINTS.MATRICULAS_PLANO.DETAIL(id)),
  },

  // === Aulas Ministradas ===
  aulas: {
    list: (q) => list(API_ENDPOINTS.AULAS.BASE, q),
    detail: (id) => detail(API_ENDPOINTS.AULAS.DETAIL(id)),
    porMes: (mes, ano) => list('/api/aulas_ministradas/por_mes', { mes, ano }),
    consultarStatus: (params) =>
      list('/api/aulas_ministradas/consultar_status', params),
    relatorio: (params) =>
      list('/api/aulas_ministradas/relatorio_instrutora', params),
    registrar: (data) =>
      replace('/api/aulas_ministradas/registrar_aula', data),
    atualizarStatus: (id, data) =>
      replace(`/api/aulas_ministradas/${id}/atualizar_status`, data),
    recalcular: (data) =>
      replace('/api/aulas_ministradas/recalcular_valores', data),
  },

  // === Pagamentos ===
  pagamentos: {
    list: () => list(API_ENDPOINTS.PAGAMENTOS.BASE),
    detail: (id) => detail(API_ENDPOINTS.PAGAMENTOS.DETAIL(id)),
    calcular: (id) => replace(`/api/pagamentos_instrutoras/${id}/calcular`, {}),
    marcarPago: (id, dataPagamento) =>
      replace(`/api/pagamentos_instrutoras/${id}/marcar_como_pago`, {
        data_pagamento: dataPagamento,
      }),
    gerarMes: (data) =>
      replace('/api/pagamentos_instrutoras/gerar_mes', data),
  },

  // === Dashboard / Financeiro ===
  financeiro: {
    dashboard: (params) => list('/api/financeiro/dashboard', params),
    instrutora: (id, params) =>
      list(`/api/financeiro/instrutora/${id}`, params),
    meuResumo: (params) => list('/api/financeiro/meu-resumo', params),
    relatorio: (id, params) =>
      list(`/api/financeiro/relatorio-mensal/${id}`, params),
    meuRelatorio: (params) => list('/api/financeiro/meu-relatorio', params),
  },

  // === Home ===
  aniversarios: () => list('/api/aniversarios'),
  estatisticas: () => list('/api/estatisticas-atendimentos'),

  // === Health ===
  health: () => list('/api/health'),
};

// ==========================================
// COMPATIBILIDADE — exports antigos (não usar)
// ==========================================
// (alguns arquivos ainda importam nomes antigos; mantemos como deprecated)
export const apiGet = (path, options = {}) => {
  if (options.params) {
    return list(path.startsWith('/') ? path.slice(1) : path, options.params);
  }
  return detail(path.startsWith('/') ? path.slice(1) : path);
};
export const apiPost = (path, body) => create(path, body);
export const apiDelete = (path) => remove(path);
export const apiPatch = (path, body) => update(path, body);
export const apiPut = (path, body) => replace(path, body);

// Re-exporta config
export { API_BASE_URL as BASE_URL };
