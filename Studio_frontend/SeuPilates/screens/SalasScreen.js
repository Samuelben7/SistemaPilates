import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Alert, ActivityIndicator, RefreshControl, Switch,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchDetail, createResource, patchResource, deleteResource } from '../services/apiService';

export default function SalasScreen({ navigation }) {
  const { isDarkMode, theme } = useTheme();
  const [eid, setEid] = useState(null);
  const [salas, setSalas] = useState([]);
  const [modo, setModo] = useState('livre');
  const [nome, setNome] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const id = await AsyncStorage.getItem('@estudioId');
      setEid(id);
      if (!id) return;
      const res = await fetchDetail(`/estudios/${id}/salas/`);
      if (res.success) {
        setModo(res.data.modo || 'livre');
        setSalas(Array.isArray(res.data.salas) ? res.data.salas : []);
      }
    } catch (e) {
      console.log('Erro salas:', e);
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const adicionar = async () => {
    if (!nome.trim()) return Alert.alert('Ops', 'Digite o nome da sala.');
    setSaving(true);
    const res = await createResource('/salas/', { estudio_id: Number(eid), nome: nome.trim() });
    setSaving(false);
    if (res.success) { setNome(''); carregar(); }
    else Alert.alert('Ops', res.error || 'Não foi possível criar a sala.');
  };

  const alternar = async (sala) => {
    const res = await patchResource(`/salas/${sala.id}/`, { ativo: !sala.ativo });
    if (res.success) carregar();
    else Alert.alert('Ops', res.error || 'Não foi possível alterar.');
  };

  const remover = (sala) => Alert.alert('Remover sala', `Excluir "${sala.nome}"?`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Excluir', style: 'destructive', onPress: async () => {
      const res = await deleteResource(`/salas/${sala.id}/`);
      if (res.success) carregar(); else Alert.alert('Ops', res.error || 'Não foi possível excluir.');
    } },
  ]);

  const salvarModo = async (novo) => {
    setModo(novo);
    const res = await patchResource(`/estudios/${eid}/salas/`, { modo: novo });
    if (!res.success) { setModo(novo === 'livre' ? 'obrigatorio' : 'livre'); Alert.alert('Ops', res.error || 'Não foi possível salvar.'); }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {isDarkMode && <AuroraLayer />}
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 8 }}>
          <Text style={{ fontSize: 26, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Salas</Text>
        <View style={{ width: 40 }} />
      </View>
      {loading ? <View style={styles.center}><ActivityIndicator size="large" color={theme.primary} /></View> : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 80 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); carregar(); }} />}>
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.text }]}>Modo de sala</Text>
            <Text style={[styles.sub, { color: theme.textSecondary }]}>
              Livre: sala opcional. Obrigatório: toda atribuição precisa de uma sala.
            </Text>
            <View style={styles.modeRow}>
              {['livre', 'obrigatorio'].map((m) => (
                <TouchableOpacity key={m} onPress={() => salvarModo(m)} style={[styles.mode, { borderColor: modo === m ? theme.primary : theme.border, backgroundColor: modo === m ? theme.primary + '22' : 'transparent' }]}>
                  <Text style={{ color: modo === m ? theme.primary : theme.text, fontWeight: '700' }}>{m === 'livre' ? 'Livre' : 'Obrigatório'}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <Text style={[styles.label, { color: theme.text, marginTop: 18 }]}>Cadastrar sala</Text>
          <View style={styles.addRow}>
            <TextInput value={nome} onChangeText={setNome} placeholder="Ex.: Sala 1" placeholderTextColor={theme.textSecondary} style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.card }]} />
            <TouchableOpacity onPress={adicionar} disabled={saving} style={[styles.addBtn, { backgroundColor: theme.primary }]}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '700' }}>+</Text>}
            </TouchableOpacity>
          </View>

          {salas.map((s) => (
            <View key={s.id} style={[styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.nome, { color: theme.text }]}>{s.nome}</Text>
                <Text style={[styles.sub, { color: theme.textSecondary }]}>{s.ativo ? 'Ativa' : 'Inativa'}</Text>
              </View>
              <Switch value={!!s.ativo} onValueChange={() => alternar(s)} trackColor={{ false: theme.border, true: theme.primary }} thumbColor="#fff" />
              <TouchableOpacity onPress={() => remover(s)} style={{ padding: 8 }}><Text style={{ color: theme.danger, fontWeight: '700' }}>×</Text></TouchableOpacity>
            </View>
          ))}
          {salas.length === 0 && <Text style={[styles.sub, { color: theme.textSecondary, marginTop: 16 }]}>Nenhuma sala cadastrada.</Text>}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 }, center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { paddingTop: 52, paddingBottom: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '700' }, card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  label: { fontSize: 17, fontWeight: '700' }, sub: { fontSize: 12, marginTop: 4 },
  modeRow: { flexDirection: 'row', gap: 10, marginTop: 14 }, mode: { flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  addRow: { flexDirection: 'row', gap: 8, marginTop: 8, marginBottom: 14 },
  input: { flex: 1, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, height: 48 },
  addBtn: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 8 },
  nome: { fontSize: 15, fontWeight: '600' },
});
