import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Modal,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { BlurView } from 'expo-blur';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import Avatar from '../components/Avatar';
import { fetchList, fetchDetail, createResource, resolveFotoUrl } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

// Agenda de reposição pelo ESTÚDIO: a dona escolhe um aluno, vê os créditos
// (faltas justificadas com direito a reposição) e agenda em um horário livre
// de qualquer instrutora com vaga. Reusa os endpoints /alunos/{id}/reposicoes/*
// (autorizar() já libera o dono do estúdio).
export default function ReposicaoEstudioScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();

  const [alunos, setAlunos] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [alunoSel, setAlunoSel] = useState(null);
  const [creditos, setCreditos] = useState([]);
  const [proximas, setProximas] = useState([]);
  const [faltas, setFaltas] = useState([]);
  const [loadingCreditos, setLoadingCreditos] = useState(false);
  const [marcandoKey, setMarcandoKey] = useState(null);
  const [creditandoKey, setCreditandoKey] = useState(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [creditoSel, setCreditoSel] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [agendandoKey, setAgendandoKey] = useState(null);

  const hhmm = (t) => (t || '').slice(0, 5);
  const formatarData = (d) => {
    const [, m, dd] = (d || '').split('-');
    return dd && m ? `${dd}/${m}` : d;
  };

  const carregarAlunos = useCallback(async () => {
    try {
      const eid = await AsyncStorage.getItem('@estudioId');
      const p = eid ? { estudio_id: eid, estudio: eid } : null;
      const res = await fetchList(API_ENDPOINTS.ALUNOS.BASE, p);
      setAlunos(res.success ? (res.data || []) : []);
    } catch (e) {
      console.log('Erro ao carregar alunos:', e?.message);
      setAlunos([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    carregarAlunos();
  }, [carregarAlunos]);

  const carregarAlunoDados = useCallback(async (aluno) => {
    setLoadingCreditos(true);
    try {
      const [credRes, painelRes, faltasRes] = await Promise.all([
        fetchDetail(`/alunos/${aluno.id}/reposicoes/`),
        fetchDetail(`/alunos/${aluno.id}/painel/?dias=14`),
        fetchDetail(`/alunos/${aluno.id}/reposicoes/faltas`),
      ]);
      setCreditos(credRes.success && Array.isArray(credRes.data) ? credRes.data : []);
      const px = painelRes.success ? (painelRes.data?.proximas_aulas || []) : [];
      // Só as que ainda dá pra marcar ausência (status aguardando).
      setProximas(px.filter((a) => a.status === 'aguardando'));
      setFaltas(faltasRes.success && Array.isArray(faltasRes.data) ? faltasRes.data : []);
    } catch (e) {
      setCreditos([]);
      setProximas([]);
      setFaltas([]);
    } finally {
      setLoadingCreditos(false);
    }
  }, []);

  // Dona converte uma falta do mês em crédito de reposição (caso do idoso).
  const darCredito = async (falta) => {
    setCreditandoKey(falta.aula_id);
    const res = await createResource(`/alunos/${alunoSel.id}/reposicoes/credito`, { aula_id: falta.aula_id });
    setCreditandoKey(null);
    if (res.success) {
      Alert.alert('Crédito liberado ✅', 'A falta virou crédito. Agende a reposição abaixo.');
      carregarAlunoDados(alunoSel);
    } else {
      Alert.alert('Ops', res.error || 'Não foi possível liberar o crédito.');
    }
  };

  const selecionarAluno = (aluno) => {
    setAlunoSel(aluno);
    setCreditos([]);
    setProximas([]);
    setFaltas([]);
    carregarAlunoDados(aluno);
  };

  const marcarAusencia = (aula) => {
    Alert.alert(
      'Marcar ausência do aluno?',
      `${aula.dia_nome} ${formatarData(aula.data)} às ${hhmm(aula.inicio)}${aula.instrutora_nome ? ` · ${aula.instrutora_nome}` : ''}.\n\nDentro do prazo de antecedência, gera crédito de reposição e libera a vaga.`,
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Confirmar ausência',
          style: 'destructive',
          onPress: async () => {
            const key = `${aula.data}-${aula.inicio}`;
            setMarcandoKey(key);
            const res = await createResource(`/alunos/${alunoSel.id}/presenca/`, {
              matricula_plano_id: aula.matricula_plano_id,
              atribuicao_id: aula.atribuicao_id,
              data_aula: aula.data,
              horario_inicio: aula.inicio,
              horario_fim: aula.fim,
              acao: 'ausencia',
            });
            setMarcandoKey(null);
            if (res.success) {
              Alert.alert(
                res.data?.permite_reposicao ? 'Ausência registrada ✅ (com reposição)' : 'Ausência registrada',
                res.data?.mensagem || ''
              );
              carregarAlunoDados(alunoSel);
            } else {
              Alert.alert('Ops', res.error || 'Não foi possível registrar a ausência.');
            }
          },
        },
      ]
    );
  };

  const abrirAgendamento = async (credito) => {
    setCreditoSel(credito);
    setModalVisible(true);
    setSlotsLoading(true);
    const res = await fetchDetail(`/alunos/${alunoSel.id}/reposicoes/horarios/?dias=21`);
    setSlots(res.success && Array.isArray(res.data) ? res.data : []);
    setSlotsLoading(false);
  };

  const recarregarSlots = async () => {
    setSlotsLoading(true);
    const r = await fetchDetail(`/alunos/${alunoSel.id}/reposicoes/horarios/?dias=21`);
    setSlots(r.success && Array.isArray(r.data) ? r.data : []);
    setSlotsLoading(false);
  };

  const agendarSlot = async (slot) => {
    const key = `${slot.data}-${slot.inicio}`;
    setAgendandoKey(key);
    const res = await createResource(`/alunos/${alunoSel.id}/reposicoes/agendar/`, {
      credito_id: creditoSel.credito_id,
      atribuicao_id: slot.atribuicao_id,
      data_aula: slot.data,
      horario_inicio: slot.inicio,
      horario_fim: slot.fim,
    });
    setAgendandoKey(null);
    if (res.success) {
      setModalVisible(false);
      Alert.alert('Reposição agendada ✅', res.data?.mensagem || 'A reposição foi agendada com sucesso.');
      carregarAlunoDados(alunoSel);
      return;
    }
    const errStr = (res.error || '').toLowerCase();
    if (errStr.includes('lotou') || errStr.includes('lotado') || errStr.includes('cheio')) {
      Alert.alert('Horário lotou', 'Esse horário lotou. Atualizando a lista…', [
        { text: 'OK', onPress: recarregarSlots },
      ]);
    } else if (errStr.includes('limite')) {
      Alert.alert('Limite do mês', res.error || 'O aluno atingiu o limite de reposições do mês.');
    } else if (errStr.includes('crédito') || errStr.includes('credito') || errStr.includes('utilizad')) {
      Alert.alert('Crédito já utilizado', 'Esse crédito de reposição já foi usado.', [
        { text: 'OK', onPress: () => { setModalVisible(false); carregarAlunoDados(alunoSel); } },
      ]);
    } else {
      Alert.alert('Ops', res.error || 'Não foi possível agendar.');
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    if (alunoSel) carregarAlunoDados(alunoSel);
    carregarAlunos();
  };

  const alunosFiltrados = alunos.filter((a) => {
    const nome = `${a.first_name || ''} ${a.last_name || ''} ${a.email || ''}`.toLowerCase();
    return nome.includes(query.trim().toLowerCase());
  });

  const cardGlass = isDarkMode
    ? { backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(168,85,247,0.28)' }
    : { backgroundColor: theme.card };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {isDarkMode && <AuroraLayer />}
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      {/* Header */}
      <View style={[styles.header, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : theme.card }]}>
        <TouchableOpacity style={styles.headerBtn} onPress={() => navigation.goBack()}>
          <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Agendar Reposição</Text>
        <TouchableOpacity style={styles.headerBtn} onPress={toggleTheme}>
          <Text style={{ fontSize: 20 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} colors={[theme.primary]} />}
        >
          {/* Aluno selecionado OU seletor */}
          {alunoSel ? (
            <View style={[styles.alunoHeader, cardGlass]}>
              <Avatar
                foto={alunoSel.foto_perfil_url || alunoSel.foto_perfil}
                nome={`${alunoSel.first_name || ''} ${alunoSel.last_name || ''}`.trim() || alunoSel.email}
                size={48}
                color={theme.primary}
              />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={[styles.alunoNome, { color: theme.text }]} numberOfLines={1}>
                  {alunoSel.first_name} {alunoSel.last_name}
                </Text>
                <Text style={[styles.alunoSub, { color: theme.textSecondary }]} numberOfLines={1}>
                  {alunoSel.email}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.trocarBtn, { backgroundColor: theme.primary + '22' }]}
                onPress={() => { setAlunoSel(null); setCreditos([]); }}
              >
                <Text style={[styles.trocarTxt, { color: theme.primary }]}>Trocar</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                Escolha o aluno para agendar a reposição
              </Text>
              <TextInput
                style={[styles.search, cardGlass, { color: theme.text }]}
                placeholder="Buscar aluno…"
                placeholderTextColor={theme.textSecondary}
                value={query}
                onChangeText={setQuery}
              />
              {alunosFiltrados.map((a) => (
                <TouchableOpacity key={a.id} style={[styles.alunoRow, cardGlass]} onPress={() => selecionarAluno(a)} activeOpacity={0.7}>
                  <Avatar
                    foto={a.foto_perfil_url || a.foto_perfil}
                    nome={`${a.first_name || ''} ${a.last_name || ''}`.trim() || a.email}
                    size={42}
                    color={theme.primary}
                  />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[styles.alunoNome, { color: theme.text }]} numberOfLines={1}>
                      {a.first_name} {a.last_name}
                    </Text>
                    <Text style={[styles.alunoSub, { color: theme.textSecondary }]} numberOfLines={1}>
                      {a.email}
                    </Text>
                  </View>
                  <Text style={{ color: theme.primary, fontSize: 22 }}>›</Text>
                </TouchableOpacity>
              ))}
              {alunosFiltrados.length === 0 && (
                <Text style={[styles.empty, { color: theme.textSecondary }]}>Nenhum aluno encontrado.</Text>
              )}
            </>
          )}

          {/* Faltas do mês → dar crédito (caso do idoso: já teve falta, a dona remarca) */}
          {alunoSel && !loadingCreditos && faltas.length > 0 && (
            <View style={{ marginTop: 20 }}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Faltas deste mês</Text>
              <Text style={[styles.hint, { color: theme.textSecondary, marginBottom: 10 }]}>
                Teve falta e quer remarcar? Toque em "Dar crédito" e depois agende a reposição.
              </Text>
              {faltas.map((f) => (
                <View key={f.aula_id} style={[styles.proximaCard, cardGlass]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.creditoTitulo, { color: theme.text }]}>
                      ⚠️ Falta em {formatarData(f.data)} · {hhmm(f.horario_inicio)}
                    </Text>
                    <Text style={[styles.creditoSub, { color: theme.textSecondary }]} numberOfLines={1}>
                      {f.instrutora_nome || 'Instrutora'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.agendarBtn, { backgroundColor: theme.primary }]}
                    disabled={creditandoKey === f.aula_id}
                    onPress={() => darCredito(f)}
                  >
                    {creditandoKey === f.aula_id ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Text style={styles.agendarBtnTxt}>Dar crédito</Text>
                    )}
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          {/* Marcar ausência do aluno (dona controla — idoso avisa por ligação) */}
          {alunoSel && !loadingCreditos && proximas.length > 0 && (
            <View style={{ marginTop: 20 }}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Avisar ausência</Text>
              <Text style={[styles.hint, { color: theme.textSecondary, marginBottom: 10 }]}>
                Se o aluno ligou avisando que não vai, marque aqui. Dentro do prazo, vira crédito de reposição e libera a vaga.
              </Text>
              {proximas.map((aula) => {
                const key = `${aula.data}-${aula.inicio}`;
                return (
                  <View key={`${aula.atribuicao_id}-${key}`} style={[styles.proximaCard, cardGlass]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.creditoTitulo, { color: theme.text }]}>
                        {aula.dia_nome} {formatarData(aula.data)} · {hhmm(aula.inicio)}
                      </Text>
                      <Text style={[styles.creditoSub, { color: theme.textSecondary }]} numberOfLines={1}>
                        {aula.instrutora_nome || 'Instrutora'}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.ausenciaBtn, { borderColor: theme.danger }]}
                      disabled={marcandoKey === key}
                      onPress={() => marcarAusencia(aula)}
                    >
                      {marcandoKey === key ? (
                        <ActivityIndicator size="small" color={theme.danger} />
                      ) : (
                        <Text style={[styles.ausenciaBtnTxt, { color: theme.danger }]}>Não vai</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}

          {/* Créditos do aluno selecionado */}
          {alunoSel && (
            <View style={{ marginTop: 20 }}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Reposições a agendar</Text>
              {loadingCreditos ? (
                <ActivityIndicator size="small" color={theme.primary} style={{ paddingVertical: 24 }} />
              ) : creditos.length > 0 ? (
                creditos.map((c) => (
                  <View key={c.credito_id} style={[styles.creditoCard, { backgroundColor: theme.success + '18', borderColor: theme.success + '55' }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.creditoTitulo, { color: theme.text }]}>🔁 Reposição disponível</Text>
                      <Text style={[styles.creditoSub, { color: theme.textSecondary }]}>
                        Falta em {formatarData(c.origem_data)} às {hhmm(c.origem_inicio)}
                        {c.instrutora_nome ? ` · ${c.instrutora_nome}` : ''}
                      </Text>
                    </View>
                    <TouchableOpacity style={[styles.agendarBtn, { backgroundColor: theme.success }]} onPress={() => abrirAgendamento(c)}>
                      <Text style={styles.agendarBtnTxt}>Agendar</Text>
                    </TouchableOpacity>
                  </View>
                ))
              ) : (
                <View style={[styles.creditoVazio, cardGlass]}>
                  <Text style={[styles.empty, { color: theme.textSecondary }]}>
                    Este aluno não tem créditos de reposição no momento.{'\n'}
                    (Créditos vêm de faltas justificadas dentro do prazo.)
                  </Text>
                </View>
              )}
            </View>
          )}

          <View style={{ height: 60 }} />
        </ScrollView>
      )}

      {/* Modal de horários livres */}
      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => setModalVisible(false)}>
        <BlurView intensity={isDarkMode ? 55 : 40} tint={isDarkMode ? 'dark' : 'light'} style={styles.modalOverlay}>
          <View style={[styles.modalContent, isDarkMode
            ? { backgroundColor: 'rgba(26,14,44,0.72)', borderWidth: 1, borderColor: 'rgba(168,85,247,0.35)' }
            : { backgroundColor: 'rgba(255,255,255,0.9)' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>Horários com vaga</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Text style={{ fontSize: 28, color: theme.text }}>×</Text>
              </TouchableOpacity>
            </View>

            {slotsLoading ? (
              <ActivityIndicator size="large" color={theme.primary} style={{ paddingVertical: 40 }} />
            ) : (
              <ScrollView style={{ maxHeight: 460 }}>
                {slots.length > 0 ? slots.map((slot) => {
                  const key = `${slot.data}-${slot.inicio}`;
                  return (
                    <TouchableOpacity
                      key={`${slot.atribuicao_id}-${key}`}
                      style={[styles.slotRow, { borderColor: theme.primary + '55', backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : '#faf7ff' }]}
                      disabled={agendandoKey === key}
                      onPress={() => agendarSlot(slot)}
                      activeOpacity={0.7}
                    >
                      <Avatar foto={resolveFotoUrl(slot.instrutora_foto)} nome={slot.instrutora_nome} size={40} color={theme.primary} />
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={[styles.slotInstr, { color: theme.text }]}>{slot.instrutora_nome}</Text>
                        <Text style={[styles.slotWhen, { color: theme.textSecondary }]}>
                          {slot.dia_nome} {formatarData(slot.data)} · {hhmm(slot.inicio)}–{hhmm(slot.fim)}
                        </Text>
                        <Text style={[styles.vagaTxt, { color: theme.success, marginTop: 2 }]}>{slot.vagas_livres} vaga(s)</Text>
                      </View>
                      {agendandoKey === key ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <View style={[styles.selecionarBtn, { backgroundColor: theme.primary }]}>
                          <Text style={styles.selecionarBtnTxt}>Selecionar</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                }) : (
                  <Text style={[styles.empty, { color: theme.textSecondary, paddingVertical: 30 }]}>
                    Nenhum horário com vaga nos próximos 21 dias.
                  </Text>
                )}
              </ScrollView>
            )}
          </View>
        </BlurView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 12, paddingTop: 60, paddingBottom: 16,
  },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: 'bold' },
  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 20 },
  hint: { fontSize: 14, marginBottom: 12 },
  search: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, fontSize: 15, marginBottom: 16 },
  alunoRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 12, marginBottom: 10 },
  alunoHeader: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, padding: 14 },
  alunoNome: { fontSize: 16, fontWeight: '700' },
  alunoSub: { fontSize: 12, marginTop: 2 },
  trocarBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  trocarTxt: { fontSize: 13, fontWeight: '700' },
  empty: { fontSize: 14, textAlign: 'center' },
  sectionTitle: { fontSize: 17, fontWeight: 'bold', marginBottom: 12 },
  creditoCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 10 },
  creditoTitulo: { fontSize: 15, fontWeight: '700' },
  creditoSub: { fontSize: 12, marginTop: 3 },
  agendarBtn: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  agendarBtnTxt: { color: '#fff', fontSize: 14, fontWeight: '700' },
  creditoVazio: { borderRadius: 14, padding: 20 },
  proximaCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 14, marginBottom: 10 },
  ausenciaBtn: { borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 9 },
  ausenciaBtnTxt: { fontSize: 14, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(10,4,20,0.25)', justifyContent: 'flex-end' },
  modalContent: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '82%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 19, fontWeight: 'bold' },
  slotRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10 },
  slotInstr: { fontSize: 15, fontWeight: '700' },
  slotWhen: { fontSize: 12, marginTop: 2 },
  vagaPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
  vagaTxt: { fontSize: 12, fontWeight: '700' },
  selecionarBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12 },
  selecionarBtnTxt: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
