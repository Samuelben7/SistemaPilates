import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import GlassInput from '../components/GlassInput';
import {
  fetchList,
  patchResource,
  createResource,
} from '../services/apiService';

const fmtBRL = (v) =>
  `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;

export default function AdminHomeScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme, toggleTheme } = useTheme();
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#d70015',
    warning: isDarkMode ? '#ff9f0a' : '#c97400',
    success: isDarkMode ? '#30d158' : '#1f8a3f',
  };
  const [estudios, setEstudios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState('todos'); // 'todos' | 'atrasados'

  // Modal: trial
  const [trialEstudio, setTrialEstudio] = useState(null);
  const [trialDias, setTrialDias] = useState('14');
  const [trialSaving, setTrialSaving] = useState(false);

  // Modal: change plan
  const [showChangePlanModal, setShowChangePlanModal] = useState(false);
  const [changePlanEstudio, setChangePlanEstudio] = useState(null);
  const [changePlanInput, setChangePlanInput] = useState({ plan_id: '', valor_mensal: '' });
  const [changePlanSaving, setChangePlanSaving] = useState(false);

  // Modal: nova assinatura Asaas
  const [showNovaAssinatura, setShowNovaAssinatura] = useState(false);
  const [planos, setPlanos] = useState([]);
  const [novoSub, setNovoSub] = useState({ estudio_id: '', plan_id: '', valor_mensal: '', periodicidade: 'mensal' });
  const [subSaving, setSubSaving] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const res = await fetchList('/admin/estudios/');
      if (res.success) setEstudios(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      console.log('Erro AdminHome:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const carregarPlanos = useCallback(async () => {
    const res = await fetchList('/admin/saas-plans/');
    if (res.success) setPlanos(Array.isArray(res.data) ? res.data : []);
  }, []);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  // Filtro por aba
  const estudiosVisiveis = useMemo(() => {
    if (tab === 'atrasados') {
      return estudios.filter((e) => e.subscription?.status === 'atrasada');
    }
    return estudios;
  }, [estudios, tab]);

  // KPIs
  const total = estudios.length;
  const ativos = estudios.filter((e) => e.ativo).length;
  const suspensos = total - ativos;
  const totalAlunos = estudios.reduce((a, e) => a + Number(e.alunos_count || 0), 0);
  const totalInstrutoras = estudios.reduce((a, e) => a + Number(e.instrutoras_count || 0), 0);
  const mrr = estudios.reduce((a, e) => a + Number(e.mrr || 0), 0);
  const trialCount = estudios.filter((e) => e.subscription?.status === 'trial').length;
  const ativosPagos = estudios.filter((e) => e.subscription?.status === 'ativa').length;
  const atrasados = estudios.filter((e) => e.subscription?.status === 'atrasada').length;

  const toggleAtivo = async (e) => {
    const novo = !e.ativo;
    Alert.alert(
      novo ? 'Ativar estúdio' : 'Suspender estúdio',
      novo
        ? `${e.nome} voltará a poder usar o app.`
        : `${e.nome} não conseguirá acessar até ser reativado.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: novo ? 'Ativar' : 'Suspender',
          style: novo ? 'default' : 'destructive',
          onPress: async () => {
            const res = await patchResource(`/admin/estudios/${e.id}/`, { ativo: novo });
            if (res.success) carregar();
            else Alert.alert('Erro', res.error || 'Falha ao alterar.');
          },
        },
      ]
    );
  };

  const abrirTrial = (e) => {
    setTrialEstudio(e);
    setTrialDias('14');
  };

  const confirmarTrial = async () => {
    if (!trialDias || isNaN(parseInt(trialDias, 10))) {
      Alert.alert('Erro', 'Informe um número de dias válido.');
      return;
    }
    setTrialSaving(true);
    const res = await createResource(`/admin/estudios/${trialEstudio.id}/trial/`, {
      dias: parseInt(trialDias, 10),
    });
    setTrialSaving(false);
    if (res.success) {
      setTrialEstudio(null);
      carregar();
      Alert.alert('Trial ativado ✅', `${trialDias} dias de trial concedidos.`);
    } else {
      Alert.alert('Erro', res.error || 'Falha ao ativar trial.');
    }
  };

  const abrirNovaAssinatura = async () => {
    setShowNovaAssinatura(true);
    if (planos.length === 0) await carregarPlanos();
    // Lista TODOS os estúdios, agrupando por status da sub (label no chip).
    // Cancelada: pode recriar assinatura nova.
    setNovoSub({
      estudio_id: estudios[0]?.id?.toString() || '',
      plan_id: planos[0]?.id?.toString() || '',
      valor_mensal: '',
      periodicidade: 'mensal',
    });
  };

  const confirmarNovaAssinatura = async () => {
    if (!novoSub.estudio_id || !novoSub.plan_id) {
      Alert.alert('Erro', 'Selecione estúdio e plano.');
      return;
    }
    setSubSaving(true);
    // Calcula valor com base no plano + periodicidade.
    // Multiplicadores: anual 10x, semestral 5x, trimestral 2.5x, mensal 1x.
    // Cliente pode sobrescrever digitando no campo.
    const plano = planos.find((p) => p.id === parseInt(novoSub.plan_id, 10));
    const mult = periodicidade_mult(novoSub.periodicidade);
    const valorPlano = plano ? Number(plano.valor_mensal) * mult : 0;
    const valorFinal = novoSub.valor_mensal
      ? parseFloat(String(novoSub.valor_mensal).replace(',', '.'))
      : valorPlano;
    const res = await createResource('/admin/subscriptions/', {
      estudio_id: parseInt(novoSub.estudio_id, 10),
      plan_id: parseInt(novoSub.plan_id, 10),
      valor_mensal: valorFinal,
      periodicidade: novoSub.periodicidade || 'mensal',
      data_inicio: new Date().toISOString().split('T')[0],
      proxima_cobranca: proxima_cobranca_por_periodicidade(novoSub.periodicidade || 'mensal'),
    });
    setSubSaving(false);
    if (res.success) {
      setShowNovaAssinatura(false);
      carregar();
      Alert.alert('Assinatura criada ✅', 'Cliente cadastrado. Se Asaas estiver configurado, a cobrança foi criada lá também.');
    } else {
      Alert.alert('Erro', res.error || 'Falha ao criar assinatura.');
    }
  };

  const deslogar = () => {
    Alert.alert('Sair', 'Tem certeza que quer deslogar da plataforma?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Sair',
        style: 'destructive',
        onPress: async () => {
          await AsyncStorage.clear();
          navigation.reset({ index: 0, routes: [{ name: 'Register' }] });
        },
      },
    ]);
  };

  const abrirChangePlan = async (e) => {
    setChangePlanEstudio(e);
    setChangePlanInput({ plan_id: e.subscription?.plan_id?.toString() || '', valor_mensal: e.subscription?.valor_mensal || '' });
    if (planos.length === 0) await carregarPlanos();
    setShowChangePlanModal(true);
  };

  const confirmarChangePlan = async () => {
    if (!changePlanEstudio?.subscription?.id) {
      Alert.alert('Erro', 'Estúdio sem assinatura ativa.');
      return;
    }
    if (!changePlanInput.plan_id) {
      Alert.alert('Erro', 'Selecione um plano.');
      return;
    }
    setChangePlanSaving(true);
    const res = await createResource(
      `/admin/subscriptions/${changePlanEstudio.subscription.id}/change-plan/`,
      {
        plan_id: parseInt(changePlanInput.plan_id, 10),
        valor_mensal: changePlanInput.valor_mensal
          ? parseFloat(changePlanInput.valor_mensal.toString().replace(',', '.'))
          : undefined,
      }
    );
    setChangePlanSaving(false);
    if (res.success) {
      setShowChangePlanModal(false);
      carregar();
      Alert.alert('Plano alterado ✅', 'Sub antiga cancelada + nova criada. Se o Asaas estiver configurado, a cobrança foi atualizada lá também.');
    } else {
      Alert.alert('Erro', res.error || 'Falha ao mudar plano.');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ width: 60 }}>
          <Text style={[styles.backText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Admin</Text>
        <View style={{ flexDirection: 'row' }}>
          <TouchableOpacity
            onPress={() => abrirNovaAssinatura()}
            style={[styles.iconBtn, { backgroundColor: 'rgba(48,209,88,0.18)' }]}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={{ fontSize: 16 }}>💳</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={toggleTheme}
            style={[styles.iconBtn, { backgroundColor: 'rgba(168,85,247,0.15)' }]}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={{ fontSize: 16 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={deslogar}
            style={[styles.iconBtn, { backgroundColor: 'rgba(255,69,58,0.18)' }]}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={{ fontSize: 16 }}>🚪</Text>
          </TouchableOpacity>
        </View>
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
              onRefresh={() => { setRefreshing(true); carregar(); }}
              tintColor={theme.primary}
            />
          }
        >
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Visão geral da plataforma
          </Text>

          {/* KPIs — linha 1 */}
          <View style={styles.kpiRow}>
            <KpiCard label="MRR" value={fmtBRL(mrr)} color={theme.success} isDark={isDarkMode} />
            <KpiCard label="Pagas" value={ativosPagos} color={theme.primary} isDark={isDarkMode} />
            <KpiCard
              label="Atrasados"
              value={atrasados}
              color={atrasados > 0 ? theme.danger : theme.textSecondary}
              isDark={isDarkMode}
            />
            <KpiCard label="Trial" value={trialCount} color={theme.warning} isDark={isDarkMode} />
          </View>

          {/* KPIs — linha 2 */}
          <View style={styles.kpiRow}>
            <KpiCard label="Estúdios" value={`${ativos}/${total}`} color={theme.text} isDark={isDarkMode} small />
            <KpiCard label="Alunos" value={totalAlunos} color={theme.primary} isDark={isDarkMode} small />
            <KpiCard label="Instrutoras" value={totalInstrutoras} color={theme.primary} isDark={isDarkMode} small />
            <KpiCard
              label="Suspensos"
              value={suspensos}
              color={suspensos > 0 ? theme.danger : theme.textSecondary}
              isDark={isDarkMode}
              small
            />
          </View>

          {/* ALERTA: atrasados */}
          {atrasados > 0 && (
            <View style={[styles.alertBox, { backgroundColor: 'rgba(255,69,58,0.20)', borderColor: theme.danger }]}>
              <Text style={[styles.alertText, { color: theme.danger }]}>
                ⚠️ {atrasados} {atrasados === 1 ? 'estúdio atrasado' : 'estúdios atrasados'} na assinatura!
              </Text>
              <TouchableOpacity onPress={() => setTab('atrasados')}>
                <Text style={[styles.alertAction, { color: theme.danger }]}>
                  Ver agora →
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Abas */}
          <View style={styles.tabBar}>
            <TabBtn label="Todos" active={tab === 'todos'} onPress={() => setTab('todos')} theme={theme} />
            <TabBtn
              label={`Atrasados ${atrasados > 0 ? `(${atrasados})` : ''}`}
              active={tab === 'atrasados'}
              onPress={() => setTab('atrasados')}
              theme={theme}
              danger={atrasados > 0}
            />
          </View>

          {/* Ações rápidas */}
          <View style={[styles.actionsCard, glassBg(isDarkMode)]}>
            <Text style={[styles.actionsTitle, { color: theme.text }]}>Ações</Text>
            <ActionBtn
              label="📋  Planos de assinatura"
              onPress={() => navigation.navigate('AdminPlansScreen')}
              theme={theme}
            />
            <ActionBtn
              label="💰  Financeiro do SaaS"
              onPress={() => navigation.navigate('AdminFinanceScreen')}
              theme={theme}
            />
            <ActionBtn
              label="💳  Lançar assinatura"
              onPress={abrirNovaAssinatura}
              theme={theme}
            />
            <ActionBtn
              label="🔑  Credencial Asaas (admin)"
              onPress={() => navigation.navigate('AdminAsaasConfigScreen')}
              theme={theme}
            />
          </View>

          {/* Lista de estúdios (filtrada pela aba) */}
          <Text style={[styles.sectionTitle, { color: theme.text, marginTop: 24 }]}>
            {tab === 'atrasados' ? '⚠️ Atrasados' : 'Estúdios clientes'}
          </Text>
          {estudiosVisiveis.length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>
              {tab === 'atrasados'
                ? '🎉 Nenhum estúdio atrasado!'
                : 'Nenhum estúdio cadastrado.'}
            </Text>
          ) : (
            estudiosVisiveis.map((e) => (
              <EstudioCard
                key={e.id}
                estudio={e}
                theme={theme}
                isDark={isDarkMode}
                onToggle={() => toggleAtivo(e)}
                onTrial={() => abrirTrial(e)}
                onChangePlan={() => abrirChangePlan(e)}
              />
            ))
          )}
        </ScrollView>
      )}

      {/* Modal: trial */}
      <Modal visible={!!trialEstudio} transparent animationType="slide" onRequestClose={() => setTrialEstudio(null)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ flex: 1, justifyContent: 'flex-end' }}
            onPress={() => setTrialEstudio(null)}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}
            >
              <Text style={[styles.modalTitle, { color: theme.text }]}>Conceder trial</Text>
              {trialEstudio ? (
                <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
                  {trialEstudio.nome}
                </Text>
              ) : null}
              <Text style={[styles.label, { color: theme.textSecondary }]}>Dias gratuitos</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                {[7, 14, 30].map((d) => (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setTrialDias(String(d))}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: trialDias === String(d)
                          ? (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(139,61,255,0.15)')
                          : (isDarkMode ? 'rgba(168,85,247,0.10)' : 'rgba(0,0,0,0.05)'),
                        borderColor: trialDias === String(d) ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>{d}d</Text>
                  </TouchableOpacity>
                ))}
                <TextInput
                  style={[styles.diasInput, { backgroundColor: theme.background, color: theme.text, borderColor: theme.border }]}
                  value={trialDias}
                  onChangeText={setTrialDias}
                  keyboardType="number-pad"
                />
              </View>
              <View style={{ flexDirection: 'row', marginTop: 20 }}>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.border }]}
                  onPress={() => setTrialEstudio(null)}
                >
                  <Text style={{ color: theme.text, fontWeight: '700' }}>Cancelar</Text>
                </TouchableOpacity>
                <View style={{ width: 12 }} />
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.primary }]}
                  onPress={confirmarTrial}
                  disabled={trialSaving}
                >
                  {trialSaving ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Conceder</Text>
                  )}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal: Mudar plano */}
      <Modal visible={showChangePlanModal} transparent animationType="slide" onRequestClose={() => setShowChangePlanModal(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ flex: 1, justifyContent: 'flex-end' }}
            onPress={() => setShowChangePlanModal(false)}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}
            >
              <Text style={[styles.modalTitle, { color: theme.text }]}>🔄 Mudar plano</Text>
              {changePlanEstudio ? (
                <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
                  {changePlanEstudio.nome} · atual:{' '}
                  {changePlanEstudio.subscription?.plan_nome || `Plano ${changePlanEstudio.subscription?.plan_id}`}{' '}
                  (R$ {Number(changePlanEstudio.subscription?.valor_mensal || 0).toFixed(2)}/mês)
                </Text>
              ) : null}

              <Text style={[styles.label, { color: theme.textSecondary }]}>Novo plano</Text>
              <View style={styles.chipRow}>
                {planos.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() =>
                      setChangePlanInput((s) => ({
                        ...s,
                        plan_id: String(p.id),
                        valor_mensal: String(p.valor_mensal),
                      }))
                    }
                    style={[
                      styles.chip,
                      {
                        backgroundColor: changePlanInput.plan_id === String(p.id)
                          ? (isDarkMode ? 'rgba(48,209,88,0.30)' : 'rgba(48,209,88,0.15)')
                          : (isDarkMode ? 'rgba(48,209,88,0.10)' : 'rgba(0,0,0,0.05)'),
                        borderColor: changePlanInput.plan_id === String(p.id) ? theme.success : theme.border,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                      {p.nome} · R$ {Number(p.valor_mensal).toFixed(0)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Valor mensal (R$) — ajustável se quiser</Text>
              <GlassInput
                value={changePlanInput.valor_mensal}
                onChangeText={(v) => setChangePlanInput((s) => ({ ...s, valor_mensal: v }))}
                keyboardType="decimal-pad"
                placeholder="149.00"
                placeholderTextColor={theme.textSecondary}
              />

              <Text style={[styles.helpText, { color: theme.textSecondary, marginTop: 8 }]}>
                A assinatura atual é cancelada (preservando histórico) e uma nova é criada com a data de hoje. Se o Asaas estiver configurado, a cobrança antiga é cancelada e uma nova é emitida.
              </Text>

              <View style={{ flexDirection: 'row', marginTop: 20 }}>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.border }]}
                  onPress={() => setShowChangePlanModal(false)}
                >
                  <Text style={{ color: theme.text, fontWeight: '700' }}>Cancelar</Text>
                </TouchableOpacity>
                <View style={{ width: 12 }} />
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.primary }]}
                  onPress={confirmarChangePlan}
                  disabled={changePlanSaving}
                >
                  {changePlanSaving ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Confirmar troca</Text>
                  )}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal: Nova assinatura */}
      <Modal visible={showNovaAssinatura} transparent animationType="slide" onRequestClose={() => setShowNovaAssinatura(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ flex: 1, justifyContent: 'flex-end' }}
            onPress={() => setShowNovaAssinatura(false)}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}
            >
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                💳 Lançar assinatura
              </Text>
              <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
                {novoSub.estudio_id
                  ? `Estúdio #${novoSub.estudio_id} → plano selecionado`
                  : 'Escolha o estúdio e o plano'}
              </Text>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Estúdio</Text>
              <View style={styles.chipRow}>
                {estudios.map((e) => {
                  const status = e.subscription?.status || 'sem';
                  const statusLabel =
                    status === 'sem' ? '' :
                    status === 'cancelada' ? ' (cancelada)' :
                    ` (${status})`;
                  return (
                    <TouchableOpacity
                      key={e.id}
                      onPress={() => setNovoSub((p) => ({ ...p, estudio_id: String(e.id) }))}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: novoSub.estudio_id === String(e.id)
                            ? 'rgba(168,85,247,0.30)'
                            : 'rgba(168,85,247,0.08)',
                          borderColor: novoSub.estudio_id === String(e.id) ? theme.primary : theme.border,
                        },
                      ]}
                    >
                      <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                        #{e.id} {e.nome.slice(0, 14)}{statusLabel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Plano</Text>
              <View style={styles.chipRow}>
                {planos.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() =>
                      setNovoSub((s) => ({
                        ...s,
                        plan_id: String(p.id),
                        valor_mensal: String(p.valor_mensal),
                      }))
                    }
                    style={[
                      styles.chip,
                      {
                        backgroundColor: novoSub.plan_id === String(p.id)
                          ? 'rgba(48,209,88,0.30)'
                          : 'rgba(48,209,88,0.10)',
                        borderColor: novoSub.plan_id === String(p.id) ? theme.success : theme.border,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                      {p.nome} · {fmtBRL(p.valor_mensal)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Periodicidade</Text>
              <View style={styles.chipRow}>
                {['mensal', 'trimestral', 'semestral', 'anual'].map((p) => (
                  <TouchableOpacity
                    key={p}
                    onPress={() => {
                      // Auto-preenche valor com plano × multiplicador
                      const plan = planos.find((x) => x.id === parseInt(novoSub.plan_id, 10));
                      const auto = plan ? (Number(plan.valor_mensal) * periodicidade_mult(p)).toFixed(2) : '';
                      setNovoSub((s) => ({ ...s, periodicidade: p, valor_mensal: auto }));
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: novoSub.periodicidade === p
                          ? (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(139,61,255,0.15)')
                          : (isDarkMode ? 'rgba(168,85,247,0.10)' : 'rgba(0,0,0,0.05)'),
                        borderColor: novoSub.periodicidade === p ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                      {label_periodicidade(p)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Valor total (R$) — ajustável se quiser dar desconto</Text>
              <GlassInput
                value={novoSub.valor_mensal}
                onChangeText={(v) => setNovoSub((p) => ({ ...p, valor_mensal: v }))}
                keyboardType="decimal-pad"
                placeholder="99.00"
                placeholderTextColor={theme.textSecondary}
              />

              <Text style={[styles.label, { color: theme.textSecondary, marginTop: 14 }]}>
                Se o Asaas estiver configurado, a cobrança recorrente é criada
                automaticamente lá (cliente + subscription + próxima fatura).
              </Text>

              <View style={{ flexDirection: 'row', marginTop: 20 }}>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.border }]}
                  onPress={() => setShowNovaAssinatura(false)}
                >
                  <Text style={{ color: theme.text, fontWeight: '700' }}>Cancelar</Text>
                </TouchableOpacity>
                <View style={{ width: 12 }} />
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.success }]}
                  onPress={confirmarNovaAssinatura}
                  disabled={subSaving}
                >
                  {subSaving ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Criar assinatura</Text>
                  )}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

// Helpers de periodicidade (geram valor + próxima cobrança)
function periodicidade_mult(p) {
  switch (p) {
    case 'anual':     return 10;     // 10 mensalidades
    case 'semestral': return 5;      // 5 mensalidades
    case 'trimestral': return 2.5;  // 2.5 mensalidades
    case 'mensal':
    default:          return 1;
  }
}

function proxima_cobranca_por_periodicidade(p) {
  const hoje = new Date();
  let dias = 30;
  if (p === 'anual') dias = 365;
  else if (p === 'semestral') dias = 180;
  else if (p === 'trimestral') dias = 90;
  return new Date(hoje.getTime() + dias * 24 * 3600 * 1000).toISOString().split('T')[0];
}

function label_periodicidade(p) {
  return {
    mensal: 'Mensal (1×)',
    trimestral: 'Trimestral (2,5×)',
    semestral: 'Semestral (5×)',
    anual: 'Anual (10×)',
  }[p] || p;
}

function EstudioCard({ estudio, theme, isDark, onToggle, onTrial, onChangePlan }) {
  const sub = estudio.subscription;
  const status = sub?.status || 'sem';
  const mrr = Number(estudio.mrr || 0);
  return (
    <View
      style={[
        styles.estudioCard,
        glassBg(isDark),
        !estudio.ativo && { borderColor: theme.danger, borderWidth: 1.5 },
        status === 'atrasada' && estudio.ativo && { borderColor: theme.danger, borderWidth: 1.5 },
      ]}
    >
      <View style={styles.estudioHeader}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.estudioNome, { color: isDark ? '#ffffff' : '#1c1c1e' }]}>
            {estudio.nome}
          </Text>
          <Text style={[styles.estudioEmail, { color: theme.textSecondary }]}>
            {estudio.owner_email}
          </Text>
        </View>
        <View
          style={[
            styles.estudioBadge,
            {
              backgroundColor: !estudio.ativo
                ? 'rgba(255,69,58,0.20)'
                : status === 'ativa'
                ? 'rgba(48,209,88,0.20)'
                : status === 'trial'
                ? 'rgba(255,159,10,0.20)'
                : status === 'atrasada'
                ? 'rgba(255,69,58,0.20)'
                : 'rgba(168,168,168,0.20)',
              borderColor: !estudio.ativo
                ? theme.danger
                : status === 'ativa'
                ? theme.success
                : status === 'trial'
                ? theme.warning
                : status === 'atrasada'
                ? theme.danger
                : theme.textSecondary,
            },
          ]}
        >
          <Text
            style={[
              styles.estudioBadgeText,
              {
                color: !estudio.ativo
                  ? theme.danger
                  : status === 'ativa'
                  ? theme.success
                  : status === 'trial'
                  ? theme.warning
                  : status === 'atrasada'
                  ? theme.danger
                  : theme.textSecondary,
              },
            ]}
          >
            {!estudio.ativo ? 'SUSPENSO' : status}
          </Text>
        </View>
      </View>

      <View style={styles.metricaRow}>
        <Metrica label="Alunos" value={estudio.alunos_count} theme={theme} isDark={isDark} />
        <Metrica label="Instrutoras" value={estudio.instrutoras_count} theme={theme} isDark={isDark} />
        <Metrica label="MRR" value={mrr > 0 ? fmtBRL(mrr) : '—'} theme={theme} isDark={isDark} />
      </View>

      {sub ? (
        <View style={styles.subInfo}>
          <Text style={[styles.subInfoText, { color: theme.textSecondary }]}>
            Plano: <Text style={{ color: isDark ? '#ffffff' : '#1c1c1e', fontWeight: '700' }}>{sub.plan_nome || `Plano ${sub.plan_id}`}</Text>
            {sub.valor_mensal > 0 ? ` · ${fmtBRL(sub.valor_mensal)}/mês` : ''}
          </Text>
          {sub.proxima_cobranca ? (
            <Text style={[styles.subInfoText, { color: theme.textSecondary }]}>
              Próx. cobrança: <Text style={{ color: isDark ? '#ffffff' : '#1c1c1e', fontWeight: '700' }}>{sub.proxima_cobranca}</Text>
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={[styles.subInfoText, { color: theme.textSecondary }]}>
          Sem assinatura cadastrada
        </Text>
      )}

      {/* Ações — look "Selecionar" da agenda (transparente + border + texto na cor) */}
      <View style={styles.estudioActions}>
        <TouchableOpacity
          style={[
            styles.acaoBtn,
            {
              backgroundColor: estudio.ativo
                ? (isDark ? 'rgba(255,69,58,0.20)' : 'rgba(215,0,21,0.10)')
                : (isDark ? 'rgba(48,209,88,0.20)' : 'rgba(31,138,63,0.10)'),
              borderColor: estudio.ativo ? theme.danger : theme.success,
            },
          ]}
          onPress={onToggle}
        >
          <Text
            style={[
              styles.acaoText,
              { color: estudio.ativo ? theme.danger : theme.success },
            ]}
          >
            {estudio.ativo ? '🔒 Suspender' : '✅ Reativar'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.acaoBtn,
            {
              backgroundColor: isDark
                ? 'rgba(255,159,10,0.20)'
                : 'rgba(201,116,0,0.10)',
              borderColor: theme.warning,
            },
          ]}
          onPress={onTrial}
        >
          <Text style={[styles.acaoText, { color: theme.warning }]}>🎁 Dar trial</Text>
        </TouchableOpacity>
        {estudio.subscription && (
          <TouchableOpacity
            style={[
              styles.acaoBtn,
              {
                backgroundColor: isDark
                  ? 'rgba(139,61,255,0.18)'
                  : 'rgba(139,61,255,0.10)',
                borderColor: theme.primary,
              },
            ]}
            onPress={onChangePlan}
          >
            <Text style={[styles.acaoText, { color: theme.primary }]}>🔄 Mudar plano</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function Metrica({ label, value, theme, isDark }) {
  return (
    <View style={styles.metricaItem}>
      <Text style={[styles.metricaValue, { color: isDark ? '#ffffff' : '#1c1c1e' }]}>{value}</Text>
      <Text style={[styles.metricaLabel, { color: theme.textSecondary }]}>{label}</Text>
    </View>
  );
}

function KpiCard({ label, value, color, isDark, small }) {
  // Força tons mais saturados no light pra não ficar "preto" sobre fundo claro.
  const safeColor = isDark
    ? (color || '#ffffff')
    : ({
        '#34c759': '#1f8a3f',
        '#00c853': '#008f3a',
        '#ff9500': '#c97400',
        '#ff3b30': '#c92a21',
      }[color] || color || '#1c1c1e');
  return (
    <View
      style={[
        styles.kpiCard,
        glassBg(isDark),
        small && { padding: 10 },
      ]}
    >
      <Text style={[styles.kpiValue, { color: safeColor, fontSize: small ? 16 : 18 }]}>
        {value}
      </Text>
      <Text style={[styles.kpiLabel, { color: isDark ? '#cfcfcf' : '#6c6c70', fontSize: small ? 10 : 11 }]}>
        {label}
      </Text>
    </View>
  );
}

function ActionBtn({ label, onPress, theme }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[
        styles.actionBtn,
        {
          backgroundColor: 'rgba(168,85,247,0.10)',
          borderColor: theme.primary + '55',
        },
      ]}
    >
      <Text style={[styles.actionText, { color: theme.text }]}>{label}</Text>
      <Text style={{ color: theme.primary, fontSize: 18 }}>›</Text>
    </TouchableOpacity>
  );
}

function TabBtn({ label, active, onPress, theme, danger }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.tabBtn,
        {
          borderBottomColor: active
            ? (danger ? theme.danger : theme.primary)
            : 'transparent',
        },
      ]}
    >
      <Text
        style={[
          styles.tabText,
          {
            color: active
              ? (danger ? theme.danger : theme.primary)
              : theme.textSecondary,
            fontWeight: active ? '800' : '600',
          },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function glassBg(isDark) {
  return {
    backgroundColor: isDark ? 'rgba(168,85,247,0.10)' : 'rgba(255,255,255,0.7)',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(168,85,247,0.30)' : 'rgba(0,0,0,0.06)',
  };
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingTop: 56, paddingBottom: 14, paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backText: { fontSize: 16, fontWeight: '600' },
  title: { fontSize: 18, fontWeight: '700' },
  iconBtn: {
    width: 36, height: 36, borderRadius: 18, marginLeft: 6,
    alignItems: 'center', justifyContent: 'center',
  },
  subtitle: { fontSize: 14, marginBottom: 16 },
  kpiRow: { flexDirection: 'row', marginBottom: 10 },
  kpiCard: {
    flex: 1, padding: 14, borderRadius: 14, marginHorizontal: 3, alignItems: 'center',
  },
  kpiValue: { fontSize: 18, fontWeight: '800' },
  kpiLabel: { fontSize: 11, marginTop: 4, textAlign: 'center' },
  alertBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    padding: 12, borderRadius: 12, marginVertical: 10, borderWidth: 1,
  },
  alertText: { fontSize: 13, fontWeight: '700', flex: 1 },
  alertAction: { fontSize: 13, fontWeight: '800', marginLeft: 8 },
  tabBar: {
    flexDirection: 'row', marginTop: 14, marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(168,85,247,0.20)',
  },
  tabBtn: {
    flex: 1, paddingVertical: 12, alignItems: 'center',
    borderBottomWidth: 2,
  },
  tabText: { fontSize: 13 },
  actionsCard: { borderRadius: 14, padding: 14, marginTop: 6 },
  actionsTitle: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  actionBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 12, paddingHorizontal: 10, borderRadius: 10,
    borderWidth: 1, marginBottom: 6,
  },
  actionText: { fontSize: 14, fontWeight: '600' },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 12 },
  empty: { fontSize: 14, fontStyle: 'italic', paddingVertical: 12, textAlign: 'center' },
  estudioCard: { borderRadius: 14, padding: 14, marginBottom: 12 },
  estudioHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  estudioNome: { fontSize: 16, fontWeight: '700' },
  estudioEmail: { fontSize: 12, marginTop: 2 },
  estudioBadge: {
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1,
  },
  estudioBadgeText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  metricaRow: { flexDirection: 'row', marginBottom: 10 },
  metricaItem: { flex: 1, alignItems: 'center' },
  metricaValue: { fontSize: 16, fontWeight: '800' },
  metricaLabel: { fontSize: 11, marginTop: 2 },
  subInfo: {
    paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(168,85,247,0.20)',
  },
  subInfoText: { fontSize: 12, marginTop: 4 },
  estudioActions: { flexDirection: 'row', marginTop: 12 },
  acaoBtn: {
    flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1.5,
    alignItems: 'center', marginHorizontal: 4,
  },
  acaoText: { fontSize: 13, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: { padding: 22, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalSub: { fontSize: 13, marginTop: 4, marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14,
    borderWidth: 1, marginRight: 6, marginBottom: 6,
  },
  diasInput: {
    flex: 1, height: 36, borderRadius: 8, borderWidth: 1,
    paddingHorizontal: 10, fontSize: 14, marginLeft: 6,
  },
  modalBtn: { flex: 1, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
