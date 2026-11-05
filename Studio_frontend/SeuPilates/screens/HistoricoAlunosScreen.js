import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Modal } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchDetail } from '../services/apiService';

const PERIODOS = [
  { key: 'semana', label: 'Semana' },
  { key: 'mes', label: 'Mês' },
  { key: 'ano', label: 'Ano' },
  { key: 'todos', label: 'Tudo' },
];

export default function HistoricoAlunosScreen({ navigation }) {
  const { isDarkMode, theme } = useTheme();
  const [periodo, setPeriodo] = useState('mes');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailPage, setDetailPage] = useState(1);
  const [detailLoading, setDetailLoading] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const res = await fetchDetail(`/estudio/historico/alunos/?periodo=${periodo}&page=${page}&page_size=20`);
      setData(res.success ? res.data : null);
    } catch (e) {
      console.log('Erro histórico:', e);
    } finally { setLoading(false); setRefreshing(false); }
  }, [periodo, page]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const trocarPeriodo = (p) => { setPeriodo(p); setPage(1); setLoading(true); };

  const carregarDetalhe = useCallback(async (alunoId, page = 1) => {
    setDetailLoading(true);
    try {
      const res = await fetchDetail(`/estudio/historico/alunos/${alunoId}/?periodo=${periodo}&page=${page}&page_size=20`);
      if (res.success) { setDetail(res.data); setDetailPage(page); }
      else setDetail(null);
    } catch (e) {
      console.log('Erro detalhe histórico:', e);
      setDetail(null);
    } finally { setDetailLoading(false); }
  }, [periodo]);

  const abrirAluno = (aluno) => {
    setSelected(aluno); setDetail(null); carregarDetalhe(aluno.id, 1);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {isDarkMode && <AuroraLayer />}
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 8 }}><Text style={{ fontSize: 26, color: theme.text }}>‹</Text></TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Histórico de alunos</Text>
        <View style={{ width: 40 }} />
      </View>
      <View style={styles.periodRow}>
        {PERIODOS.map((p) => (
          <TouchableOpacity key={p.key} onPress={() => trocarPeriodo(p.key)} style={[styles.period, { borderColor: periodo === p.key ? theme.primary : theme.border, backgroundColor: periodo === p.key ? theme.primary + '22' : 'transparent' }]}>
            <Text style={{ color: periodo === p.key ? theme.primary : theme.textSecondary, fontWeight: '700' }}>{p.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {loading ? <View style={styles.center}><ActivityIndicator size="large" color={theme.primary} /></View> : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 90 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); carregar(); }} />}>
          <Text style={[styles.count, { color: theme.textSecondary }]}>{data?.total || 0} aluno(s) atendido(s)</Text>
          {(data?.alunos || []).map((a) => (
            <TouchableOpacity key={a.id} onPress={() => abrirAluno(a)} style={[styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.nome, { color: theme.text }]}>{a.nome || a.email}</Text>
                <Text style={[styles.sub, { color: theme.textSecondary }]}>{a.total_aulas} aula(s) • {a.finalizadas} finalizada(s) • {a.faltas} falta(s)</Text>
                <Text style={[styles.sub, { color: theme.textSecondary }]}>Última: {a.ultima_aula}</Text>
              </View>
              <Text style={{ color: theme.primary, fontSize: 20 }}>›</Text>
            </TouchableOpacity>
          ))}
          {(!data?.alunos || data.alunos.length === 0) && <Text style={[styles.sub, { color: theme.textSecondary }]}>Nenhum aluno no período.</Text>}
          <View style={styles.pager}>
            <TouchableOpacity disabled={page <= 1} onPress={() => { setPage(page - 1); setLoading(true); }} style={[styles.pageBtn, { borderColor: theme.border, opacity: page <= 1 ? 0.4 : 1 }]}><Text style={{ color: theme.primary, fontWeight: '700' }}>‹ Anterior</Text></TouchableOpacity>
            <Text style={{ color: theme.textSecondary }}>Página {page} de {data?.total_pages || 1}</Text>
            <TouchableOpacity disabled={page >= (data?.total_pages || 1)} onPress={() => { setPage(page + 1); setLoading(true); }} style={[styles.pageBtn, { borderColor: theme.border, opacity: page >= (data?.total_pages || 1) ? 0.4 : 1 }]}><Text style={{ color: theme.primary, fontWeight: '700' }}>Próxima ›</Text></TouchableOpacity>
          </View>
        </ScrollView>
      )}

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: theme.card }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: theme.text }]}>{selected?.nome || 'Aluno'}</Text>
                <Text style={[styles.sub, { color: theme.textSecondary }]}>{detail?.total || 0} aula(s) no período</Text>
              </View>
              <TouchableOpacity onPress={() => setSelected(null)}><Text style={{ color: theme.primary, fontWeight: '700' }}>Fechar</Text></TouchableOpacity>
            </View>
            {detailLoading ? <ActivityIndicator color={theme.primary} style={{ marginTop: 30 }} /> : (
              <ScrollView style={{ maxHeight: 520 }}>
                {(detail?.aulas || []).map((aula) => (
                  <View key={aula.id} style={[styles.detailRow, { borderColor: theme.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.text, fontWeight: '700' }}>{aula.data} • {aula.horario_inicio.slice(0,5)}–{aula.horario_fim.slice(0,5)}</Text>
                      <Text style={[styles.sub, { color: theme.textSecondary }]}>{aula.instrutora} • {aula.plano}</Text>
                      <Text style={[styles.sub, { color: aula.status === 'finalizada' ? theme.success : theme.warning }]}>{aula.status}{aula.substituiu ? ` • substituiu ${aula.substituiu}` : ''}</Text>
                    </View>
                    <Text style={{ color: theme.success, fontWeight: '700' }}>R$ {Number(aula.valor_instrutora || 0).toFixed(2)}</Text>
                  </View>
                ))}
                {(!detail?.aulas || detail.aulas.length === 0) && <Text style={[styles.sub, { color: theme.textSecondary, padding: 16 }]}>Nenhuma aula no período.</Text>}
                <View style={styles.pager}>
                  <TouchableOpacity disabled={detailPage <= 1} onPress={() => carregarDetalhe(selected.id, detailPage - 1)} style={{ opacity: detailPage <= 1 ? 0.4 : 1 }}><Text style={{ color: theme.primary }}>‹ Anterior</Text></TouchableOpacity>
                  <Text style={{ color: theme.textSecondary }}>{detailPage} / {detail?.total_pages || 1}</Text>
                  <TouchableOpacity disabled={detailPage >= (detail?.total_pages || 1)} onPress={() => carregarDetalhe(selected.id, detailPage + 1)} style={{ opacity: detailPage >= (detail?.total_pages || 1) ? 0.4 : 1 }}><Text style={{ color: theme.primary }}>Próxima ›</Text></TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 }, center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { paddingTop: 52, paddingBottom: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '700' },
  periodRow: { flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 0 },
  period: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 9, alignItems: 'center' },
  count: { fontSize: 13, marginBottom: 12 },
  row: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 8 },
  nome: { fontSize: 15, fontWeight: '700' }, sub: { fontSize: 12, marginTop: 3 },
  pager: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 },
  pageBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 20, fontWeight: '800' },
  detailRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingVertical: 10 },

});
