import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchDetail, fetchList } from '../services/apiService';

export default function EvolucaoScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme } = useTheme();
  const theme = {
    ...baseTheme,
    success: isDarkMode ? '#32d74b' : '#34c759',
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    warning: isDarkMode ? '#ff9f0a' : '#ff9500',
  };

  const [pendencias, setPendencias] = useState([]);
  const [alunos, setAlunos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const [pendRes, alunosRes] = await Promise.all([
        fetchDetail('/alunos/pendentes-evolucao/'),
        fetchList('/evolucoes/alunos/'),
      ]);
      if (pendRes.success) {
        setPendencias(pendRes.data?.pendencias || []);
      }
      if (alunosRes.success) {
        setAlunos(Array.isArray(alunosRes.data) ? alunosRes.data : []);
      }
    } catch (e) {
      console.log('Erro pendências evolução:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar])
  );

  const formatarData = (d) => {
    const [y, m, dd] = (d || '').split('-');
    return `${dd}/${m}/${y}`;
  };
  const hhmm = (t) => (t || '').slice(0, 5);

  const abrir = (p) => {
    navigation.navigate('EvolucaoFormScreen', {
      aluno_id: p.aluno_id,
      aluno_nome: p.aluno_nome,
      matricula_plano_id: p.matricula_plano_id,
      data_aula: p.data_aula,
      aula_id: p.aula_id,
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ width: 60 }}>
          <Text style={[styles.backText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Evoluções</Text>
        <View style={{ width: 60 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                carregar();
              }}
              tintColor={theme.primary}
            />
          }
        >
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Sessões aguardando registro de evolução ({pendencias.length})
          </Text>

          {pendencias.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyIcon}>📋</Text>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>Tudo em dia!</Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                Nenhuma evolução pendente por aqui.
              </Text>
            </View>
          ) : (
            pendencias.map((p) => {
              const faltou = p.status === 'nao_compareceu';
              return (
                <TouchableOpacity
                  key={p.aula_id}
                  style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
                  onPress={() => abrir(p)}
                  activeOpacity={0.7}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.aluno, { color: theme.text }]}>{p.aluno_nome}</Text>
                    <Text style={[styles.info, { color: theme.textSecondary }]}>
                      {formatarData(p.data_aula)} · {hhmm(p.horario_inicio)}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: (faltou ? theme.danger : theme.success) + '22' },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: faltou ? theme.danger : theme.success }]}>
                      {faltou ? 'Faltou' : 'Realizada'}
                    </Text>
                  </View>
                  <Text style={[styles.seta, { color: theme.primary }]}>›</Text>
                </TouchableOpacity>
              );
            })
          )}

          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Histórico por aluno
          </Text>
          <Text style={[styles.sectionHint, { color: theme.textSecondary }]}>
            Prontuários já preenchidos e pendências de todos os alunos.
          </Text>

          {alunos.length === 0 ? (
            <Text style={[styles.emptySub, { color: theme.textSecondary, marginBottom: 12 }]}>
              Nenhum aluno com aulas registradas.
            </Text>
          ) : (
            alunos.map((a) => (
              <TouchableOpacity
                key={a.id}
                style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
                onPress={() => navigation.navigate('HistoricoEvolucaoScreen', {
                  aluno_id: a.id,
                  aluno_nome: a.nome,
                })}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.aluno, { color: theme.text }]}>{a.nome}</Text>
                  <Text style={[styles.info, { color: theme.textSecondary }]}>
                    {a.total_evolucoes || 0} evolução(ões)
                    {a.ultima_evolucao ? ` · última ${formatarData(a.ultima_evolucao)}` : ' · sem prontuário'}
                  </Text>
                  {a.pendencias > 0 ? (
                    <Text style={[styles.info, { color: theme.warning, fontWeight: '700' }]}>
                      {a.pendencias} pendente(s)
                    </Text>
                  ) : null}
                </View>
                <Text style={[styles.seta, { color: theme.primary }]}>›</Text>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingBottom: 14,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backText: { fontSize: 16, fontWeight: '600' },
  title: { fontSize: 18, fontWeight: '700' },
  subtitle: { fontSize: 13, marginBottom: 14 },
  sectionTitle: { fontSize: 17, fontWeight: '800', marginTop: 22, marginBottom: 3 },
  sectionHint: { fontSize: 12, marginBottom: 12 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
  },
  aluno: { fontSize: 16, fontWeight: '700' },
  info: { fontSize: 13, marginTop: 3 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, marginRight: 8 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  seta: { fontSize: 22, fontWeight: '700' },
  emptyBox: { alignItems: 'center', paddingVertical: 60 },
  emptyIcon: { fontSize: 44, marginBottom: 12 },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySub: { fontSize: 14, marginTop: 4 },
});
