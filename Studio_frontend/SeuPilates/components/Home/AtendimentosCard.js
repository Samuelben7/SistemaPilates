import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const API_URL = 'http://192.168.1.114:8000/api';

export default function AtendimentosCard({ theme, onRefresh }) {
  const [loading, setLoading] = useState(true);
  const [dados, setDados] = useState({
    hoje: 0,
    semana: 0,
    mes: 0,
    label: 'Atendimentos',
  });

  const fetchEstatisticas = useCallback(async () => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');
      if (!token) {
        console.log('Token nao encontrado');
        setLoading(false);
        return;
      }

      const response = await fetch(`${API_URL}/estatisticas-atendimentos/`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (response.ok) {
        const data = await response.json();
        setDados({
          hoje: data.hoje || 0,
          semana: data.semana || 0,
          mes: data.mes || 0,
          label: data.label || 'Atendimentos',
        });
      } else {
        console.log('Erro ao buscar estatisticas:', response.status);
      }
    } catch (error) {
      console.error('Erro ao buscar estatisticas:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEstatisticas();
  }, [fetchEstatisticas]);

  // Permite refresh externo
  useEffect(() => {
    if (onRefresh) {
      fetchEstatisticas();
    }
  }, [onRefresh, fetchEstatisticas]);

  if (loading) {
    return (
      <View style={[styles.card, { backgroundColor: theme.card }]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>
            {dados.label}
          </Text>
        </View>
        <ActivityIndicator size="small" color={theme.primary} style={{ paddingVertical: 30 }} />
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.card }]}>
      <View style={styles.cardHeader}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>
          {dados.label}
        </Text>
      </View>

      <View style={styles.statsContainer}>
        <View style={styles.statItem}>
          <Text style={[styles.statNumber, { color: theme.primary }]}>
            {dados.hoje}
          </Text>
          <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
            Hoje
          </Text>
        </View>

        <View style={[styles.divider, { backgroundColor: theme.border }]} />

        <View style={styles.statItem}>
          <Text style={[styles.statNumber, { color: '#007AFF' }]}>
            {dados.semana}
          </Text>
          <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
            7 dias
          </Text>
        </View>

        <View style={[styles.divider, { backgroundColor: theme.border }]} />

        <View style={styles.statItem}>
          <Text style={[styles.statNumber, { color: '#FF9500' }]}>
            {dados.mes}
          </Text>
          <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
            30 dias
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },

  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },

  cardTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },

  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
  },

  statItem: {
    alignItems: 'center',
    flex: 1,
  },

  statNumber: {
    fontSize: 32,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  statLabel: {
    fontSize: 13,
    fontWeight: '600',
  },

  divider: {
    width: 1,
    height: 40,
  },
});
