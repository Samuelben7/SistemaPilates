import React, { useState, useEffect } from 'react';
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
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';

const DIAS_SEMANA = [
  { id: 0, nome: 'Segunda', nomeCompleto: 'Segunda-feira' },
  { id: 1, nome: 'Terça', nomeCompleto: 'Terça-feira' },
  { id: 2, nome: 'Quarta', nomeCompleto: 'Quarta-feira' },
  { id: 3, nome: 'Quinta', nomeCompleto: 'Quinta-feira' },
  { id: 4, nome: 'Sexta', nomeCompleto: 'Sexta-feira' },
  { id: 5, nome: 'Sábado', nomeCompleto: 'Sábado' },
  { id: 6, nome: 'Domingo', nomeCompleto: 'Domingo' },
];

export default function ScheduleManagementScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [diasDisponiveis, setDiasDisponiveis] = useState([]);
  const [horariosDisponiveis, setHorariosDisponiveis] = useState([]);
  const [diaSelecionado, setDiaSelecionado] = useState(null);

  // Modal de adicionar horário
  const [modalHorarioVisible, setModalHorarioVisible] = useState(false);
  const [horaInicio, setHoraInicio] = useState('');
  const [horaFim, setHoraFim] = useState('');
  const [duracao, setDuracao] = useState('60');
  const [capacidade, setCapacidade] = useState('4');
  const [editandoHorario, setEditandoHorario] = useState(null);

  // Extender tema para incluir cores adicionais
  const theme = {
    ...baseTheme,
    cardSecondary: isDarkMode ? '#3a3a3c' : '#f9f9f9',
    primaryDark: '#00a043',
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    success: isDarkMode ? '#32d74b' : '#34c759',
  };

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      await Promise.all([
        carregarDiasDisponiveis(),
        carregarHorarios(),
      ]);
    } catch (error) {
      console.error('Erro ao carregar dados:', error);
    } finally {
      setLoading(false);
    }
  };

  const carregarDiasDisponiveis = async () => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');
      const response = await fetch('http://192.168.1.114:8000/api/dias/', {
        headers: { 'Authorization': `Bearer ${token}` },
      });

      if (response.ok) {
        const data = await response.json();
        setDiasDisponiveis(data);
      }
    } catch (error) {
      console.error('Erro ao carregar dias:', error);
    }
  };

  const carregarHorarios = async () => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');
      const response = await fetch('http://192.168.1.114:8000/api/horarios/', {
        headers: { 'Authorization': `Bearer ${token}` },
      });

      if (response.ok) {
        const data = await response.json();
        setHorariosDisponiveis(data);
      }
    } catch (error) {
      console.error('Erro ao carregar horários:', error);
    }
  };

  const toggleDia = async (diaSemana) => {
    const diaExistente = diasDisponiveis.find(d => d.dia_semana === diaSemana);
    
    try {
      const token = await AsyncStorage.getItem('@accessToken');

      if (diaExistente) {
        // Atualizar status do dia
        const response = await fetch(
          `http://192.168.1.114:8000/api/dias/${diaExistente.id}/`,
          {
            method: 'PATCH',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ativo: !diaExistente.ativo }),
          }
        );

        if (response.ok) {
          await carregarDiasDisponiveis();
        }
      } else {
        // Criar novo dia
        const response = await fetch('http://192.168.1.114:8000/api/dias/', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            dia_semana: diaSemana,
            ativo: true,
          }),
        });

        if (response.ok) {
          await carregarDiasDisponiveis();
        }
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha ao atualizar dia');
      console.error('Erro:', error);
    }
  };

  const isDiaAtivo = (diaSemana) => {
    const dia = diasDisponiveis.find(d => d.dia_semana === diaSemana);
    return dia?.ativo || false;
  };

  const getDiaId = (diaSemana) => {
    const dia = diasDisponiveis.find(d => d.dia_semana === diaSemana);
    return dia?.id;
  };

  const abrirModalHorario = (dia) => {
    setDiaSelecionado(dia);
    setEditandoHorario(null);
    setHoraInicio('');
    setHoraFim('');
    setDuracao('60');
    setCapacidade('4');
    setModalHorarioVisible(true);
  };

  const abrirEdicaoHorario = (horario) => {
    setEditandoHorario(horario);
    setHoraInicio(horario.inicio.slice(0, 5));
    setHoraFim(horario.fim.slice(0, 5));
    setDuracao(horario.duracao_minutos.toString());
    setCapacidade(horario.capacidade_por_instrutora.toString());
    setModalHorarioVisible(true);
  };

  const formatarHora = (text) => {
    const cleaned = text.replace(/\D/g, '');
    const limited = cleaned.slice(0, 4);
    
    if (limited.length <= 2) return limited;
    return `${limited.slice(0, 2)}:${limited.slice(2)}`;
  };

  const salvarHorario = async () => {
    if (!horaInicio || !horaFim || !duracao || !capacidade) {
      Alert.alert('Erro', 'Preencha todos os campos');
      return;
    }

    // Validar formato de hora
    const regexHora = /^([0-1][0-9]|2[0-3]):([0-5][0-9])$/;
    if (!regexHora.test(horaInicio) || !regexHora.test(horaFim)) {
      Alert.alert('Erro', 'Formato de hora inválido (use HH:MM)');
      return;
    }

    try {
      const token = await AsyncStorage.getItem('@accessToken');
      const diaId = getDiaId(diaSelecionado);

      if (!diaId) {
        Alert.alert('Erro', 'Dia não disponível');
        return;
      }

      const body = {
        dia: diaId,
        inicio: horaInicio,
        fim: horaFim,
        duracao_minutos: parseInt(duracao),
        capacidade_por_instrutora: parseInt(capacidade),
      };

      let response;
      if (editandoHorario) {
        response = await fetch(
          `http://192.168.1.114:8000/api/horarios/${editandoHorario.id}/`,
          {
            method: 'PATCH',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
          }
        );
      } else {
        response = await fetch('http://192.168.1.114:8000/api/horarios/', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
      }

      if (response.ok) {
        await carregarHorarios();
        setModalHorarioVisible(false);
        Alert.alert('Sucesso! 🎉', 'Horário salvo com sucesso');
      } else {
        const error = await response.json();
        Alert.alert('Erro', error.message || 'Erro ao salvar horário');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha ao salvar horário');
      console.error('Erro:', error);
    }
  };

  const deletarHorario = async (horarioId) => {
    Alert.alert(
      'Confirmar exclusão',
      'Deseja realmente excluir este horário?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            try {
              const token = await AsyncStorage.getItem('@accessToken');
              const response = await fetch(
                `http://192.168.1.114:8000/api/horarios/${horarioId}/`,
                {
                  method: 'DELETE',
                  headers: { 'Authorization': `Bearer ${token}` },
                }
              );

              if (response.ok) {
                await carregarHorarios();
                Alert.alert('Sucesso', 'Horário excluído');
              }
            } catch (error) {
              Alert.alert('Erro', 'Falha ao excluir horário');
            }
          },
        },
      ]
    );
  };

  const getHorariosPorDia = (diaSemana) => {
    const diaId = getDiaId(diaSemana);
    if (!diaId) return [];
    return horariosDisponiveis.filter(h => h.dia === diaId);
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
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Horários de Funcionamento</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Instruções */}
        <View style={[styles.infoCard, { backgroundColor: theme.cardSecondary }]}>
          <Text style={[styles.infoTitle, { color: theme.text }]}>📅 Como configurar</Text>
          <Text style={[styles.infoText, { color: theme.textSecondary }]}>
            1. Ative os dias da semana que o estúdio funcionará{'\n'}
            2. Adicione os horários disponíveis para cada dia{'\n'}
            3. Defina a capacidade de alunos por instrutora
          </Text>
        </View>

        {/* Lista de Dias */}
        {DIAS_SEMANA.map((dia) => {
          const ativo = isDiaAtivo(dia.id);
          const horarios = getHorariosPorDia(dia.id);

          return (
            <View key={dia.id} style={styles.diaSection}>
              {/* Toggle do Dia */}
              <TouchableOpacity
                style={[
                  styles.diaCard,
                  { backgroundColor: theme.card, borderColor: theme.border },
                  ativo && { borderColor: theme.primary, borderWidth: 2 }
                ]}
                onPress={() => toggleDia(dia.id)}
              >
                <View style={styles.diaHeader}>
                  <View style={styles.diaInfo}>
                    <Text style={[styles.diaNome, { color: theme.text }]}>
                      {dia.nomeCompleto}
                    </Text>
                    <Text style={[styles.diaStatus, { color: theme.textSecondary }]}>
                      {ativo ? `${horarios.length} horário(s) disponível(is)` : 'Inativo'}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.toggle,
                      { backgroundColor: ativo ? theme.primary : theme.border }
                    ]}
                  >
                    <View
                      style={[
                        styles.toggleCircle,
                        ativo && styles.toggleCircleActive
                      ]}
                    />
                  </View>
                </View>
              </TouchableOpacity>

              {/* Horários do Dia */}
              {ativo && (
                <View style={styles.horariosContainer}>
                  {horarios.map((horario) => (
                    <View
                      key={horario.id}
                      style={[styles.horarioCard, { backgroundColor: theme.cardSecondary }]}
                    >
                      <View style={styles.horarioInfo}>
                        <Text style={[styles.horarioTime, { color: theme.text }]}>
                          🕐 {horario.horario_str}
                        </Text>
                        <Text style={[styles.horarioDetails, { color: theme.textSecondary }]}>
                          {horario.duracao_minutos} min • {horario.capacidade_por_instrutora} alunos/instrutora
                        </Text>
                      </View>
                      <View style={styles.horarioActions}>
                        <TouchableOpacity
                          style={[styles.actionButton, { backgroundColor: theme.primary }]}
                          onPress={() => abrirEdicaoHorario(horario)}
                        >
                          <Text style={styles.actionButtonText}>✎</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.actionButton, { backgroundColor: theme.danger }]}
                          onPress={() => deletarHorario(horario.id)}
                        >
                          <Text style={styles.actionButtonText}>🗑</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}

                  {/* Botão Adicionar Horário */}
                  <TouchableOpacity
                    style={[styles.addButton, { borderColor: theme.primary }]}
                    onPress={() => abrirModalHorario(dia.id)}
                  >
                    <Text style={[styles.addButtonText, { color: theme.primary }]}>
                      + Adicionar Horário
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      {/* Modal de Adicionar/Editar Horário */}
      <Modal
        visible={modalHorarioVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalHorarioVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              {editandoHorario ? 'Editar Horário' : 'Novo Horário'}
            </Text>

            {/* Hora Início */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                Hora Início (HH:MM)
              </Text>
              <TextInput
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
                placeholder="09:00"
                placeholderTextColor={theme.textSecondary}
                value={horaInicio}
                onChangeText={(text) => setHoraInicio(formatarHora(text))}
                keyboardType="numeric"
                maxLength={5}
              />
            </View>

            {/* Hora Fim */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                Hora Fim (HH:MM)
              </Text>
              <TextInput
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
                placeholder="10:00"
                placeholderTextColor={theme.textSecondary}
                value={horaFim}
                onChangeText={(text) => setHoraFim(formatarHora(text))}
                keyboardType="numeric"
                maxLength={5}
              />
            </View>

            {/* Duração */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                Duração (minutos)
              </Text>
              <TextInput
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
                placeholder="60"
                placeholderTextColor={theme.textSecondary}
                value={duracao}
                onChangeText={setDuracao}
                keyboardType="numeric"
              />
            </View>

            {/* Capacidade */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                Alunos por Instrutora
              </Text>
              <TextInput
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
                placeholder="4"
                placeholderTextColor={theme.textSecondary}
                value={capacidade}
                onChangeText={setCapacidade}
                keyboardType="numeric"
              />
            </View>

            {/* Botões */}
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: theme.border }]}
                onPress={() => setModalHorarioVisible(false)}
              >
                <Text style={[styles.modalButtonText, { color: theme.text }]}>
                  Cancelar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: theme.primary }]}
                onPress={salvarHorario}
              >
                <Text style={[styles.modalButtonText, { color: '#fff' }]}>
                  Salvar
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },

  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'center',
    marginRight: 44,
  },

  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },

  infoCard: {
    padding: 16,
    borderRadius: 12,
    marginBottom: 24,
  },

  infoTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },

  infoText: {
    fontSize: 14,
    lineHeight: 20,
  },

  diaSection: {
    marginBottom: 16,
  },

  diaCard: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },

  diaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  diaInfo: {
    flex: 1,
  },

  diaNome: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  diaStatus: {
    fontSize: 13,
  },

  toggle: {
    width: 52,
    height: 30,
    borderRadius: 15,
    padding: 2,
    justifyContent: 'center',
  },

  toggleCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#fff',
  },

  toggleCircleActive: {
    alignSelf: 'flex-end',
  },

  horariosContainer: {
    marginTop: 12,
    marginLeft: 16,
  },

  horarioCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },

  horarioInfo: {
    flex: 1,
  },

  horarioTime: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
  },

  horarioDetails: {
    fontSize: 13,
  },

  horarioActions: {
    flexDirection: 'row',
    gap: 8,
  },

  actionButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },

  actionButtonText: {
    color: '#fff',
    fontSize: 16,
  },

  addButton: {
    padding: 14,
    borderRadius: 8,
    borderWidth: 2,
    borderStyle: 'dashed',
    alignItems: 'center',
    marginTop: 8,
  },

  addButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },

  modalContent: {
    borderRadius: 16,
    padding: 24,
  },

  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 20,
    textAlign: 'center',
  },

  inputGroup: {
    marginBottom: 16,
  },

  inputLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },

  input: {
    height: 48,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 16,
  },

  modalButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },

  modalButton: {
    flex: 1,
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },
});