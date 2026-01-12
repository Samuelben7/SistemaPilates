/**
 * ==========================================
 * SERVIÇO DE API - FUNÇÕES HELPER
 * ==========================================
 *
 * Centraliza todas as chamadas à API com funções reutilizáveis.
 * Gerencia tokens, headers, errors, etc.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, API_TIMEOUT, API_ENDPOINTS, buildURL } from '../config/api';

// ==========================================
// GERENCIAMENTO DE TOKEN
// ==========================================

/**
 * Salva o token de autenticação
 */
export const saveToken = async (token) => {
  try {
    await AsyncStorage.setItem('token', token);
  } catch (error) {
    console.error('Erro ao salvar token:', error);
  }
};

/**
 * Recupera o token de autenticação
 */
export const getToken = async () => {
  try {
    return await AsyncStorage.getItem('token');
  } catch (error) {
    console.error('Erro ao recuperar token:', error);
    return null;
  }
};

/**
 * Remove o token (logout)
 */
export const removeToken = async () => {
  try {
    await AsyncStorage.removeItem('token');
  } catch (error) {
    console.error('Erro ao remover token:', error);
  }
};

// ==========================================
// FUNÇÕES DE REQUISIÇÃO HTTP
// ==========================================

/**
 * Headers padrão para requisições
 */
const getDefaultHeaders = (includeAuth = true) => {
  const headers = {
    'Content-Type': 'application/json',
  };

  return headers;
};

/**
 * Headers com autenticação
 */
const getAuthHeaders = async () => {
  const token = await getToken();
  return {
    'Content-Type': 'application/json',
    ...(token && { 'Authorization': `Bearer ${token}` }),
  };
};

/**
 * Tratamento de erros da API
 */
const handleAPIError = (error, response) => {
  if (!response) {
    return {
      success: false,
      error: 'Erro de conexão. Verifique sua internet.',
      details: error.message,
    };
  }

  let errorMessage = 'Erro desconhecido';

  try {
    if (typeof error === 'string') {
      errorMessage = error;
    } else if (error.message) {
      errorMessage = error.message;
    } else if (error.detail) {
      errorMessage = error.detail;
    }
  } catch (e) {
    errorMessage = 'Erro ao processar resposta';
  }

  return {
    success: false,
    error: errorMessage,
    statusCode: response?.status,
    details: error,
  };
};

// ==========================================
// MÉTODOS HTTP
// ==========================================

/**
 * Requisição GET
 */
export const apiGet = async (endpoint, options = {}) => {
  const { requiresAuth = true, params = null } = options;

  try {
    let url = buildURL(endpoint);

    // Adicionar query params se houver
    if (params) {
      const queryString = new URLSearchParams(params).toString();
      url = `${url}?${queryString}`;
    }

    const headers = requiresAuth ? await getAuthHeaders() : getDefaultHeaders(false);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    const data = await response.json();

    if (!response.ok) {
      return handleAPIError(data, response);
    }

    return {
      success: true,
      data,
      statusCode: response.status,
    };
  } catch (error) {
    return handleAPIError(error, null);
  }
};

/**
 * Requisição POST
 */
export const apiPost = async (endpoint, body, options = {}) => {
  const { requiresAuth = true, isFormData = false } = options;

  try {
    const url = buildURL(endpoint);

    let headers;
    let bodyData;

    if (isFormData) {
      // Para FormData (upload de arquivos)
      headers = requiresAuth
        ? { 'Authorization': `Bearer ${await getToken()}` }
        : {};
      bodyData = body; // FormData já está pronto
    } else {
      // Para JSON
      headers = requiresAuth ? await getAuthHeaders() : getDefaultHeaders(false);
      bodyData = JSON.stringify(body);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: bodyData,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    const data = await response.json();

    if (!response.ok) {
      return handleAPIError(data, response);
    }

    return {
      success: true,
      data,
      statusCode: response.status,
    };
  } catch (error) {
    return handleAPIError(error, null);
  }
};

/**
 * Requisição PUT
 */
export const apiPut = async (endpoint, body, options = {}) => {
  const { requiresAuth = true, isFormData = false } = options;

  try {
    const url = buildURL(endpoint);

    let headers;
    let bodyData;

    if (isFormData) {
      headers = requiresAuth
        ? { 'Authorization': `Bearer ${await getToken()}` }
        : {};
      bodyData = body;
    } else {
      headers = requiresAuth ? await getAuthHeaders() : getDefaultHeaders(false);
      bodyData = JSON.stringify(body);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

    const response = await fetch(url, {
      method: 'PUT',
      headers,
      body: bodyData,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    const data = await response.json();

    if (!response.ok) {
      return handleAPIError(data, response);
    }

    return {
      success: true,
      data,
      statusCode: response.status,
    };
  } catch (error) {
    return handleAPIError(error, null);
  }
};

/**
 * Requisição PATCH
 */
export const apiPatch = async (endpoint, body, options = {}) => {
  const { requiresAuth = true, isFormData = false } = options;

  try {
    const url = buildURL(endpoint);

    let headers;
    let bodyData;

    if (isFormData) {
      headers = requiresAuth
        ? { 'Authorization': `Bearer ${await getToken()}` }
        : {};
      bodyData = body;
    } else {
      headers = requiresAuth ? await getAuthHeaders() : getDefaultHeaders(false);
      bodyData = JSON.stringify(body);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

    const response = await fetch(url, {
      method: 'PATCH',
      headers,
      body: bodyData,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    const data = await response.json();

    if (!response.ok) {
      return handleAPIError(data, response);
    }

    return {
      success: true,
      data,
      statusCode: response.status,
    };
  } catch (error) {
    return handleAPIError(error, null);
  }
};

/**
 * Requisição DELETE
 */
export const apiDelete = async (endpoint, options = {}) => {
  const { requiresAuth = true } = options;

  try {
    const url = buildURL(endpoint);
    const headers = requiresAuth ? await getAuthHeaders() : getDefaultHeaders(false);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

    const response = await fetch(url, {
      method: 'DELETE',
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    // DELETE pode retornar 204 No Content
    if (response.status === 204) {
      return {
        success: true,
        data: null,
        statusCode: response.status,
      };
    }

    const data = await response.json();

    if (!response.ok) {
      return handleAPIError(data, response);
    }

    return {
      success: true,
      data,
      statusCode: response.status,
    };
  } catch (error) {
    return handleAPIError(error, null);
  }
};

// ==========================================
// AÇÕES ESPECÍFICAS DA API
// ==========================================

/**
 * Login
 */
export const login = async (email, password) => {
  const result = await apiPost(API_ENDPOINTS.AUTH.LOGIN, { email, password }, { requiresAuth: false });

  if (result.success && result.data.access) {
    await saveToken(result.data.access);
  }

  return result;
};

/**
 * Registro
 */
export const register = async (userData) => {
  return await apiPost(API_ENDPOINTS.AUTH.REGISTER, userData, { requiresAuth: false });
};

/**
 * Logout
 */
export const logout = async () => {
  await removeToken();
  // Opcional: Chamar endpoint de logout do backend
  // await apiPost(API_ENDPOINTS.AUTH.LOGOUT, {});
};

/**
 * Listar recursos (GET)
 */
export const fetchList = async (endpoint, params = null) => {
  return await apiGet(endpoint, { params });
};

/**
 * Buscar recurso específico (GET)
 */
export const fetchDetail = async (endpoint) => {
  return await apiGet(endpoint);
};

/**
 * Criar recurso (POST)
 */
export const createResource = async (endpoint, data, isFormData = false) => {
  return await apiPost(endpoint, data, { isFormData });
};

/**
 * Atualizar recurso (PUT)
 */
export const updateResource = async (endpoint, data, isFormData = false) => {
  return await apiPut(endpoint, data, { isFormData });
};

/**
 * Atualizar parcialmente (PATCH)
 */
export const patchResource = async (endpoint, data, isFormData = false) => {
  return await apiPatch(endpoint, data, { isFormData });
};

/**
 * Deletar recurso (DELETE)
 */
export const deleteResource = async (endpoint) => {
  return await apiDelete(endpoint);
};

// ==========================================
// EXPORT DEFAULT (para compatibilidade)
// ==========================================

export default {
  // Token
  saveToken,
  getToken,
  removeToken,

  // HTTP Methods
  get: apiGet,
  post: apiPost,
  put: apiPut,
  patch: apiPatch,
  delete: apiDelete,

  // Actions
  login,
  register,
  logout,
  fetchList,
  fetchDetail,
  createResource,
  updateResource,
  patchResource,
  deleteResource,
};
