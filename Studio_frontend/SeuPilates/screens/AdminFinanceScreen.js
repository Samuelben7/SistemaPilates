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
  Modal,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import GlassInput from '../components/GlassInput';
import { fetchDetail, createResource } from '../services/apiService';

const fmtBRL = (v) =>
  `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;

export default function AdminFinanceScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme, toggleTheme } = useTheme();
  const theme = { ...baseTheme };
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showDesp, setShowDesp] = useState(false);
  const [novaDesp, setNovaDesp] = useState({
    categoria: 'outros', descricao: '', valor: '', data_pagamento: '', observacoes: '',
  });
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const res = await fetchDetail('/admin/saas-finance/');
      if (res.success) setData(res.data);
    } catch (e) {
      console.log('Erro AdminFinance:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const salvar = async () => {
    if (!novaDesp.descricao || !novaDesp.valor) {
      Alert.alert('Erro', 'Preencha descrição e valor.');
      return;
    }
    setSalvando(true);
    const res = await createResource('/admin/saas-expenses/', {
      categoria: novaDesp.categoria,
      descricao: novaDesp.descricao,
      valor: parseFloat(novaDesp.valor.replace(',', '.')),
      data_pagamento: novaDesp.data_pagamento || new Date().toISOString().split('T')[0],
      observacoes: novaDesp.observacoes || null,
    });
    setSalvando(false);
    if (res.success) {
      setShowDesp(false);
      setNovaDesp({ categoria: 'outros', descricao: '', valor: '', data_pagamento: '', observacoes: '' });
      carregar();
    } else {
      Alert.alert('Erro', res.error || 'Falha ao criar despesa.');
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
        <Text style={[styles.title, { color: theme.text }]}>Financeiro</Text>
        <TouchableOpacity onPress={toggleTheme} style={styles.themeBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={{ fontSize: 18 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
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
              onRefresh={() => { setRefreshing(true); carregar(); }}
              tintColor={theme.primary}
            />
          }
        >
          {/* KPIs */}
          <View style={styles.kpiRow}>
            <KpiCard label="Receitas" value={fmtBRL(data?.receitas_total)} color={theme.success} isDark={isDarkMode} />
            <KpiCard label="Despesas" value={fmtBRL(data?.despesas_total)} color={theme.danger} isDark={isDarkMode} />
            <KpiCard label="Lucro" value={fmtBRL(data?.lucro)} color={Number(data?.lucro || 0) >= 0 ? theme.primary : theme.danger} isDark={isDarkMode} />
          </View>

          {/* Ações */}
          <TouchableOpacity
            style={[styles.fab, { backgroundColor: theme.danger }]}
            onPress={() => setShowDesp(true)}
            activeOpacity={0.85}
          >
            <Text style={styles.fabText}>+ Despesa</Text>
          </TouchableOpacity>

          {/* Receitas */}
          <Text style={[styles.sectionTitle, { color: theme.text, marginTop: 24 }]}>
            💰 Receitas
          </Text>
          {(data?.receitas || []).length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>
              Nenhuma receita lançada. Webhooks do Asaas alimentam isso.
            </Text>
          ) : (
            data.receitas.map((r) => (
              <View key={r.id} style={[styles.row, glassBg(isDarkMode)]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>
                    Estudio #{r.estudio_id} · {r.competencia}
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                    {r.metodo} · {r.data_pagamento}
                  </Text>
                </View>
                <Text style={[styles.rowValue, { color: theme.success }]}>
                  {fmtBRL(r.valor)}
                </Text>
              </View>
            ))
          )}

          {/* Despesas */}
          <Text style={[styles.sectionTitle, { color: theme.text, marginTop: 18 }]}>
            💸 Despesas
          </Text>
          {(data?.despesas || []).length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>
              Nenhuma despesa cadastrada.
            </Text>
          ) : (
            data.despesas.map((d) => (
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
              </View>
            ))
          )}
        </ScrollView>
      )}

      <Modal visible={showDesp} transparent animationType="slide" onRequestClose={() => setShowDesp(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={20}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ flex: 1, justifyContent: 'flex-end' }}
            onPress={() => setShowDesp(false)}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}
            >
              <Text style={[styles.modalTitle, { color: theme.text }]}>Nova despesa</Text>
              {['asaas_fee', 'infra', 'marketing', 'impostos', 'outros'].map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => setNovaDesp((p) => ({ ...p, categoria: c }))}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: novaDesp.categoria === c
                        ? (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(139,61,255,0.15)')
                        : (isDarkMode ? 'rgba(168,85,247,0.10)' : 'rgba(0,0,0,0.05)'),
                      borderColor: novaDesp.categoria === c ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>{c}</Text>
                </TouchableOpacity>
              ))}
              <GlassInput
                value={novaDesp.descricao}
                onChangeText={(v) => setNovaDesp((p) => ({ ...p, descricao: v }))}
                placeholder="Descrição"
                placeholderTextColor={theme.textSecondary}
              />
              <GlassInput
                value={novaDesp.valor}
                onChangeText={(v) => setNovaDesp((p) => ({ ...p, valor: v }))}
                placeholder="Valor (R$)"
                placeholderTextColor={theme.textSecondary}
                keyboardType="decimal-pad"
              />
              <View style={{ flexDirection: 'row', marginTop: 20 }}>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.border }]}
                  onPress={() => setShowDesp(false)}
                >
                  <Text style={{ color: theme.text, fontWeight: '700' }}>Cancelar</Text>
                </TouchableOpacity>
                <View style={{ width: 12 }} />
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.danger }]}
                  onPress={salvar}
                  disabled={salvando}
                >
                  {salvando ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '700' }}>Lançar</Text>}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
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
  kpiRow: { flexDirection: 'row' },
  kpiCard: {
    flex: 1, padding: 14, borderRadius: 14, marginHorizontal: 4, alignItems: 'center',
  },
  kpiValue: { fontSize: 14, fontWeight: '800' },
  kpiLabel: { fontSize: 11, marginTop: 4, textAlign: 'center' },
  fab: {
    position: 'absolute', top: 100, right: 24,
    paddingHorizontal: 18, paddingVertical: 10, borderRadius: 22,
    shadowColor: '#ff453a', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 8, elevation: 0,
  },
  fabText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  empty: { fontSize: 13, fontStyle: 'italic', paddingVertical: 10, textAlign: 'center' },
  row: {
    flexDirection: 'row', alignItems: 'center',
    padding: 12, borderRadius: 10, marginBottom: 6,
  },
  rowTitle: { fontSize: 14, fontWeight: '600' },
  rowSub: { fontSize: 11, marginTop: 2 },
  rowValue: { fontSize: 14, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: { padding: 22, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, marginRight: 6, marginBottom: 6 },
  input: { height: 48, borderRadius: 10, borderWidth: 1, paddingHorizontal: 14, fontSize: 15, marginTop: 8 },
  modalBtn: { flex: 1, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
