import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import GlassInput from '../components/GlassInput';
import { fetchList, fetchDetail, createResource, patchResource, deleteResource, putResource } from '../services/apiService';

const fmtBRL = (v) =>
  `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;

const TABS = [
  { key: 'despesas', label: 'Despesas' },
  { key: 'pagamentos', label: 'Pagamentos manuais' },
  { key: 'asaas', label: 'Asaas (cartão)' },
];

export default function EstudioFinanceScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme, toggleTheme } = useTheme();
  // baseTheme não tem danger/success → valores ficavam pretos (invisíveis no dark).
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    success: isDarkMode ? '#30d158' : '#34c759',
    teal: isDarkMode ? '#64d2ff' : '#5ac8fa',
  };
  const [tab, setTab] = useState('despesas');
  const [despesas, setDespesas] = useState([]);
  const [pagamentos, setPagamentos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Forms (inputs rápidos)
  const [novaDespesa, setNovaDespesa] = useState({ categoria: 'limpeza', descricao: '', valor: '' });
  const [editandoId, setEditandoId] = useState(null);
  // Asaas (credencial do estúdio, criptografada no backend)
  const [asaasCred, setAsaasCred] = useState(null);
  const [asaasKey, setAsaasKey] = useState('');
  const [asaasAmbiente, setAsaasAmbiente] = useState('sandbox');
  const [savingAsaas, setSavingAsaas] = useState(false);
  const [asaasBalance, setAsaasBalance] = useState(null);
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [novoPagamento, setNovoPagamento] = useState({ matricula_plano_id: '', valor: '', metodo: 'dinheiro' });
  const [matriculas, setMatriculas] = useState([]);
  const [matriculaBusca, setMatriculaBusca] = useState('');

  const carregar = useCallback(async () => {
    try {
      const [dRes, pRes, aRes, mRes] = await Promise.all([
        fetchList('/finance/estudio/expenses/'),
        fetchList('/finance/manual-payments/'),
        fetchList('/finance/asaas-credential/'),
        fetchList('/matriculas_plano/'),
      ]);
      if (dRes.success) setDespesas(Array.isArray(dRes.data) ? dRes.data : []);
      if (pRes.success) setPagamentos(Array.isArray(pRes.data) ? pRes.data : []);
      if (mRes.success) {
        setMatriculas(
          (Array.isArray(mRes.data) ? mRes.data : []).filter((m) => m.status === 'ativo')
        );
      }
      // GET retorna linhas [id, escopo, ambiente, estudio_id, ping_em, ping_ok, ativo, criado_em]
      if (aRes.success && Array.isArray(aRes.data) && aRes.data.length > 0) {
        setAsaasCred(aRes.data[0]);
        setAsaasAmbiente(aRes.data[0][2] || 'sandbox');
        buscarSaldo();
      } else {
        setAsaasCred(null);
        setAsaasBalance(null);
      }
    } catch (e) {
      console.log('Erro EstudioFinance:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const salvarDespesa = async () => {
    if (!novaDespesa.descricao || !novaDespesa.valor) {
      Alert.alert('Erro', 'Preencha descrição e valor.');
      return;
    }
    const payload = {
      categoria: novaDespesa.categoria,
      descricao: novaDespesa.descricao,
      valor: parseFloat(String(novaDespesa.valor).replace(',', '.')),
      data_pagamento: novaDespesa.data_pagamento || new Date().toISOString().split('T')[0],
      observacoes: novaDespesa.observacoes ?? null,
    };
    const res = editandoId
      ? await patchResource(`/finance/estudio/expenses/${editandoId}/`, payload)
      : await createResource('/finance/estudio/expenses/', payload);
    if (res.success) {
      setNovaDespesa({ categoria: 'limpeza', descricao: '', valor: '' });
      setEditandoId(null);
      carregar();
      Alert.alert('Sucesso ✅', editandoId ? 'Despesa atualizada.' : 'Despesa lançada.');
    } else {
      Alert.alert('Erro', res.error || 'Falha ao salvar.');
    }
  };

  const editarDespesa = (d) => {
    setEditandoId(d.id);
    setNovaDespesa({
      categoria: d.categoria || 'limpeza',
      descricao: d.descricao || '',
      valor: String(d.valor ?? ''),
      data_pagamento: d.data_pagamento,
      observacoes: d.observacoes ?? null,
    });
  };

  const removerDespesa = (d) => {
    Alert.alert('Remover despesa', `Excluir "${d.descricao}" (${fmtBRL(d.valor)})?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteResource(`/finance/estudio/expenses/${d.id}/`);
          if (res.success) {
            if (editandoId === d.id) {
              setEditandoId(null);
              setNovaDespesa({ categoria: 'limpeza', descricao: '', valor: '' });
            }
            carregar();
          } else {
            Alert.alert('Erro', res.error || 'Falha ao remover.');
          }
        },
      },
    ]);
  };

  const salvarPagamento = async () => {
    if (!novoPagamento.matricula_plano_id || !novoPagamento.valor) {
      Alert.alert('Erro', 'Informe o ID da matrícula e o valor.');
      return;
    }
    const res = await createResource('/finance/manual-payments/', {
      matricula_plano_id: parseInt(novoPagamento.matricula_plano_id, 10),
      valor: parseFloat(novoPagamento.valor.replace(',', '.')),
      data_pagamento: new Date().toISOString().split('T')[0],
      metodo: novoPagamento.metodo,
      observacoes: null,
    });
    if (res.success) {
      setNovoPagamento({ matricula_plano_id: '', valor: '', metodo: 'dinheiro' });
      carregar();
      Alert.alert('Sucesso ✅', 'Pagamento registrado.');
    } else {
      Alert.alert('Erro', res.error || 'Falha ao registrar.');
    }
  };

  const salvarAsaas = async () => {
    if (!asaasKey.trim()) {
      Alert.alert('Erro', 'Cole a API key do Asaas.');
      return;
    }
    setSavingAsaas(true);
    const res = await putResource('/finance/asaas-credential/', {
      ambiente: asaasAmbiente,
      api_key: asaasKey.trim(),
    });
    setSavingAsaas(false);
    if (res.success) {
      setAsaasKey('');
      carregar();
      Alert.alert(
        res.data?.ping_ok ? 'Conectado ✅' : 'Token salvo ⚠️',
        res.data?.ping_ok
          ? 'O Asaas respondeu. Você já pode receber via cartão neste estúdio.'
          : 'Token salvo, mas o ping falhou. Confira se o ambiente (sandbox/produção) está certo.'
      );
    } else {
      Alert.alert('Erro', res.error || 'Falha ao salvar.');
    }
  };

  const buscarSaldo = async () => {
    setLoadingBalance(true);
    const res = await fetchDetail('/finance/asaas-balance/');
    setLoadingBalance(false);
    setAsaasBalance(res.success && res.data ? Number(res.data.balance || 0) : null);
  };

  const removerAsaas = () => {
    Alert.alert('Remover Asaas', 'O estúdio não vai mais receber via Asaas.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteResource('/finance/asaas-credential/');
          if (res.success) {
            setAsaasCred(null);
            carregar();
          } else {
            Alert.alert('Erro', res.error || 'Falha ao remover.');
          }
        },
      },
    ]);
  };

  const totalDespesas = despesas.reduce((acc, d) => acc + Number(d.valor || 0), 0);
  const totalPagamentos = pagamentos.reduce((acc, p) => acc + Number(p.valor || 0), 0);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ width: 60 }}>
          <Text style={[styles.backText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Gestão financeira</Text>
        <TouchableOpacity onPress={toggleTheme} style={styles.themeBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={{ fontSize: 18 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      {/* KPIs */}
      <View style={styles.kpiRow}>
        <KpiCard label="Despesas" value={fmtBRL(totalDespesas)} color={theme.danger} isDark={isDarkMode} />
        <KpiCard label="Recebido (manual)" value={fmtBRL(totalPagamentos)} color={theme.success} isDark={isDarkMode} />
      </View>

      {/* Abas */}
      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.key}
            onPress={() => setTab(t.key)}
            style={[
              styles.tabBtn,
              {
                borderBottomColor: tab === t.key ? theme.primary : 'transparent',
              },
            ]}
          >
            <Text
              style={[
                styles.tabText,
                { color: tab === t.key ? theme.primary : theme.textSecondary },
              ]}
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : tab === 'despesas' ? (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={20}
        >
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); carregar(); }}
              tintColor={theme.primary}
            />
          }
          keyboardShouldPersistTaps="handled"
        >
          {/* Form */}
          <View style={[styles.formCard, glassBg(isDarkMode)]}>
            <Text style={[styles.formTitle, { color: theme.text }]}>
              {editandoId ? '✏️ Editar despesa' : '+ Nova despesa'}
            </Text>
            <View style={styles.chipRow}>
              {['limpeza', 'manutencao', 'aluguel', 'marketing', 'outros'].map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() =>
                    setNovaDespesa((p) => ({
                      ...p,
                      categoria: c,
                      // Pré-preenche a descrição com a categoria (se estiver vazia ou
                      // igual a outra categoria) — o usuário pode editar depois.
                      descricao:
                        !p.descricao || CATEGORIAS_LABEL[p.categoria] === p.descricao
                          ? CATEGORIAS_LABEL[c]
                          : p.descricao,
                    }))
                  }
                  style={[
                    styles.chip,
                    {
                      backgroundColor: novaDespesa.categoria === c
                        ? (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(139,61,255,0.15)')
                        : (isDarkMode ? 'rgba(168,85,247,0.10)' : 'rgba(0,0,0,0.05)'),
                      borderColor: novaDespesa.categoria === c ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>{c}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <GlassInput
              value={novaDespesa.descricao}
              onChangeText={(v) => setNovaDespesa((p) => ({ ...p, descricao: v }))}
              placeholder="Descrição"
              placeholderTextColor={theme.textSecondary}
              style={{ marginBottom: 12 }}
            />
            <GlassInput
              value={novaDespesa.valor}
              onChangeText={(v) => setNovaDespesa((p) => ({ ...p, valor: v }))}
              placeholder="Valor (R$)"
              placeholderTextColor={theme.textSecondary}
              keyboardType="decimal-pad"
              style={{ marginBottom: 12 }}
            />
            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: theme.danger }]}
              onPress={salvarDespesa}
            >
              <Text style={styles.saveBtnText}>{editandoId ? 'Salvar alterações' : 'Lançar despesa'}</Text>
            </TouchableOpacity>
            {editandoId && (
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: 'transparent', marginTop: 8 }]}
                onPress={() => { setEditandoId(null); setNovaDespesa({ categoria: 'limpeza', descricao: '', valor: '' }); }}
              >
                <Text style={[styles.saveBtnText, { color: theme.textSecondary }]}>Cancelar edição</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Lista */}
          {despesas.length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>Nenhuma despesa cadastrada.</Text>
          ) : (
            despesas.map((d) => (
              <View key={d.id} style={[styles.row, glassBg(isDarkMode)]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>
                    {d.categoria} · {d.descricao}
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                    {d.data_pagamento}
                  </Text>
                </View>
                <Text style={[styles.rowValue, { color: theme.danger }]}>
                  -{fmtBRL(d.valor)}
                </Text>
                <View style={styles.rowActions}>
                  <TouchableOpacity
                    style={[styles.iconBtn, { backgroundColor: theme.primary + '20' }]}
                    onPress={() => editarDespesa(d)}
                  >
                    <Text style={{ fontSize: 16 }}>✏️</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.iconBtn, { backgroundColor: theme.danger + '20' }]}
                    onPress={() => removerDespesa(d)}
                  >
                    <Text style={{ fontSize: 16 }}>🗑️</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </ScrollView>
        </KeyboardAvoidingView>
      ) : tab === 'pagamentos' ? (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={20}
        >
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); carregar(); }}
              tintColor={theme.primary}
            />
          }
          keyboardShouldPersistTaps="handled"
        >
          {/* Form pagamento manual */}
          <View style={[styles.formCard, glassBg(isDarkMode)]}>
            <Text style={[styles.formTitle, { color: theme.text }]}>+ Registrar pagamento</Text>
            <Text style={[styles.hint, { color: theme.textSecondary }]}>
              Pra controle: marca quando o aluno pagou em dinheiro/PIX avulso (sem Asaas).
            </Text>

            {/* Seletor de matrícula por nome do aluno (sem precisar do ID) */}
            <Text style={[styles.hint, { color: theme.textSecondary, fontWeight: '700', marginBottom: 4 }]}>Aluno / matrícula</Text>
            <GlassInput
              value={matriculaBusca}
              onChangeText={setMatriculaBusca}
              placeholder="Buscar aluno pelo nome…"
              placeholderTextColor={theme.textSecondary}
              style={{ marginBottom: 8 }}
            />
            {novoPagamento.matricula_plano_id ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                <Text style={{ color: theme.success, fontWeight: '700', flex: 1 }}>
                  ✓ {matriculas.find((m) => String(m.id) === String(novoPagamento.matricula_plano_id))?.aluno_nome || `Matrícula #${novoPagamento.matricula_plano_id}`}
                </Text>
                <TouchableOpacity onPress={() => { setNovoPagamento((p) => ({ ...p, matricula_plano_id: '' })); setMatriculaBusca(''); }}>
                  <Text style={{ color: theme.primary, fontWeight: '700' }}>Trocar</Text>
                </TouchableOpacity>
              </View>
            ) : (
              matriculas
                .filter((m) =>
                  (m.aluno_nome || '').toLowerCase().includes(matriculaBusca.trim().toLowerCase())
                )
                .slice(0, 6)
                .map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => { setNovoPagamento((p) => ({ ...p, matricula_plano_id: String(m.id) })); setMatriculaBusca(''); }}
                    style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: theme.border, marginBottom: 6 }}
                  >
                    <Text style={{ color: theme.text, fontWeight: '600' }}>{m.aluno_nome || `Aluno #${m.aluno}`}</Text>
                    <Text style={{ color: theme.textSecondary, fontSize: 11 }}>{m.plano_nome || m.plano_tipo || ''} · matrícula #{m.id}</Text>
                  </TouchableOpacity>
                ))
            )}

            <GlassInput
              value={novoPagamento.valor}
              onChangeText={(v) => setNovoPagamento((p) => ({ ...p, valor: v }))}
              placeholder="Valor (R$)"
              placeholderTextColor={theme.textSecondary}
              keyboardType="decimal-pad"
              style={{ marginBottom: 12 }}
            />
            <View style={styles.chipRow}>
              {['dinheiro', 'pix', 'transferencia', 'cartao', 'outros'].map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setNovoPagamento((p) => ({ ...p, metodo: m }))}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: novoPagamento.metodo === m
                        ? (isDarkMode ? 'rgba(48,209,88,0.30)' : 'rgba(48,209,88,0.18)')
                        : (isDarkMode ? 'rgba(168,85,247,0.10)' : 'rgba(0,0,0,0.05)'),
                      borderColor: novoPagamento.metodo === m ? theme.success : theme.border,
                    },
                  ]}
                >
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: theme.success }]}
              onPress={salvarPagamento}
            >
              <Text style={styles.saveBtnText}>Registrar pagamento</Text>
            </TouchableOpacity>
          </View>

          {/* Lista */}
          {pagamentos.length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>
              Nenhum pagamento manual registrado.
            </Text>
          ) : (
            pagamentos.map((p) => (
              <View key={p.id} style={[styles.row, glassBg(isDarkMode)]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: isDarkMode ? '#ffffff' : '#1c1c1e' }]}>
                    Matrícula #{p.matricula_plano_id} · {p.metodo}
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                    {p.data_pagamento}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.rowValue,
                    { color: isDarkMode ? '#5af07a' : '#1f8a3f' },
                  ]}
                >
                  +{fmtBRL(p.valor)}
                </Text>
              </View>
            ))
          )}
        </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={20}
        >
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {/* Status da credencial */}
          <View style={[styles.formCard, glassBg(isDarkMode)]}>
            <Text style={[styles.formTitle, { color: theme.text }]}>💳 Receber via cartão (Asaas)</Text>
            <Text style={[styles.hint, { color: theme.textSecondary }]}>
              Cadastre a API key do Asaas DESTE estúdio (guardada criptografada). Com ela,
              você recebe os pagamentos por cartão direto na sua conta Asaas.
            </Text>
            {asaasCred ? (
              <View style={{ marginTop: 8 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>
                  Ambiente: {asaasCred[2]} · {asaasCred[6] ? 'ativo' : 'inativo'}
                </Text>
                <Text style={[styles.rowSub, { color: asaasCred[5] ? theme.success : theme.danger }]}>
                  {asaasCred[5] ? '✅ Último ping: ok' : '❌ Último ping: falhou'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>
                    Saldo Asaas:{' '}
                    <Text style={{ color: theme.success }}>
                      {loadingBalance ? '...' : asaasBalance != null ? fmtBRL(asaasBalance) : '—'}
                    </Text>
                  </Text>
                  <TouchableOpacity onPress={buscarSaldo} style={{ marginLeft: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: theme.primary + '22' }}>
                    <Text style={{ color: theme.primary, fontWeight: '700', fontSize: 12 }}>Atualizar</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: theme.danger, marginTop: 12 }]}
                  onPress={removerAsaas}
                >
                  <Text style={styles.saveBtnText}>Remover credencial</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={[styles.rowSub, { color: theme.textSecondary, marginTop: 6 }]}>
                Nenhuma credencial cadastrada ainda.
              </Text>
            )}
          </View>

          {/* Form: cadastrar / trocar token */}
          <View style={[styles.formCard, glassBg(isDarkMode)]}>
            <Text style={[styles.formTitle, { color: theme.text }]}>
              {asaasCred ? 'Trocar token' : 'Cadastrar token'}
            </Text>
            <Text style={[styles.hint, { color: theme.textSecondary }]}>Ambiente</Text>
            <View style={{ flexDirection: 'row', marginBottom: 12 }}>
              {['sandbox', 'production'].map((a) => (
                <TouchableOpacity
                  key={a}
                  onPress={() => setAsaasAmbiente(a)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: asaasAmbiente === a ? theme.primary + '22' : 'transparent',
                      borderColor: asaasAmbiente === a ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <Text style={{ color: theme.text, fontWeight: '700', fontSize: 13 }}>
                    {a === 'sandbox' ? '🧪 Sandbox' : '🚀 Produção'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <GlassInput
              value={asaasKey}
              onChangeText={setAsaasKey}
              placeholder="$aact_... (token Asaas)"
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
            />
            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: theme.primary, marginTop: 12 }]}
              onPress={salvarAsaas}
              disabled={savingAsaas}
            >
              {savingAsaas ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.saveBtnText}>Salvar e testar</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

function KpiCard({ label, value, color, isDark }) {
  return (
    <View style={[styles.kpiCard, glassBg(isDark)]}>
      <Text style={[styles.kpiValue, { color }]}>{value}</Text>
      <Text style={[styles.kpiLabel, { color: '#a8a8a8' }]}>{label}</Text>
    </View>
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
  themeBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(168,85,247,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  kpiRow: { flexDirection: 'row', padding: 16, paddingBottom: 0 },
  kpiCard: { flex: 1, padding: 14, borderRadius: 14, marginHorizontal: 4, alignItems: 'center' },
  kpiValue: { fontSize: 14, fontWeight: '800' },
  kpiLabel: { fontSize: 11, marginTop: 4 },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(168,85,247,0.20)',
  },
  tabBtn: {
    flex: 1, paddingVertical: 14, alignItems: 'center',
    borderBottomWidth: 2,
  },
  tabText: { fontSize: 14, fontWeight: '700' },
  formCard: { padding: 14, borderRadius: 14, marginBottom: 16 },
  formTitle: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  hint: { fontSize: 12, marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, borderWidth: 1, marginRight: 6, marginBottom: 6 },
  input: { height: 44, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 14, marginTop: 6 },
  saveBtn: { paddingVertical: 12, borderRadius: 10, alignItems: 'center', marginTop: 10 },
  saveBtnText: { color: '#fff', fontWeight: '700' },
  empty: { fontSize: 13, fontStyle: 'italic', paddingVertical: 10, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 10, marginBottom: 6 },
  rowTitle: { fontSize: 14, fontWeight: '600' },
  rowSub: { fontSize: 11, marginTop: 2 },
  rowValue: { fontSize: 14, fontWeight: '800' },
  rowActions: { flexDirection: 'row', gap: 6, marginLeft: 10 },
  iconBtn: { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
});
