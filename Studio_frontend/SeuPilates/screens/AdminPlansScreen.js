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
import { fetchList, createResource, patchResource } from '../services/apiService';

const fmtBRL = (v) =>
  `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;

export default function AdminPlansScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme, toggleTheme } = useTheme();
  const theme = { ...baseTheme };
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [novo, setNovo] = useState({ nome: '', valor_mensal: '', limite_alunos: '' });
  const [salvando, setSalvando] = useState(false);
  const [edit, setEdit] = useState(null);  // {id, nome, valor_mensal, limite_alunos, ativo}
  const [salvandoEdit, setSalvandoEdit] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const res = await fetchList('/admin/saas-plans/');
      if (res.success) setPlans(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      console.log('Erro AdminPlans:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const salvar = async () => {
    if (!novo.nome.trim() || !novo.valor_mensal) {
      Alert.alert('Erro', 'Preencha nome e valor mensal.');
      return;
    }
    setSalvando(true);
    const res = await createResource('/admin/saas-plans/', {
      nome: novo.nome.trim(),
      valor_mensal: parseFloat(novo.valor_mensal.replace(',', '.')),
      limite_alunos: novo.limite_alunos ? parseInt(novo.limite_alunos) : null,
      descricao: null,
      limite_estudios: 1,
    });
    setSalvando(false);
    if (res.success) {
      setShowNew(false);
      setNovo({ nome: '', valor_mensal: '', limite_alunos: '' });
      carregar();
    } else {
      Alert.alert('Erro', res.error || 'Falha ao criar plano.');
    }
  };

  const salvarEdit = async () => {
    if (!edit) return;
    if (!edit.nome.trim() || !edit.valor_mensal) {
      Alert.alert('Erro', 'Preencha nome e valor mensal.');
      return;
    }
    setSalvandoEdit(true);
    const res = await patchResource(`/admin/saas-plans/${edit.id}/`, {
      nome: edit.nome.trim(),
      valor_mensal: parseFloat(String(edit.valor_mensal).replace(',', '.')),
      limite_alunos: edit.limite_alunos ? parseInt(edit.limite_alunos) : null,
    });
    setSalvandoEdit(false);
    if (res.success) {
      setEdit(null);
      carregar();
      Alert.alert('Plano atualizado ✅', 'Aplicado imediatamente.');
    } else {
      Alert.alert('Erro', res.error || 'Falha ao salvar.');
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
        <Text style={[styles.title, { color: theme.text }]}>Planos</Text>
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
          {plans.length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>
              Nenhum plano cadastrado. Toque em "Novo plano" pra começar.
            </Text>
          ) : (
            plans.map((p) => (
              <View key={p.id} style={[styles.card, glassBg(isDarkMode)]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: theme.text }]}>{p.nome}</Text>
                  <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
                    {p.descricao || '—'}
                  </Text>
                  <Text style={[styles.cardPrice, { color: theme.primary }]}>
                    {fmtBRL(p.valor_mensal)}/mês
                  </Text>
                  <Text style={[styles.cardLim, { color: theme.textSecondary }]}>
                    {p.limite_alunos ? `Até ${p.limite_alunos} alunos` : 'Alunos ilimitados'}
                  </Text>
                </View>
                <View
                  style={[
                    styles.activeBadge,
                    {
                      backgroundColor: p.ativo
                        ? 'rgba(48,209,88,0.20)'
                        : 'rgba(168,168,168,0.20)',
                      borderColor: p.ativo ? theme.success : theme.textSecondary,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.activeText,
                      { color: p.ativo ? theme.success : theme.textSecondary },
                    ]}
                  >
                    {p.ativo ? 'Ativo' : 'Inativo'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => setEdit(p)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={[styles.editBtnText, { color: theme.primary }]}>✎</Text>
                </TouchableOpacity>
              </View>
            ))
          )}
        </ScrollView>
      )}

      <TouchableOpacity
        style={[styles.fab, { backgroundColor: theme.primary }]}
        onPress={() => setShowNew(true)}
        activeOpacity={0.85}
      >
        <Text style={styles.fabText}>+ Novo plano</Text>
      </TouchableOpacity>

      {/* Modal de criação */}
      <Modal visible={showNew} transparent animationType="slide" onRequestClose={() => setShowNew(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ flex: 1, justifyContent: 'flex-end' }}
            onPress={() => setShowNew(false)}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}
            >
              <Text style={[styles.modalTitle, { color: theme.text }]}>Novo plano</Text>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Nome</Text>
              <GlassInput
                value={novo.nome}
                onChangeText={(v) => setNovo((p) => ({ ...p, nome: v }))}
                placeholder="Ex.: Pro"
                placeholderTextColor={theme.textSecondary}
              />
              <Text style={[styles.label, { color: theme.textSecondary }]}>Valor mensal (R$)</Text>
              <GlassInput
                value={novo.valor_mensal}
                onChangeText={(v) => setNovo((p) => ({ ...p, valor_mensal: v }))}
                placeholder="99.00"
                placeholderTextColor={theme.textSecondary}
                keyboardType="decimal-pad"
              />
              <Text style={[styles.label, { color: theme.textSecondary }]}>Limite de alunos (vazio = ilimitado)</Text>
              <GlassInput
                value={novo.limite_alunos}
                onChangeText={(v) => setNovo((p) => ({ ...p, limite_alunos: v }))}
                placeholder="50"
                placeholderTextColor={theme.textSecondary}
                keyboardType="number-pad"
              />
              <View style={{ flexDirection: 'row', marginTop: 20 }}>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.border }]}
                  onPress={() => setShowNew(false)}
                >
                  <Text style={{ color: theme.text, fontWeight: '700' }}>Cancelar</Text>
                </TouchableOpacity>
                <View style={{ width: 12 }} />
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.primary }]}
                  onPress={salvar}
                  disabled={salvando}
                >
                  {salvando ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Criar</Text>
                  )}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal de edição */}
      <Modal visible={!!edit} transparent animationType="slide" onRequestClose={() => setEdit(null)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={20}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ flex: 1, justifyContent: 'flex-end' }}
            onPress={() => setEdit(null)}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}
            >
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                Editar plano
              </Text>
              {edit ? (
                <>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>Nome</Text>
                  <GlassInput
                    value={edit.nome}
                    onChangeText={(v) => setEdit((p) => ({ ...p, nome: v }))}
                    placeholderTextColor={theme.textSecondary}
                  />
                  <Text style={[styles.label, { color: theme.textSecondary }]}>Valor mensal (R$)</Text>
                  <GlassInput
                    value={String(edit.valor_mensal ?? '')}
                    onChangeText={(v) => setEdit((p) => ({ ...p, valor_mensal: v }))}
                    keyboardType="decimal-pad"
                    placeholderTextColor={theme.textSecondary}
                  />
                  <Text style={[styles.label, { color: theme.textSecondary }]}>Limite de alunos (vazio = ilimitado)</Text>
                  <GlassInput
                    value={String(edit.limite_alunos ?? '')}
                    onChangeText={(v) => setEdit((p) => ({ ...p, limite_alunos: v }))}
                    keyboardType="number-pad"
                    placeholderTextColor={theme.textSecondary}
                  />
                  <View style={{ flexDirection: 'row', marginTop: 20 }}>
                    <TouchableOpacity
                      style={[styles.modalBtn, { backgroundColor: theme.border }]}
                      onPress={() => setEdit(null)}
                    >
                      <Text style={{ color: theme.text, fontWeight: '700' }}>Cancelar</Text>
                    </TouchableOpacity>
                    <View style={{ width: 12 }} />
                    <TouchableOpacity
                      style={[styles.modalBtn, { backgroundColor: theme.primary }]}
                      onPress={salvarEdit}
                      disabled={salvandoEdit}
                    >
                      {salvandoEdit ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <Text style={{ color: '#fff', fontWeight: '700' }}>Salvar</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </>
              ) : null}
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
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
  themeBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(168,85,247,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  empty: { fontSize: 14, fontStyle: 'italic', paddingVertical: 16, textAlign: 'center' },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: 12,
    marginBottom: 8,
  },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  cardSub: { fontSize: 12, marginTop: 3 },
  cardPrice: { fontSize: 18, fontWeight: '800', marginTop: 6 },
  cardLim: { fontSize: 12, marginTop: 2 },
  activeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  activeText: { fontSize: 11, fontWeight: '700' },
  editBtn: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: 'rgba(168,85,247,0.18)',
    borderWidth: 1, borderColor: 'rgba(168,85,247,0.35)',
    alignItems: 'center', justifyContent: 'center', marginLeft: 6,
  },
  editBtnText: { fontSize: 16, fontWeight: '700' },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 28,
    shadowColor: '#8b3dff',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 0,
  },
  fabText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalContent: { padding: 22, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 12, marginBottom: 4 },
  input: {
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  modalBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
