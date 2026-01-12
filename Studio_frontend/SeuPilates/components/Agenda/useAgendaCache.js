import { useState, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CACHE_KEYS, CACHE_DURATION } from './constants';

/**
 * Hook para gerenciar cache da agenda com AsyncStorage
 * Reduz chamadas desnecessarias ao servidor
 */
export const useAgendaCache = () => {
  const [cacheTimestamps, setCacheTimestamps] = useState({});

  /**
   * Salva dados no cache com timestamp
   */
  const setCache = useCallback(async (key, data) => {
    try {
      const cacheData = {
        data,
        timestamp: Date.now(),
      };
      await AsyncStorage.setItem(key, JSON.stringify(cacheData));
      setCacheTimestamps(prev => ({ ...prev, [key]: Date.now() }));
    } catch (error) {
      console.error('Erro ao salvar cache:', error);
    }
  }, []);

  /**
   * Recupera dados do cache se ainda valido
   */
  const getCache = useCallback(async (key, forceRefresh = false) => {
    try {
      if (forceRefresh) return null;

      const cached = await AsyncStorage.getItem(key);
      if (!cached) return null;

      const { data, timestamp } = JSON.parse(cached);
      const isExpired = Date.now() - timestamp > CACHE_DURATION;

      if (isExpired) {
        await AsyncStorage.removeItem(key);
        return null;
      }

      return data;
    } catch (error) {
      console.error('Erro ao ler cache:', error);
      return null;
    }
  }, []);

  /**
   * Limpa cache especifico ou todo o cache da agenda
   */
  const clearCache = useCallback(async (key = null) => {
    try {
      if (key) {
        await AsyncStorage.removeItem(key);
        setCacheTimestamps(prev => {
          const newTimestamps = { ...prev };
          delete newTimestamps[key];
          return newTimestamps;
        });
      } else {
        // Limpar todos os caches da agenda
        const keys = await AsyncStorage.getAllKeys();
        const agendaKeys = keys.filter(k =>
          k.startsWith('@agenda_') ||
          k.startsWith('@matriculas_') ||
          k.startsWith('@aulas_status_')
        );
        await AsyncStorage.multiRemove(agendaKeys);
        setCacheTimestamps({});
      }
    } catch (error) {
      console.error('Erro ao limpar cache:', error);
    }
  }, []);

  /**
   * Atualiza status de uma aula no cache local
   * Evita necessidade de GET apos POST
   */
  const updateAulaStatusCache = useCallback(async (matriculaId, dataAula, horarioInicio, novoStatus) => {
    const cacheKey = `${CACHE_KEYS.AULAS_STATUS}${matriculaId}_${dataAula}`;
    try {
      const cached = await AsyncStorage.getItem(cacheKey);
      let statusMap = cached ? JSON.parse(cached).data : {};

      statusMap[horarioInicio] = {
        status: novoStatus,
        pode_editar: novoStatus === 'aguardando',
        aula_existe: true,
        updatedAt: Date.now(),
      };

      await setCache(cacheKey, statusMap);
      return statusMap[horarioInicio];
    } catch (error) {
      console.error('Erro ao atualizar cache de status:', error);
      return null;
    }
  }, [setCache]);

  /**
   * Busca status de aula do cache
   */
  const getAulaStatusCache = useCallback(async (matriculaId, dataAula, horarioInicio) => {
    const cacheKey = `${CACHE_KEYS.AULAS_STATUS}${matriculaId}_${dataAula}`;
    try {
      const statusMap = await getCache(cacheKey);
      if (statusMap && statusMap[horarioInicio]) {
        return statusMap[horarioInicio];
      }
      return null;
    } catch (error) {
      return null;
    }
  }, [getCache]);

  return {
    setCache,
    getCache,
    clearCache,
    updateAulaStatusCache,
    getAulaStatusCache,
  };
};

export default useAgendaCache;
