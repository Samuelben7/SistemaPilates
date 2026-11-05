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
  Modal,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import GlassInput from '../components/GlassInput';
import { fetchDetail, putResource, deleteResource } from '../services/apiService';

export default function AdminAsaasConfigScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme, toggleTheme } = useTheme();
  const theme = { ...baseTheme };
  const [cred, setCred] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showForm, setShowForm] = useState(false);

  // form
  const [ambiente, setAmbiente] = useState('sandbox');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const res = await fetchDetail('/admin/asaas-credential/');
      if (res.success) setCred(res.data);
    } catch (e) {
      console.log('Erro AsaasConfig:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const salvar = async () => {
    if (!apiKey.trim()) {
      Alert.alert('Erro', 'Cole o api_key do Asaas.');
      return;
    }
    setSaving(true);
    const res = await putResource('/admin/asaas-credential/', { ambiente, api_key: apiKey.trim() });
    setSaving(false);
    if (res.success) {
      setShowForm(false);
      setApiKey('');
      carregar();
      Alert.alert(
        res.data.ping_ok ? 'Conectado ✅' : 'Token salvo ⚠️',
        res.data.ping_ok
          ? 'Asaas respondeu ok. Você pode criar assinaturas agora.'
          : 'Token salvo, mas o ping falhou. Confira se o ambiente (sandbox/produção) está correto.'
      );
    } else {
      Alert.alert('Erro', res.error || 'Falha ao salvar.');
    }
  };

  const remover = () => {
    Alert.alert('Remover credencial', 'O Asaas não será mais usado para criar/renovar assinaturas.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteResource('/admin/asaas-credential/');
          if (res.success) {
            carregar();
            Alert.alert('Removido ✅', 'A integração com Asaas foi desativada.');
          } else {
            Alert.alert('Erro', res.error || 'Falha ao remover.');
          }
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ width: 60 }}>
          <Text style={[styles.backText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Asaas</Text>
        <TouchableOpacity
          onPress={toggleTheme}
          style={[styles.themeBtn]}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Text style={{ fontSize: 18 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 80 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); carregar(); }}
              tintColor={theme.primary}
            />
          }
        >
          {/* Card de status atual */}
          <View style={[styles.statusCard, glassBg(isDarkMode)]}>
            <View style={styles.statusRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.statusTitle, { color: theme.text }]}>
                  Credencial Asaas
                </Text>
                <Text style={[styles.statusSub, { color: theme.textSecondary }]}>
                  {cred && Array.isArray(cred) && cred.length > 0
                    ? `Ambiente: ${cred[0][2]} · ativo`
                    : 'Nenhuma credencial cadastrada'}
                </Text>
                {cred && Array.isArray(cred) && cred.length > 0 ? (
                  <Text style={[styles.statusPing, {
                    color: cred[0][5] ? theme.success : theme.danger,
                  }]}>
                    {cred[0][5] ? '✅ Último ping: ok' : '❌ Último ping: falhou'}
                  </Text>
                ) : null}
              </View>
            </View>
            <View style={styles.statusActions}>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: 'rgba(168,85,247,0.20)', borderColor: theme.primary }]}
                onPress={() => {
                  setAmbiente(cred?.[0]?.[2] || 'sandbox');
                  setApiKey('');
                  setShowForm(true);
                }}
              >
                <Text style={[styles.actionText, { color: theme.primary }]}>
                  {cred && Array.isArray(cred) && cred.length > 0 ? '🔄 Trocar token' : '➕ Cadastrar token'}
                </Text>
              </TouchableOpacity>
              {cred && Array.isArray(cred) && cred.length > 0 ? (
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: 'rgba(255,69,58,0.20)', borderColor: theme.danger, marginLeft: 8 }]}
                  onPress={remover}
                >
                  <Text style={[styles.actionText, { color: theme.danger }]}>🗑 Remover</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          <Text style={[styles.sectionTitle, { color: theme.text, marginTop: 20 }]}>
            Como funciona
          </Text>
          <View style={[styles.helpCard, glassBg(isDarkMode)]}>
            <Text style={[styles.helpText, { color: theme.textSecondary }]}>
              • O token é guardado <Text style={{ color: theme.text, fontWeight: '700' }}>criptografado</Text> (AES-256-GCM) com a chave em <Text style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }}>ASAAS_ENCRYPTION_KEY</Text>.
              {'\n\n'}• Esta credencial serve como <Text style={{ color: theme.text, fontWeight: '700' }}>fallback</Text> quando o estúdio não tem a própria. Nesse caso, a grana de TODOS os estúdios que não integraram vem pra sua conta Asaas (white-label).
              {'\n\n'}• Se o estúdio cadastrar a dele (em "Gestão financeira → Asaas"), o sistema usa a do estúdio automaticamente.
              {'\n\n'}• Em produção (live), pegue o token em <Text style={{ color: theme.primary }}>asaas.com.br → Minha conta → Integrações</Text>.
            </Text>
          </View>
        </ScrollView>
      )}

      <Modal visible={showForm} transparent animationType="slide" onRequestClose={() => setShowForm(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ flex: 1, justifyContent: 'flex-end' }}
            onPress={() => setShowForm(false)}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}
            >
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                💳 Credencial Asaas
              </Text>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Ambiente</Text>
              <View style={styles.chipRow}>
                {['sandbox', 'production'].map((a) => (
                  <TouchableOpacity
                    key={a}
                    onPress={() => setAmbiente(a)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: ambiente === a
                          ? (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(139,61,255,0.15)')
                          : (isDarkMode ? 'rgba(168,85,247,0.10)' : 'rgba(0,0,0,0.05)'),
                        borderColor: ambiente === a ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
                      {a === 'sandbox' ? '🧪 Sandbox (teste)' : '🚀 Produção'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={[styles.label, { color: theme.textSecondary }]}>api_key (token Asaas)</Text>
              <GlassInput
                value={apiKey}
                onChangeText={setApiKey}
                placeholder="$aact_..."
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                numberOfLines={3}
              />
              <Text style={[styles.helpText, { color: theme.textSecondary, marginTop: 8 }]}>
                O token é guardado criptografado — só descriptografa em memória no momento de usar.
              </Text>
              <View style={{ flexDirection: 'row', marginTop: 20 }}>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.border }]}
                  onPress={() => setShowForm(false)}
                >
                  <Text style={{ color: theme.text, fontWeight: '700' }}>Cancelar</Text>
                </TouchableOpacity>
                <View style={{ width: 12 }} />
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: theme.primary }]}
                  onPress={salvar}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Salvar</Text>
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
  statusCard: { padding: 16, borderRadius: 14 },
  statusRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  statusTitle: { fontSize: 16, fontWeight: '700' },
  statusSub: { fontSize: 13, marginTop: 2 },
  statusPing: { fontSize: 12, marginTop: 4, fontWeight: '600' },
  statusActions: { flexDirection: 'row' },
  actionBtn: {
    flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1.5,
    alignItems: 'center',
  },
  actionText: { fontSize: 13, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  helpCard: { padding: 14, borderRadius: 12 },
  helpText: { fontSize: 12, lineHeight: 18 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: { padding: 22, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  chipRow: { flexDirection: 'row' },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14,
    borderWidth: 1, marginRight: 8,
  },
  modalBtn: { flex: 1, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
