import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Modal,
  TextInput,
  RefreshControl,
  Switch,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { createResource, patchResource, deleteResource, fetchList } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';
import { databaseService, syncService } from '../services/database';

const DIAS_SEMANA = [
  { id: 0, nome: 'Segunda', nomeCompleto: 'Segunda-feira' },
  { id: 1, nome: 'Terça', nomeCompleto: 'Terça-feira' },
  { id: 2, nome: 'Quarta', nomeCompleto: 'Quarta-feira' },
  { id: 3, nome: 'Quinta', nomeCompleto: 'Quinta-feira' },
  { id: 4, nome: 'Sexta', nomeCompleto: 'Sexta-feira' },
  { id: 5, nome: 'Sábado', nomeCompleto: 'Sábado' },
  { id: 6, nome: 'Domingo', nomeCompleto: 'Domingo' },
];

// Gera horários de hora em hora
const generateHourlySlots = () => {
  const slots = [];
  for (let i = 0; i < 24; i++) { // 24 horas completas
    const start = `${i.toString().padStart(2, '0')}:00`;
    const end = `${((i + 1) % 24).toString().padStart(2, '0')}:00`;
    slots.push({ inicio: start, fim: end });
  }
  return slots;
};
const ALL_HOURLY_SLOTS = generateHourlySlots();


export default function ScheduleManagementScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [diasDisponiveis, setDiasDisponiveis] = useState([]);
  const [horariosDisponiveis, setHorariosDisponiveis] = useState([]);
  const [readOnly, setReadOnly] = useState(false);
  
  const CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 horas
  const CACHE_KEY = '@schedule_last_fetch';

  // Modal de editar capacidade
  const [modalCapacidadeVisible, setModalCapacidadeVisible] = useState(false);
  const [horarioParaEditar, setHorarioParaEditar] = useState(null);
  const [capacidadeEditada, setCapacidadeEditada] = useState('4');

  const theme = {
    ...baseTheme,
    cardSecondary: isDarkMode ? '#3a3a3c' : '#f8f8f8',
    primaryDark: '#00a043',
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    success: isDarkMode ? '#32d74b' : '#34c759',
    info: isDarkMode ? '#0a84ff' : '#007aff', // Adicionado cor info
  };

  useFocusEffect(useCallback(() => {
    AsyncStorage.getItem('@userTipo').then((tipo) => setReadOnly(tipo !== 'estudio'));
    loadData();
  }, []));

  const loadData = async () => {
    try {
      setLoading(true);
      await loadDataFromAPI();
    } catch (error) {
      console.error('❌ Erro ao carregar:', error);
    } finally {
      setLoading(false);
    }
  };

  // Dias + horários DIRETO da API (sem SQLite), escopado por estúdio.
  const loadDataFromAPI = async () => {
    const eid = await AsyncStorage.getItem('@estudioId');
    const params = eid ? { estudio_id: eid, estudio: eid } : null;
    const [diasRes, horariosRes] = await Promise.all([
      fetchList(API_ENDPOINTS.DIAS.BASE, params),
      fetchList(API_ENDPOINTS.HORARIOS.BASE, params),
    ]);
    setDiasDisponiveis(diasRes.success ? (diasRes.data || []) : []);
    setHorariosDisponiveis(horariosRes.success ? (horariosRes.data || []) : []);
  };

  // Alias mantido para os handlers de toggle que chamam após mutação.
  const syncFromAPI = loadDataFromAPI;

  const onRefresh = async () => {
    setRefreshing(true);
    await syncFromAPI();
    setRefreshing(false);
  };

  const criarDia = async (diaSemana) =>
    createResource(API_ENDPOINTS.DIAS.BASE, {
      estudio_id: parseInt(await AsyncStorage.getItem('@estudioId'), 10),
      dia_semana: diaSemana,
      ativo: true,
    });

  const toggleDia = async (diaSemana) => {
    if (readOnly) {
      Alert.alert('Somente leitura', 'Os horários de funcionamento são definidos pela dona do estúdio.');
      return;
    }
    const diaExistente = diasDisponiveis.find(d => d.dia_semana === diaSemana);
    try {
      let res;
      if (diaExistente) {
        res = await patchResource(API_ENDPOINTS.DIAS.DETAIL(diaExistente.id), {
          ativo: !diaExistente.ativo,
        });
        // Cache fantasma: o dia sumiu do banco (id morto) → cria de novo.
        if (res && res.success === false) {
          res = await criarDia(diaSemana);
        }
      } else {
        res = await criarDia(diaSemana);
      }
      if (res && res.success === false) {
        Alert.alert('Erro', res.error || 'Falha ao atualizar dia');
        return;
      }
      await syncFromAPI();
    } catch (error) {
      Alert.alert('Erro', 'Falha ao atualizar dia');
    }
  };

  const toggleHorario = async (diaId, slot) => {
    if (readOnly) {
      Alert.alert('Somente leitura', 'Você pode consultar os horários, mas não alterá-los.');
      return;
    }
    const horarioExistente = horariosDisponiveis.find(h => h.dia_id === diaId && h.inicio.startsWith(slot.inicio));
    try {
      if (horarioExistente) {
        const res = await deleteResource(API_ENDPOINTS.HORARIOS.DETAIL(horarioExistente.id));
        if (res && res.success === false) {
          throw new Error(res.error || 'Falha ao remover horário');
        }
        // O sync usa INSERT OR REPLACE e não remove deletados — apaga do local aqui.
        try {
          await databaseService.delete('horarios_disponiveis', 'id = ?', [horarioExistente.id]);
        } catch (_) {}
      } else {
        await createResource(API_ENDPOINTS.HORARIOS.BASE, {
          dia_id: diaId,
          inicio: slot.inicio,
          fim: slot.fim,
          duracao_minutos: 60,
          capacidade_por_instrutora: 4, // Capacidade padrão inicial
        });
      }
      await syncFromAPI();
    } catch (error) {
      Alert.alert('Erro', 'Falha ao atualizar horário');
    }
  };

  const abrirModalCapacidade = (horario) => {
    if (readOnly) {
      Alert.alert('Somente leitura', 'A capacidade é definida pela dona do estúdio.');
      return;
    }
    setHorarioParaEditar(horario);
    setCapacidadeEditada((horario.capacidade_por_instrutora || 4).toString());
    setModalCapacidadeVisible(true);
  };
  
  const salvarCapacidade = async () => {
    if (readOnly || !horarioParaEditar) return;
    try {
      const result = await patchResource(API_ENDPOINTS.HORARIOS.DETAIL(horarioParaEditar.id), {
        capacidade_por_instrutora: parseInt(capacidadeEditada, 10),
      });
      if (result.success) {
        await syncFromAPI();
        setModalCapacidadeVisible(false);
      } else {
        Alert.alert('Erro', result.error || 'Não foi possível atualizar a capacidade.');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha ao salvar.');
    }
  };

  const isDiaAtivo = (diaSemana) => diasDisponiveis.some(d => d.dia_semana === diaSemana && d.ativo);
  const getDiaId = (diaSemana) => diasDisponiveis.find(d => d.dia_semana === diaSemana)?.id;

  const getMergedHorarios = (diaSemana) => {
    const diaId = getDiaId(diaSemana);
    if (!diaId) return [];

    return ALL_HOURLY_SLOTS.map(slot => {
      const horarioExistente = horariosDisponiveis.find(h => h.dia_id === diaId && h.inicio.startsWith(slot.inicio));
      return {
        ...slot,
        isActive: !!horarioExistente,
        ...horarioExistente,
      };
    });
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {isDarkMode && <AuroraLayer />}
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Horários de Funcionamento</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
      >
        <View style={[styles.infoCard, { backgroundColor: theme.cardSecondary }]}>
          <Text style={[styles.infoTitle, { color: theme.text }]}>📅 Como configurar</Text>
          <Text style={[styles.infoText, { color: theme.textSecondary }]}>
            1. Ative  ou desative os dias da semana desejados.{'\n'}
            2. Na lista de horários de cada dia, ative os que estarão disponíveis.{'\n'}
            3. Edite quantidade de alunos por instrutora em cada hora do dia.
          </Text>
        </View>

        {DIAS_SEMANA.map((dia) => {
          const ativo = isDiaAtivo(dia.id);
          const horariosDoDia = getMergedHorarios(dia.id);
          const diaId = getDiaId(dia.id);

          return (
            <View key={dia.id} style={styles.diaSection}>
              <TouchableOpacity
                style={[styles.diaCard, { backgroundColor: theme.card, borderColor: theme.border }, ativo && { borderColor: theme.primary, borderWidth: 2 }]}
                onPress={() => toggleDia(dia.id)}
              >
                <View style={styles.diaHeader}>
                  <View style={styles.diaInfo}>
                    <Text style={[styles.diaNome, { color: theme.text }]}>{dia.nomeCompleto}</Text>
                    <Text style={[styles.diaStatus, { color: ativo ? theme.primary : theme.textSecondary }]}>{ativo ? 'Ativo' : 'Inativo'}</Text>
                  </View>
                  <Switch
                    trackColor={{ false: theme.border, true: theme.primaryDark }}
                    thumbColor={ativo ? theme.primary : '#f4f3f4'}
                    onValueChange={() => toggleDia(dia.id)}
                    value={ativo}
                  />
                </View>
              </TouchableOpacity>

              {ativo && (
                <View style={styles.horariosContainer}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horariosScroll}>
                    {horariosDoDia.map((horario) => (
                      <View key={horario.inicio} style={[styles.horarioCard, { backgroundColor: horario.isActive ? theme.card : theme.cardSecondary }]}>
                        <Text style={[styles.horarioTime, { color: horario.isActive ? theme.primary : theme.textSecondary }]}>
                          {horario.inicio.slice(0, 5)} - {horario.fim.slice(0, 5)}
                        </Text>
                        
                        <View style={styles.horarioBottom}>
                          <Switch
                            trackColor={{ false: '#767577', true: theme.primaryDark }}
                            thumbColor={horario.isActive ? theme.primary : '#f4f3f4'}
                            onValueChange={() => toggleHorario(diaId, horario)}
                            value={horario.isActive}
                          />
                          {horario.isActive && (
                                                                                    <TouchableOpacity onPress={() => abrirModalCapacidade(horario)}>
                                                                                      <Text style={[styles.capacidadeText, { color: theme.info }]}>
                                                                                        ✎ {horario.capacidade_por_instrutora || 'N/A'}
                                                                                      </Text>
                                                                                    </TouchableOpacity>                          )}
                        </View>
                      </View>
                    ))}
                  </ScrollView>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      <Modal
        visible={modalCapacidadeVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalCapacidadeVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>Editar Capacidade</Text>
            <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
              Defina quantos alunos podem se matricular por instrutora neste horário.
            </Text>
            <TextInput
              style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
              value={capacidadeEditada}
              onChangeText={setCapacidadeEditada}
              keyboardType="numeric"
              maxLength={2}
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity style={[styles.modalButton, { backgroundColor: theme.border }]} onPress={() => setModalCapacidadeVisible(false)}>
                <Text style={[styles.modalButtonText, { color: theme.text }]}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalButton, { backgroundColor: theme.primary }]} onPress={salvarCapacidade}>
                <Text style={[styles.modalButtonText, { color: '#fff' }]}>Salvar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// Estilos adaptados para a nova UI
const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 20,
    elevation: 0,
    shadowOpacity: 0.1,
  },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: 'bold', textAlign: 'center' },
  scrollContent: { padding: 16, paddingBottom: 40 },
  infoCard: { padding: 16, borderRadius: 12, marginBottom: 24 },
  infoTitle: { fontSize: 16, fontWeight: 'bold', marginBottom: 8 },
  infoText: { fontSize: 14, lineHeight: 20 },
  diaSection: { marginBottom: 16 },
  diaCard: { padding: 16, borderRadius: 12, borderWidth: 1 },
  diaHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  diaInfo: { flex: 1 },
  diaNome: { fontSize: 18, fontWeight: 'bold', marginBottom: 4 },
  diaStatus: { fontSize: 13 },
  horariosContainer: { marginTop: -10, },
  horariosScroll: { paddingVertical: 16, paddingHorizontal: 16 },
  horarioCard: {
    width: 120,
    padding: 12,
    borderRadius: 10,
    marginRight: 12,
    justifyContent: 'space-between',
    minHeight: 90,
  },
  horarioTime: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  horarioBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  capacidadeText: { fontSize: 16, fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 },
  modalContent: { borderRadius: 16, padding: 24 },
  modalTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 8, textAlign: 'center' },
  modalSubtitle: { fontSize: 14, marginBottom: 20, textAlign: 'center' },
  input: { height: 50, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 18, textAlign: 'center' },
  modalButtons: { flexDirection: 'row', gap: 12, marginTop: 20 },
  modalButton: { flex: 1, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  modalButtonText: { fontSize: 16, fontWeight: '700' },
});