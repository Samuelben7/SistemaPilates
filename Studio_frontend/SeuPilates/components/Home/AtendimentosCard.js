import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../../contexts/ThemeContext';
import { fetchDetail } from '../../services/apiService';

export default function AtendimentosCard({ theme, onRefresh }) {
  const { isDarkMode } = useTheme();
  // Vidro roxo só no escuro; no claro mantém o card sólido original.
  const cardStyle = isDarkMode
    ? {
        backgroundColor: 'rgba(255,255,255,0.07)',
        borderWidth: 1,
        borderColor: 'rgba(168,85,247,0.28)',
      }
    : { backgroundColor: theme.card };
  const [loading, setLoading] = useState(true);
  const [modo, setModo] = useState('generico'); // 'generico' | 'instrutora'
  const [dados, setDados] = useState({
    label: 'Atendimentos',
    aulas: { hoje: 0, semana: 0, mes: 0 },
    faltas: { hoje: 0, semana: 0, mes: 0 },
  });
  const [instr, setInstr] = useState({
    previstas_semana: 0,
    previstas_mes: 0,
    dadas_semana: 0,
    dadas_mes: 0,
  });

  const fetchEstatisticas = useCallback(async () => {
    try {
      const tipo = await AsyncStorage.getItem('@userTipo');
      if (tipo === 'instrutora') {
        setModo('instrutora');
        // Usa apiService (com refresh automático de token).
        const res = await fetchDetail('/instrutoras/meu-resumo/');
        if (res.success && res.data) {
          setInstr({
            previstas_semana: res.data.previstas_semana || 0,
            previstas_mes: res.data.previstas_mes || 0,
            dadas_semana: res.data.dadas_semana || 0,
            dadas_mes: res.data.dadas_mes || 0,
          });
        }
      } else {
        setModo('generico');
        const res = await fetchDetail('/estatisticas-atendimentos/');
        if (res.success && res.data) {
          const d = res.data;
          setDados({
            label: d.label || 'Atendimentos',
            aulas: d.aulas || { hoje: d.hoje || 0, semana: d.semana || 0, mes: d.mes || 0 },
            faltas: d.faltas || { hoje: 0, semana: 0, mes: 0 },
          });
        }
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
      <View style={[styles.card, cardStyle]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>
            {dados.label}
          </Text>
        </View>
        <ActivityIndicator size="small" color={theme.primary} style={{ paddingVertical: 30 }} />
      </View>
    );
  }

  // Instrutora: Aulas previstas (semana/mês) x Aulas dadas (semana/mês)
  if (modo === 'instrutora') {
    return (
      <View style={[styles.card, cardStyle]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Minhas aulas</Text>
        </View>
        <View style={styles.grid2}>
          <View style={styles.col2}>
            <Text style={[styles.colTitle, { color: theme.textSecondary }]}>Previstas</Text>
            <View style={styles.linha2}>
              <Text style={[styles.num2, { color: theme.primary }]}>{instr.previstas_semana}</Text>
              <Text style={[styles.tag2, { color: theme.textSecondary }]}>semana</Text>
            </View>
            <View style={styles.linha2}>
              <Text style={[styles.num2, { color: theme.primary }]}>{instr.previstas_mes}</Text>
              <Text style={[styles.tag2, { color: theme.textSecondary }]}>mês</Text>
            </View>
          </View>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <View style={styles.col2}>
            <Text style={[styles.colTitle, { color: theme.textSecondary }]}>Dadas</Text>
            <View style={styles.linha2}>
              <Text style={[styles.num2, { color: '#32C759' }]}>{instr.dadas_semana}</Text>
              <Text style={[styles.tag2, { color: theme.textSecondary }]}>semana</Text>
            </View>
            <View style={styles.linha2}>
              <Text style={[styles.num2, { color: '#32C759' }]}>{instr.dadas_mes}</Text>
              <Text style={[styles.tag2, { color: theme.textSecondary }]}>mês</Text>
            </View>
          </View>
        </View>
      </View>
    );
  }

  const Linha = ({ titulo, cor, vals }) => (
    <View style={styles.linhaRow}>
      <Text style={[styles.linhaTitulo, { color: theme.text }]}>{titulo}</Text>
      <View style={styles.linhaVals}>
        <View style={styles.linhaCell}>
          <Text style={[styles.linhaNum, { color: cor }]}>{vals.hoje}</Text>
          <Text style={[styles.linhaLabel, { color: theme.textSecondary }]}>hoje</Text>
        </View>
        <View style={styles.linhaCell}>
          <Text style={[styles.linhaNum, { color: cor }]}>{vals.semana}</Text>
          <Text style={[styles.linhaLabel, { color: theme.textSecondary }]}>semana</Text>
        </View>
        <View style={styles.linhaCell}>
          <Text style={[styles.linhaNum, { color: cor }]}>{vals.mes}</Text>
          <Text style={[styles.linhaLabel, { color: theme.textSecondary }]}>mês</Text>
        </View>
      </View>
    </View>
  );

  return (
    <View style={[styles.card, cardStyle]}>
      <View style={styles.cardHeader}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>{dados.label}</Text>
      </View>
      <Linha titulo="Aulas dadas" cor="#32C759" vals={dados.aulas} />
      <View style={[styles.hDivider, { backgroundColor: theme.border }]} />
      <Linha titulo="Faltas" cor="#FF453A" vals={dados.faltas} />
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
    elevation: 0,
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

  // Linha "Aulas dadas" / "Faltas" (hoje/semana/mês)
  linhaRow: { marginVertical: 4 },
  linhaTitulo: { fontSize: 13, fontWeight: '700', marginBottom: 8 },
  linhaVals: { flexDirection: 'row', justifyContent: 'space-around' },
  linhaCell: { alignItems: 'center', flex: 1 },
  linhaNum: { fontSize: 26, fontWeight: '800' },
  linhaLabel: { fontSize: 11, marginTop: 2 },
  hDivider: { height: StyleSheet.hairlineWidth, marginVertical: 12 },

  // Layout 2x2 da instrutora (previstas x dadas)
  grid2: { flexDirection: 'row', alignItems: 'stretch' },
  col2: { flex: 1, alignItems: 'center' },
  colTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 8 },
  linha2: { flexDirection: 'row', alignItems: 'baseline', marginVertical: 3 },
  num2: { fontSize: 24, fontWeight: '800', minWidth: 34, textAlign: 'right' },
  tag2: { fontSize: 13, marginLeft: 8 },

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
