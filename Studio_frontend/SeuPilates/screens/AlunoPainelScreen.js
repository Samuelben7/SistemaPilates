import React, { useState, useCallback, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Linking,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchDetail, createResource, resolveFotoUrl } from '../services/apiService';
import Avatar from '../components/Avatar';
import BottomTabBar from '../components/BottomTabBar';

const STATUS_LABEL = {
  aguardando: { txt: 'A confirmar', cor: '#8e8e93' },
  confirmado: { txt: 'Presença confirmada ✓', cor: '#32d74b' },
  finalizada: { txt: 'Presença ✓', cor: '#32d74b' },
  nao_compareceu: { txt: 'Faltou', cor: '#ff453a' },
  ausencia_justificada: { txt: 'Avisou ausência', cor: '#ff9f0a' },
  ausencia_profissional: { txt: 'Cancelada', cor: '#ff9f0a' },
};

export default function AlunoPainelScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();
  const theme = {
    ...baseTheme,
    success: isDarkMode ? '#32d74b' : '#34c759',
    warning: isDarkMode ? '#ff9f0a' : '#ff9500',
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
  };

  const [alunoId, setAlunoId] = useState(null);
  const [nome, setNome] = useState('');
  const [foto, setFoto] = useState('');
  const [painel, setPainel] = useState(null);
  const [creditos, setCreditos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState(null);
  // Agendamento de reposição
  const [modalVisible, setModalVisible] = useState(false);
  const [creditoSel, setCreditoSel] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [agendandoKey, setAgendandoKey] = useState(null);
  const [pagando, setPagando] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const kv = Object.fromEntries(
        await AsyncStorage.multiGet(['@userId', '@userName', '@userPhoto'])
      );
      const id = kv['@userId'];
      setAlunoId(id);
      setNome(kv['@userName'] || 'Aluno');
      setFoto(kv['@userPhoto'] || '');
      if (!id) {
        setLoading(false);
        return;
      }
      const [res, credRes] = await Promise.all([
        fetchDetail(`/alunos/${id}/painel/?dias=14`),
        fetchDetail(`/alunos/${id}/reposicoes/`),
      ]);
      if (res.success) setPainel(res.data);
      if (credRes.success) setCreditos(Array.isArray(credRes.data) ? credRes.data : []);
    } catch (e) {
      console.log('Erro painel aluno:', e);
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

  // Ação rápida na notificação de lembrete: Confirmar presença.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(async (response) => {
      const data = response.notification.request.content.data || {};
      if (data.tipo !== 'lembrete_aula') return;
      if (response.actionIdentifier !== 'CONFIRMAR') return;

      const id = await AsyncStorage.getItem('@userId');
      if (!id) return;

      const result = await createResource(`/alunos/${id}/presenca/`, {
        matricula_plano_id: data.matricula_plano_id,
        atribuicao_id: data.atribuicao_id,
        data_aula: data.data_aula,
        horario_inicio: data.horario_inicio,
        horario_fim: data.horario_fim,
        acao: 'confirmar',
      });

      if (result.success) {
        Alert.alert('Presença confirmada ✅', 'A instrutora e a dona foram avisadas.');
        carregar();
      } else {
        Alert.alert('Ops', result.error || 'Não foi possível confirmar a presença.');
      }
    });

    return () => sub.remove();
  }, [carregar]);

  const pagarMatriculaAsaas = async (modo, billingType) => {
    if (!contrato?.matricula_plano_id) return;
    setPagando(modo);
    const res = await createResource(
      `/finance/matriculas/${contrato.matricula_plano_id}/cobranca/`,
      { modo, billing_type: billingType }
    );
    setPagando(null);
    if (!res.success) {
      Alert.alert('Ops', res.error || 'Não foi possível gerar a cobrança.');
      return;
    }
    const url = res.data?.invoice_url;
    if (!url) {
      Alert.alert('Cobrança criada', 'Abra o Asaas para concluir o pagamento.');
      return;
    }
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Cobrança criada', 'Copie o link e abra no navegador para pagar.', [
        { text: 'OK' },
      ]);
    }
  };

  const marcar = async (aula, acao) => {
    const key = `${aula.data}-${aula.inicio}`;
    setBusyKey(key + acao);
    const res = await createResource(`/alunos/${alunoId}/presenca/`, {
      matricula_plano_id: aula.matricula_plano_id,
      atribuicao_id: aula.atribuicao_id,
      data_aula: aula.data,
      horario_inicio: aula.inicio,
      horario_fim: aula.fim,
      acao,
    });
    setBusyKey(null);
    if (res.success) {
      if (acao === 'ausencia') {
        Alert.alert(
          res.data?.permite_reposicao ? 'Ausência registrada ✅' : 'Ausência registrada',
          res.data?.mensagem || ''
        );
      } else if (acao === 'confirmar') {
        Alert.alert('Presença confirmada ✅', 'A instrutora e a dona foram avisadas.');
      }
      carregar();
    } else {
      Alert.alert('Ops', res.error || 'Não foi possível registrar.');
    }
  };

  const confirmarAusencia = (aula) => {
    Alert.alert(
      'Avisar que não vai?',
      `Aula de ${formatarData(aula.data)} às ${hhmm(aula.inicio)}. Avisando com antecedência você pode ter direito a reposição.`,
      [
        { text: 'Voltar', style: 'cancel' },
        { text: 'Não vou', style: 'destructive', onPress: () => marcar(aula, 'ausencia') },
      ]
    );
  };

  const abrirAgendamento = async (credito) => {
    setCreditoSel(credito);
    setModalVisible(true);
    setSlotsLoading(true);
    const res = await fetchDetail(`/alunos/${alunoId}/reposicoes/horarios/?dias=21`);
    setSlots(res.success && Array.isArray(res.data) ? res.data : []);
    setSlotsLoading(false);
  };

  const agendarSlot = async (slot) => {
    const key = `${slot.data}-${slot.inicio}`;
    setAgendandoKey(key);
    const res = await createResource(`/alunos/${alunoId}/reposicoes/agendar/`, {
      credito_id: creditoSel.credito_id,
      atribuicao_id: slot.atribuicao_id,
      data_aula: slot.data,
      horario_inicio: slot.inicio,
      horario_fim: slot.fim,
    });
    setAgendandoKey(null);
    if (res.success) {
      setModalVisible(false);
      Alert.alert('Reposição agendada ✅', res.data?.mensagem || '');
      carregar();
      return;
    }
    // Erro: tenta distinguir 409 (slot lotou / crédito já usado) dos demais
    // pra dar mensagem útil e (no caso de slot lotado) recarregar os slots.
    const errStr = (res.error || '').toLowerCase();
    const isSlotLotado = errStr.includes('lotou') || errStr.includes('lotado') || errStr.includes('cheio');
    const isCreditoUsado = errStr.includes('crédito') || errStr.includes('credito') || errStr.includes('utilizad');
    if (isSlotLotado) {
      Alert.alert('Horário lotou', 'Esse horário lotou enquanto você decidia. Atualizando a lista…', [
        {
          text: 'OK',
          onPress: async () => {
            // Recarrega só a lista de slots (sem fechar o modal).
            setSlotsLoading(true);
            const r = await fetchDetail(`/alunos/${alunoId}/reposicoes/horarios/?dias=21`);
            setSlots(r.success && Array.isArray(r.data) ? r.data : []);
            setSlotsLoading(false);
          },
        },
      ]);
    } else if (isCreditoUsado) {
      Alert.alert('Crédito já utilizado', 'Esse crédito de reposição já foi usado. Atualizando a lista…', [
        {
          text: 'OK',
          onPress: () => {
            setModalVisible(false);
            carregar();
          },
        },
      ]);
    } else {
      Alert.alert('Ops', res.error || 'Não foi possível agendar.');
    }
  };

  const cancelarReposicao = (aula) => {
    if (!aula?.aula_id) return;
    Alert.alert(
      'Cancelar reposição',
      'Deseja cancelar este agendamento? O crédito de reposição voltará a ficar disponível.',
      [
        { text: 'Manter', style: 'cancel' },
        {
          text: 'Cancelar reposição',
          style: 'destructive',
          onPress: async () => {
            const res = await createResource(
              `/alunos/${alunoId}/reposicoes/${aula.aula_id}/cancelar/`,
              {}
            );
            if (res.success) {
              Alert.alert('Reposição cancelada', 'O crédito está disponível novamente.');
              carregar();
            } else {
              Alert.alert('Ops', res.error || 'Não foi possível cancelar.');
            }
          },
        },
      ]
    );
  };

  const hhmm = (t) => (t || '').slice(0, 5);
  const formatarData = (d) => {
    const [y, m, dd] = (d || '').split('-');
    return `${dd}/${m}`;
  };

  const contrato = painel?.contrato;
  const repo = painel?.reposicoes;
  const resumo = painel?.resumo;
  const aulas = painel?.proximas_aulas || [];
  const proxima = aulas[0] || null;
  const resto = aulas.slice(1);

  // Instrutoras distintas do aluno (a partir das próximas aulas). Mostra todas
  // quando ele tem mais de uma.
  const minhasInstrutoras = React.useMemo(() => {
    const map = new Map();
    for (const a of aulas) {
      if (a.instrutora_id != null && !map.has(a.instrutora_id)) {
        map.set(a.instrutora_id, {
          id: a.instrutora_id,
          nome: a.instrutora_nome,
          foto: a.instrutora_foto,
        });
      }
    }
    return [...map.values()];
  }, [aulas]);

  // Botões vou/não vou reutilizados (destaque e lista).
  // O aluno confirma presença (status confirmado), mas quem finaliza e
  // contabiliza para o financeiro é a instrutora ou a dona.
  const renderAcoes = (aula, big) => {
    const key = `${aula.data}-${aula.inicio}`;
    return (
      <View style={[styles.acoes, { gap: 8 }]}>
        <TouchableOpacity
          style={[styles.btn, big && styles.btnBig, { flex: 1, backgroundColor: theme.success }]}
          disabled={busyKey === key + 'confirmar'}
          onPress={() => marcar(aula, 'confirmar')}
        >
          {busyKey === key + 'confirmar' ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={[styles.btnText, big && styles.btnTextBig, { color: '#fff' }]}>Vou nesta aula</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btn, big && styles.btnBig, { flex: 1, backgroundColor: theme.danger }]}
          disabled={busyKey === key + 'ausencia'}
          onPress={() => confirmarAusencia(aula)}
        >
          {busyKey === key + 'ausencia' ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={[styles.btnText, big && styles.btnTextBig, { color: '#fff' }]}>Não vou</Text>
          )}
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ width: 60 }}>
          <Text style={[styles.backText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Meu Painel</Text>
        <TouchableOpacity onPress={toggleTheme} style={{ width: 60, alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 21 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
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
          {/* Saudação */}
          <View style={styles.saudacao}>
            <Avatar foto={foto} nome={nome} size={54} color={theme.primary} style={{ marginRight: 14 }} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.oi, { color: theme.textSecondary }]}>Olá,</Text>
              <Text style={[styles.nome, { color: theme.text }]} numberOfLines={1}>{nome}</Text>
            </View>
          </View>

          {/* ⭐ Aula mais próxima em destaque */}
          {proxima && (
            <View style={[styles.destaque, { borderColor: theme.primary }]}>
              <Text style={[styles.destaqueLabel, { color: theme.primary }]}>SUA PRÓXIMA AULA</Text>
              <Text style={[styles.destaqueData, { color: theme.text }]}>
                {proxima.dia_nome} · {formatarData(proxima.data)}
              </Text>
              <Text style={[styles.destaqueHora, { color: theme.text }]}>
                {hhmm(proxima.inicio)}–{hhmm(proxima.fim)}
              </Text>
              <Text style={[styles.destaqueInstr, { color: theme.textSecondary }]}>
                com {proxima.instrutora_nome}
              </Text>
              {proxima.status === 'aguardando' && !proxima.presente ? (
                <>
                  <Text style={[styles.destaquePergunta, { color: theme.text }]}>Você vai?</Text>
                  {renderAcoes(proxima, true)}
                </>
              ) : (
                <View style={[styles.badge, { alignSelf: 'flex-start', marginTop: 10, backgroundColor: (STATUS_LABEL[proxima.status] || STATUS_LABEL.aguardando).cor + '22' }]}>
                  <Text style={[styles.badgeText, { color: (STATUS_LABEL[proxima.status] || STATUS_LABEL.aguardando).cor }]}>
                    {(STATUS_LABEL[proxima.status] || STATUS_LABEL.aguardando).txt}
                  </Text>
                </View>
              )}
            </View>
          )}

          {/* 📄 Meu Contrato */}
          {contrato ? (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>MEU CONTRATO</Text>
              <Text style={[styles.plano, { color: theme.text }]}>{contrato.plano_nome}</Text>
              <View style={styles.contratoRow}>
                {contrato.plano_tipo === 'rotativo' ? (
                  contrato.aulas_restantes != null && (
                    <Info theme={theme} label="Aulas restantes" valor={String(contrato.aulas_restantes)} />
                  )
                ) : (
                  <>
                    <Info theme={theme} label="Aulas/semana" valor={String(contrato.aulas_por_semana ?? '-')} />
                    <Info theme={theme} label="Aulas/mês" valor={`~${contrato.aulas_por_mes ?? '-'}`} />
                  </>
                )}
                <Info
                  theme={theme}
                  label="Valor total"
                  valor={`R$ ${Number(contrato.valor_total || contrato.valor || 0).toFixed(2)}`}
                />
                <Info theme={theme} label="Instrutora" valor={contrato.instrutora_principal || '-'} />
                <Info theme={theme} label="Válido até" valor={formatarDataFull(contrato.data_fim)} />
              </View>
            </View>
          ) : (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.plano, { color: theme.text }]}>Sem contrato ativo</Text>
              <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>
                Fale com o estúdio para renovar sua matrícula.
              </Text>
            </View>
          )}

          {/* 💳 Pagamento pelo Asaas do estúdio (só quando ativo) */}
          {contrato && painel?.asaas_ativo && (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>PAGAR MATRÍCULA</Text>
              <Text style={[styles.repoHint, { color: theme.textSecondary, marginTop: 4 }]}>
                Pix ou cartão recorrente processado pelo estúdio.
              </Text>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: theme.primary, marginTop: 12, opacity: pagando ? 0.6 : 1 }]}
                onPress={() => pagarMatriculaAsaas('rapida', 'PIX')}
                disabled={!!pagando}
              >
                <Text style={styles.modalButtonText}>
                  {pagando === 'rapida' ? 'Gerando Pix...' : 'Pagar com Pix'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: theme.text, marginTop: 8, opacity: pagando ? 0.6 : 1 }]}
                onPress={() => pagarMatriculaAsaas('recorrente', 'CREDIT_CARD')}
                disabled={!!pagando}
              >
                <Text style={[styles.modalButtonText, { color: theme.card }]}>
                  {pagando === 'recorrente' ? 'Gerando cartão...' : 'Cartão recorrente'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* 👩‍🏫 Minhas instrutoras (quando tem mais de uma) */}
          {minhasInstrutoras.length > 1 && (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>MINHAS INSTRUTORAS</Text>
              <View style={{ marginTop: 10 }}>
                {minhasInstrutoras.map((inst) => (
                  <View key={inst.id} style={styles.instrutoraLinha}>
                    <Avatar foto={inst.foto} nome={inst.nome} size={40} color={theme.primary} />
                    <Text style={[styles.instrutoraNome, { color: theme.text }]} numberOfLines={1}>
                      {inst.nome}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* 📊 Frequência: presenças x faltas (semana e mês) */}
          {resumo && (
            <View style={[styles.freqCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>MINHA FREQUÊNCIA</Text>
              <View style={styles.freqGrid}>
                <View style={styles.freqCol}>
                  <Text style={[styles.freqColTitle, { color: theme.textSecondary }]}>Semana</Text>
                  <View style={styles.freqLinha}>
                    <Text style={[styles.freqNum, { color: theme.success }]}>{resumo.presencas_semana ?? 0}</Text>
                    <Text style={[styles.freqTag, { color: theme.textSecondary }]}>presenças</Text>
                  </View>
                  <View style={styles.freqLinha}>
                    <Text style={[styles.freqNum, { color: theme.danger }]}>{resumo.faltas_semana ?? 0}</Text>
                    <Text style={[styles.freqTag, { color: theme.textSecondary }]}>faltas</Text>
                  </View>
                </View>
                <View style={[styles.freqDivider, { backgroundColor: theme.border }]} />
                <View style={styles.freqCol}>
                  <Text style={[styles.freqColTitle, { color: theme.textSecondary }]}>Mês</Text>
                  <View style={styles.freqLinha}>
                    <Text style={[styles.freqNum, { color: theme.success }]}>{resumo.presencas_mes ?? 0}</Text>
                    <Text style={[styles.freqTag, { color: theme.textSecondary }]}>presenças</Text>
                  </View>
                  <View style={styles.freqLinha}>
                    <Text style={[styles.freqNum, { color: theme.danger }]}>{resumo.faltas_mes ?? 0}</Text>
                    <Text style={[styles.freqTag, { color: theme.textSecondary }]}>faltas</Text>
                  </View>
                </View>
              </View>
            </View>
          )}

          {/* Reposições */}
          {repo && (
            <View style={[styles.repoBox, { borderColor: theme.warning + '55', backgroundColor: theme.warning + '18' }]}>
              <Text style={[styles.repoText, { color: theme.text }]}>
                🔁 Reposições este mês: <Text style={{ fontWeight: '800' }}>{repo.usadas_mes}/{repo.max}</Text>
              </Text>
              <Text style={[styles.repoHint, { color: theme.textSecondary }]}>
                Avise a ausência com ao menos {repo.antecedencia_horas}h para ter direito.
              </Text>
            </View>
          )}

          {/* Créditos de reposição a agendar */}
          {creditos.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                Reposições a agendar
              </Text>
              {creditos.map((c) => (
                <View
                  key={c.credito_id}
                  style={[styles.creditoCard, { backgroundColor: theme.success + '18', borderColor: theme.success + '55' }]}
                >
                  <Avatar foto={resolveFotoUrl(c.instrutora_foto)} nome={c.instrutora_nome} size={38} color={theme.primary} style={{ marginRight: 10 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.creditoTitulo, { color: theme.text }]}>
                      🔁 Reposição disponível
                    </Text>
                    <Text style={[styles.creditoSub, { color: theme.textSecondary }]}>
                      Referente à falta de {formatarData(c.origem_data)} · {c.instrutora_nome}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.agendarBtn, { backgroundColor: theme.success }]}
                    onPress={() => abrirAgendamento(c)}
                  >
                    <Text style={styles.agendarBtnText}>Agendar</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </>
          )}

          {/* Próximas aulas (as demais, além da destacada) */}
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Mais aulas</Text>
          {resto.length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>
              {proxima ? 'Nenhuma outra aula por enquanto.' : 'Nenhuma aula agendada.'}
            </Text>
          ) : (
            resto.map((aula) => {
              const key = `${aula.data}-${aula.inicio}`;
              const st = STATUS_LABEL[aula.status] || STATUS_LABEL.aguardando;
              const jaMarcada = aula.status !== 'aguardando' || aula.presente;
              return (
                <View
                  key={key}
                  style={[styles.aulaCard, { backgroundColor: theme.card, borderColor: theme.border }]}
                >
                  <View style={styles.aulaTopo}>
                    <View>
                      <Text style={[styles.aulaData, { color: theme.text }]}>
                        {aula.dia_nome} · {formatarData(aula.data)}
                      </Text>
                      <Text style={[styles.aulaHora, { color: theme.textSecondary }]}>
                        {hhmm(aula.inicio)}–{hhmm(aula.fim)} · {aula.instrutora_nome}
                      </Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: st.cor + '22' }]}>
                      <Text style={[styles.badgeText, { color: st.cor }]}>{st.txt}</Text>
                    </View>
                  </View>

                  {aula.permite_reposicao && (
                    <Text style={[styles.repoTag, { color: theme.success }]}>✓ Reposição garantida</Text>
                  )}

                  {aula.reposicao && (
                    <TouchableOpacity onPress={() => cancelarReposicao(aula)} style={{ marginTop: 8 }}>
                      <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>
                        Cancelar reposição
                      </Text>
                    </TouchableOpacity>
                  )}

                  {!jaMarcada && renderAcoes(aula, false)}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Modal: escolher horário livre para a reposição */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: isDarkMode ? '#1a0e2e' : '#fff' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>Escolha um horário</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Text style={[styles.modalClose, { color: theme.primary }]}>Fechar</Text>
              </TouchableOpacity>
            </View>
            {slotsLoading ? (
              <ActivityIndicator size="large" color={theme.primary} style={{ marginVertical: 40 }} />
            ) : slots.length === 0 ? (
              <Text style={[styles.empty, { color: theme.textSecondary, padding: 20 }]}>
                Nenhum horário livre nos próximos dias. Fale com o estúdio.
              </Text>
            ) : (
              <ScrollView contentContainerStyle={{ padding: 16 }}>
                {slots.map((slot) => {
                  const key = `${slot.data}-${slot.inicio}`;
                  return (
                    <TouchableOpacity
                      key={key + slot.atribuicao_id}
                      style={[styles.slotRow, { borderColor: theme.primary + '55', backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : '#faf7ff' }]}
                      disabled={agendandoKey === key}
                      onPress={() => agendarSlot(slot)}
                    >
                      <Avatar foto={resolveFotoUrl(slot.instrutora_foto)} nome={slot.instrutora_nome} size={38} color={theme.primary} style={{ marginRight: 10 }} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.slotData, { color: theme.text }]}>
                          {slot.dia_nome} · {formatarData(slot.data)} · {hhmm(slot.inicio)}
                        </Text>
                        <Text style={[styles.slotSub, { color: theme.textSecondary }]}>
                          {slot.instrutora_nome} · {slot.vagas_livres} vaga(s)
                        </Text>
                      </View>
                      {agendandoKey === key ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <View style={{ backgroundColor: theme.primary, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 }}>
                          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Marcar</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <BottomTabBar activeTab="painel" />
    </View>
  );
}

function Info({ theme, label, valor }) {
  return (
    <View style={{ marginRight: 20, marginTop: 8 }}>
      <Text style={{ fontSize: 11, color: theme.textSecondary, marginBottom: 2 }}>{label}</Text>
      <Text style={{ fontSize: 15, fontWeight: '700', color: theme.text }}>{valor}</Text>
    </View>
  );
}

function formatarDataFull(d) {
  const [y, m, dd] = (d || '').split('-');
  return `${dd}/${m}/${y}`;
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
  saudacao: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  instrutoraLinha: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  instrutoraNome: { fontSize: 15, fontWeight: '600', marginLeft: 12, flex: 1 },
  avatar: { width: 54, height: 54, borderRadius: 27, marginRight: 14 },
  avatarPlaceholder: { justifyContent: 'center', alignItems: 'center' },
  avatarLetra: { color: '#fff', fontSize: 22, fontWeight: '700' },
  oi: { fontSize: 13 },
  nome: { fontSize: 20, fontWeight: '800' },
  destaque: {
    borderWidth: 2,
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
  },
  destaqueLabel: { fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  destaqueData: { fontSize: 22, fontWeight: '800', marginTop: 6 },
  destaqueHora: { fontSize: 18, fontWeight: '700', marginTop: 2 },
  destaqueInstr: { fontSize: 14, marginTop: 2 },
  destaquePergunta: { fontSize: 15, fontWeight: '700', marginTop: 14, marginBottom: 8 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 16, marginBottom: 14 },
  freqCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  freqGrid: { flexDirection: 'row', marginTop: 10, alignItems: 'stretch' },
  freqCol: { flex: 1, alignItems: 'center' },
  freqColTitle: { fontSize: 12, fontWeight: '700', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 },
  freqLinha: { flexDirection: 'row', alignItems: 'baseline', marginVertical: 2 },
  freqNum: { fontSize: 22, fontWeight: '800', minWidth: 34, textAlign: 'right' },
  freqTag: { fontSize: 13, marginLeft: 8 },
  freqDivider: { width: StyleSheet.hairlineWidth, marginHorizontal: 8 },
  cardLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  plano: { fontSize: 20, fontWeight: '800', marginTop: 4 },
  contratoRow: { flexDirection: 'row', flexWrap: 'wrap' },
  modalButton: { paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 12 },
  modalButtonText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  repoBox: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 20 },
  repoText: { fontSize: 15 },
  repoHint: { fontSize: 12, marginTop: 4 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 12 },
  empty: { fontSize: 14, fontStyle: 'italic' },
  aulaCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 14, marginBottom: 12 },
  aulaTopo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  aulaData: { fontSize: 15, fontWeight: '700' },
  aulaHora: { fontSize: 13, marginTop: 3 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  repoTag: { fontSize: 12, fontWeight: '700', marginTop: 8 },
  acoes: { flexDirection: 'row', marginTop: 12 },
  btn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1.5, marginRight: 0 },
  btnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  btnBig: { paddingVertical: 16 },
  btnTextBig: { fontSize: 16 },
  // Créditos de reposição
  creditoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  creditoTitulo: { fontSize: 15, fontWeight: '700' },
  creditoSub: { fontSize: 12, marginTop: 3 },
  agendarBtn: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  agendarBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  // Modal de horários
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { maxHeight: '80%', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 18,
    paddingBottom: 8,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalClose: { fontSize: 15, fontWeight: '600' },
  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  slotData: { fontSize: 15, fontWeight: '700' },
  slotSub: { fontSize: 12, marginTop: 3 },
  slotSeta: { fontSize: 15, fontWeight: '700' },
});
