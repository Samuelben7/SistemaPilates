import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchList } from '../services/apiService';

// Tempo relativo: "hoje", "ontem", "há 3 dias", "há 2 meses", "há 1 ano"
function tempoRelativo(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const data = new Date(y, m - 1, d);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const diffDias = Math.floor((hoje - data) / 86400000);
  if (diffDias === 0) return 'hoje';
  if (diffDias === 1) return 'ontem';
  if (diffDias < 30) return `há ${diffDias} dias`;
  if (diffDias < 365) {
    const m2 = Math.floor(diffDias / 30);
    return `há ${m2} ${m2 === 1 ? 'mês' : 'meses'}`;
  }
  const a = Math.floor(diffDias / 365);
  return `há ${a} ${a === 1 ? 'ano' : 'anos'}`;
}

// Filtra do mapa_corporal só as regiões com algum trabalho marcado
function partesComTrabalho(mapa) {
  if (!mapa || typeof mapa !== 'object') return [];
  const out = [];
  Object.entries(mapa).forEach(([parte, val]) => {
    if (!val || typeof val !== 'object') return;
    const tags = [];
    if (val.alongamento) tags.push('Alongamento');
    if (val.fortalecimento) tags.push('Fortalecimento');
    if (val.mobilidade) tags.push('Mobilidade');
    if (tags.length) out.push({ parte, grupo: val.grupo || '', tags });
  });
  return out;
}

const PH_LABEL = { otimo: 'Ótimo', bom: 'Bom', ruim: 'Ruim' };
const PH_COLOR = { otimo: '#34c759', bom: '#5ac8fa', ruim: '#ff3b30' };

export default function HistoricoEvolucaoScreen({ navigation, route }) {
  const { aluno_id, aluno_nome } = route.params || {};
  const { isDarkMode, theme: baseTheme } = useTheme();
  const theme = {
    ...baseTheme,
    success: isDarkMode ? '#32d74b' : '#34c759',
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    warning: isDarkMode ? '#ff9f0a' : '#ff9500',
  };

  const [historico, setHistorico] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPaginas, setTotalPaginas] = useState(1);
  const [totalSessoes, setTotalSessoes] = useState(0);
  const PAGE_SIZE = 10;

  const carregar = useCallback(async () => {
    if (!aluno_id) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetchList('/evolucoes/', { aluno_id, page, page_size: PAGE_SIZE });
      const payload = res.success ? res.data : null;
      const lista = Array.isArray(payload) ? payload : (payload?.results || []);
      // Mais recente primeiro (backend às vezes não ordena)
      lista.sort((a, b) => (b.data_sessao || '').localeCompare(a.data_sessao || ''));
      setHistorico(lista);
      setTotalSessoes(Array.isArray(payload) ? lista.length : (payload?.count ?? lista.length));
      setTotalPaginas(Array.isArray(payload) ? 1 : (payload?.total_pages || 1));
    } catch (e) {
      console.log('Erro ao buscar histórico de evolução:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [aluno_id, page]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Recarrega quando volta pra tela (ex.: acabou de criar uma evolução)
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar])
  );

  // Resumo inteligente no topo
  const ultimaSessao = historico[0]?.data_sessao;
  const diasDesdeUltima = ultimaSessao
    ? Math.floor((new Date() - new Date(ultimaSessao.split('-').map(Number))) / 86400000)
    : null;
  const statusPendencia = diasDesdeUltima == null
    ? null
    : diasDesdeUltima > 7
    ? { cor: theme.danger, texto: 'Pendente há muito tempo' }
    : diasDesdeUltima > 3
    ? { cor: theme.warning, texto: 'Atenção' }
    : { cor: theme.success, texto: 'Em dia' };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ width: 60 }}>
          <Text style={[styles.backText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
          Prontuário
        </Text>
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
          {/* Cabeçalho do aluno */}
          <View style={styles.alunoBox}>
            <Text style={[styles.alunoNome, { color: theme.text }]}>{aluno_nome}</Text>
            <Text style={[styles.alunoSub, { color: theme.textSecondary }]}>
              Histórico completo de evolução
            </Text>
          </View>

          {/* Resumo (3 cards) */}
          <View style={styles.resumoRow}>
            <View style={[styles.resumoCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.resumoNum, { color: theme.primary }]}>{totalSessoes}</Text>
              <Text style={[styles.resumoLabel, { color: theme.textSecondary }]}>
                {totalSessoes === 1 ? 'sessão' : 'sessões'}
              </Text>
            </View>
            <View style={[styles.resumoCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.resumoNumP, { color: theme.text }]}>
                {tempoRelativo(ultimaSessao)}
              </Text>
              <Text style={[styles.resumoLabel, { color: theme.textSecondary }]}>
                última sessão
              </Text>
            </View>
            <View style={[styles.resumoCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              {statusPendencia ? (
                <Text style={[styles.resumoNumP, { color: statusPendencia.cor }]}>
                  {statusPendencia.texto}
                </Text>
              ) : (
                <Text style={[styles.resumoNumP, { color: theme.textSecondary }]}>—</Text>
              )}
              <Text style={[styles.resumoLabel, { color: theme.textSecondary }]}>
                status
              </Text>
            </View>
          </View>

          {/* Lista */}
          {totalSessoes === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyIcon}>📋</Text>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>Sem histórico</Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                Nenhuma evolução registrada ainda.
              </Text>
            </View>
          ) : (
            historico.map((h) => {
              const partes = partesComTrabalho(h.mapa_corporal);
              return (
                <View
                  key={h.id}
                  style={[styles.histCard, { borderColor: theme.border, backgroundColor: theme.card }]}
                >
                  <View style={styles.histTopo}>
                    <View>
                      <Text style={[styles.histData, { color: theme.text }]}>
                        {(h.data_sessao || '').split('-').reverse().join('/')}
                      </Text>
                      <Text style={[styles.histRelativo, { color: theme.textSecondary }]}>
                        {tempoRelativo(h.data_sessao)}
                      </Text>
                    </View>
                    {h.power_house ? (
                      <View
                        style={[
                          styles.phBadge,
                          { backgroundColor: (PH_COLOR[h.power_house] || theme.primary) + '22' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.phBadgeText,
                            { color: PH_COLOR[h.power_house] || theme.primary },
                          ]}
                        >
                          Power House: {PH_LABEL[h.power_house] || h.power_house}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Dor */}
                  <View style={styles.histLinha}>
                    <Text style={[styles.histRotulo, { color: theme.textSecondary }]}>
                      Dor na chegada
                    </Text>
                    <Text
                      style={[
                        styles.histValor,
                        { color: h.dor_chegada_tem ? theme.danger : theme.success },
                      ]}
                    >
                      {h.dor_chegada_tem ? `${h.dor_chegada_escala ?? '-'}/10` : 'Sem dor'}
                    </Text>
                  </View>
                  <View style={styles.histLinha}>
                    <Text style={[styles.histRotulo, { color: theme.textSecondary }]}>
                      Dor na saída
                    </Text>
                    <Text
                      style={[
                        styles.histValor,
                        { color: h.dor_saida_tem ? theme.danger : theme.success },
                      ]}
                    >
                      {h.dor_saida_tem ? `${h.dor_saida_escala ?? '-'}/10` : 'Sem dor'}
                    </Text>
                  </View>

                  {/* Mapa corporal */}
                  <View style={[styles.histSep, { backgroundColor: theme.border }]} />
                  <Text style={[styles.histSecao, { color: theme.text }]}>Mapa corporal</Text>
                  {partes.length === 0 ? (
                    <Text style={[styles.histRotulo, { color: theme.textSecondary }]}>
                      Nenhuma região trabalhada.
                    </Text>
                  ) : (
                    partes.map((p) => (
                      <View key={p.parte} style={styles.mapaRow}>
                        <Text style={[styles.mapaParte, { color: theme.text }]}>
                          {p.grupo ? `${p.grupo} · ` : ''}{p.parte}
                        </Text>
                        <View style={styles.mapaTags}>
                          {p.tags.map((t) => (
                            <View key={t} style={[styles.mapaTag, { backgroundColor: theme.success + '22' }]}>
                              <Text style={[styles.mapaTagText, { color: theme.success }]}>
                                {t}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ))
                  )}

                  {/* Observações */}
                  {h.observacoes ? (
                    <>
                      <View style={[styles.histSep, { backgroundColor: theme.border }]} />
                      <Text style={[styles.histSecao, { color: theme.text }]}>Observações</Text>
                      <Text style={[styles.histObs, { color: theme.text }]}>{h.observacoes}</Text>
                    </>
                  ) : null}
                </View>
              );
            })
          )}

          {totalSessoes > 0 && totalPaginas > 1 && (
            <View style={styles.pager}>
              <TouchableOpacity
                disabled={page <= 1}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
                style={[styles.pagerBtn, { borderColor: theme.border, opacity: page <= 1 ? 0.4 : 1 }]}
              >
                <Text style={[styles.pagerText, { color: theme.primary }]}>‹ Anterior</Text>
              </TouchableOpacity>
              <Text style={[styles.pagerInfo, { color: theme.textSecondary }]}>
                {page} / {totalPaginas}
              </Text>
              <TouchableOpacity
                disabled={page >= totalPaginas}
                onPress={() => setPage((p) => Math.min(totalPaginas, p + 1))}
                style={[styles.pagerBtn, { borderColor: theme.border, opacity: page >= totalPaginas ? 0.4 : 1 }]}
              >
                <Text style={[styles.pagerText, { color: theme.primary }]}>Próxima ›</Text>
              </TouchableOpacity>
            </View>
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
  backText: { fontSize: 15, fontWeight: '600' },
  title: { fontSize: 18, fontWeight: '700', flex: 1, textAlign: 'center' },
  alunoBox: { marginBottom: 14 },
  alunoNome: { fontSize: 22, fontWeight: '800' },
  alunoSub: { fontSize: 13, marginTop: 4 },
  resumoRow: { flexDirection: 'row', marginBottom: 18 },
  resumoCard: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    marginHorizontal: 4,
  },
  resumoNum: { fontSize: 26, fontWeight: '800' },
  resumoNumP: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  resumoLabel: { fontSize: 11, marginTop: 4, textAlign: 'center' },
  histCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 16, marginBottom: 12 },
  histTopo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  histData: { fontSize: 17, fontWeight: '800' },
  histRelativo: { fontSize: 11, marginTop: 2 },
  phBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, marginLeft: 8 },
  phBadgeText: { fontSize: 12, fontWeight: '700' },
  histLinha: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  histRotulo: { fontSize: 13 },
  histValor: { fontSize: 14, fontWeight: '700' },
  histSep: { height: StyleSheet.hairlineWidth, marginVertical: 12 },
  histSecao: { fontSize: 14, fontWeight: '800', marginBottom: 8 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 16, marginBottom: 8, gap: 14 },
  pagerBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  pagerText: { fontSize: 13, fontWeight: '700' },
  pagerInfo: { fontSize: 13, fontWeight: '600' },
  mapaRow: { marginBottom: 10 },
  mapaParte: { fontSize: 14, fontWeight: '600', marginBottom: 5 },
  mapaTags: { flexDirection: 'row', flexWrap: 'wrap' },
  mapaTag: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    marginRight: 6,
    marginBottom: 6,
  },
  mapaTagText: { fontSize: 11, fontWeight: '700' },
  histObs: { fontSize: 14, lineHeight: 20, fontStyle: 'italic' },
  emptyBox: { alignItems: 'center', paddingVertical: 60 },
  emptyIcon: { fontSize: 44, marginBottom: 12 },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySub: { fontSize: 14, marginTop: 4, textAlign: 'center', paddingHorizontal: 20 },
});
