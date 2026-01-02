import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Image,
  RefreshControl,
  Modal,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';

export default function AtribuicaoInstrutoraScreen({ route, navigation }) {
  const { instrutoraId } = route.params;
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();

  const [instrutora, setInstrutora] = useState(null);
  const [diasDisponiveis, setDiasDisponiveis] = useState([]);
  const [horariosDisponiveis, setHorariosDisponiveis] = useState([]);
  const [atribuicoesExistentes, setAtribuicoesExistentes] = useState([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [selectedDia, setSelectedDia] = useState(null);
  const [horariosParaAtribuir, setHorariosParaAtribuir] = useState([]);

  // Extender tema para incluir cores adicionais
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    warning: '#ff9500',
    success: '#34c759',
  };

  const API_URL = 'http://192.168.1.114:8000/api';

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');

      // Carregar dados da instrutora
      const instrutoraRes = await fetch(`${API_URL}/instrutoras/${instrutoraId}/`, {
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (!instrutoraRes.ok) {
        throw new Error('Erro ao carregar instrutora');
      }

      const instrutoraData = await instrutoraRes.json();
      setInstrutora(instrutoraData);

      // Carregar dias disponíveis do estúdio (CORRIGIDO: dias_disponiveis com underscore)
      const diasRes = await fetch(`${API_URL}/dias_disponiveis/`, {
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (!diasRes.ok) {
        console.error('Erro ao carregar dias:', diasRes.status);
        throw new Error('Erro ao carregar dias disponíveis');
      }

      const diasData = await diasRes.json();
      setDiasDisponiveis(diasData);

      // Carregar horários disponíveis (CORRIGIDO: horarios_disponiveis com underscore)
      const horariosRes = await fetch(`${API_URL}/horarios_disponiveis/`, {
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (!horariosRes.ok) {
        console.error('Erro ao carregar horários:', horariosRes.status);
        throw new Error('Erro ao carregar horários disponíveis');
      }

      const horariosData = await horariosRes.json();
      setHorariosDisponiveis(horariosData);

      // Carregar atribuições existentes da instrutora (CORRIGIDO: atribuicoes_instrutoras com underscore)
      const atribuicoesRes = await fetch(`${API_URL}/atribuicoes_instrutoras/?instrutora=${instrutoraId}`, {
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (atribuicoesRes.ok) {
        const atribuicoesData = await atribuicoesRes.json();
        setAtribuicoesExistentes(atribuicoesData);
      } else {
        setAtribuicoesExistentes([]);
      }

    } catch (error) {
      Alert.alert('Erro', error.message || 'Falha ao carregar dados');
      console.error('Erro completo:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const openModalParaDia = (dia) => {
    // Filtrar horários deste dia
    const horariosDoDia = horariosDisponiveis.filter(h => h.dia === dia.id);

    // Verificar quais já estão atribuídos A ESTA INSTRUTORA
    const horariosComStatus = horariosDoDia.map(horario => {
      const jaAtribuido = atribuicoesExistentes.some(
        atrib => atrib.horario === horario.id && atrib.instrutora === instrutoraId
      );
      return { ...horario, jaAtribuido };
    });

    setSelectedDia(dia);
    setHorariosParaAtribuir(horariosComStatus);
    setModalVisible(true);
  };

  const handleAtribuirHorario = async (horario) => {
    if (horario.jaAtribuido) {
      // Remover atribuição
      Alert.alert(
        'Remover Horário',
        `Deseja remover este horário da agenda?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Remover',
            style: 'destructive',
            onPress: () => removerAtribuicao(horario),
          },
        ]
      );
    } else {
      // Adicionar atribuição
      try {
        const token = await AsyncStorage.getItem('@accessToken');

        const response = await fetch(`${API_URL}/atribuicoes_instrutoras/`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            instrutora: instrutoraId,
            horario: horario.id,
          }),
        });

        if (response.ok) {
          // Marcar cache como desatualizado para a tela de listagem
          await AsyncStorage.setItem('@cache_needs_update', 'true');
          Alert.alert('Sucesso!', 'Horário atribuído com sucesso');
          loadData();
          setModalVisible(false);
        } else {
          const error = await response.json();
          Alert.alert('Erro', error.detail || 'Não foi possível atribuir o horário');
        }
      } catch (error) {
        Alert.alert('Erro', 'Falha de conexão');
        console.error(error);
      }
    }
  };

  const removerAtribuicao = async (horario) => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');

      // Encontrar a atribuição DESTA INSTRUTORA
      const atribuicao = atribuicoesExistentes.find(
        atrib => atrib.horario === horario.id && atrib.instrutora === instrutoraId
      );

      if (!atribuicao) return;

      const response = await fetch(
        `${API_URL}/atribuicoes_instrutoras/${atribuicao.id}/`,
        {
          method: 'DELETE',
          headers: { 
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }
      );

      if (response.ok) {
        // Marcar cache como desatualizado para a tela de listagem
        await AsyncStorage.setItem('@cache_needs_update', 'true');
        Alert.alert('Sucesso!', 'Horário removido da agenda');
        loadData();
        setModalVisible(false);
      } else {
        Alert.alert('Erro', 'Não foi possível remover o horário');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão');
      console.error(error);
    }
  };

  const getDiaAtribuicoes = (diaId) => {
    const horariosDoDia = horariosDisponiveis.filter(h => h.dia === diaId);
    const atribuidosNoDia = horariosDoDia.filter(h =>
      atribuicoesExistentes.some(atrib => atrib.horario === h.id && atrib.instrutora === instrutoraId)
    );
    return {
      total: horariosDoDia.length,
      atribuidos: atribuidosNoDia.length,
    };
  };

  const renderDiaCard = (dia) => {
    const { total, atribuidos } = getDiaAtribuicoes(dia.id);
    const percentual = total > 0 ? (atribuidos / total) * 100 : 0;

    return (
      <TouchableOpacity
        key={dia.id}
        style={[styles.diaCard, { backgroundColor: theme.card }]}
        onPress={() => openModalParaDia(dia)}
        activeOpacity={0.7}
      >
        <View style={styles.diaHeader}>
          <View>
            <Text style={[styles.diaNome, { color: theme.text }]}>
              {dia.dia_nome}
            </Text>
            <Text style={[styles.diaStatus, { color: theme.textSecondary }]}>
              {atribuidos} de {total} horários atribuídos
            </Text>
          </View>
          
          {atribuidos > 0 && (
            <View style={[styles.badge, { backgroundColor: theme.success + '20' }]}>
              <Text style={[styles.badgeText, { color: theme.success }]}>
                ✓ {atribuidos}
              </Text>
            </View>
          )}
        </View>

        {/* Barra de progresso */}
        {total > 0 && (
          <View style={[styles.progressBar, { backgroundColor: theme.border }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${percentual}%`,
                  backgroundColor: percentual === 100 ? theme.success : theme.primary,
                },
              ]}
            />
          </View>
        )}

        <TouchableOpacity style={styles.configButton}>
          <Text style={[styles.configButtonText, { color: theme.primary }]}>
            ⚙️ Configurar
          </Text>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  const renderHorarioItem = (horario) => {
    return (
      <TouchableOpacity
        key={horario.id}
        style={[
          styles.horarioItem,
          {
            backgroundColor: horario.jaAtribuido ? theme.success + '15' : theme.card,
            borderColor: horario.jaAtribuido ? theme.success : theme.border,
          },
        ]}
        onPress={() => handleAtribuirHorario(horario)}
        activeOpacity={0.7}
      >
        <View style={styles.horarioInfo}>
          <Text style={[styles.horarioTime, { color: theme.text }]}>
            🕐 {horario.horario_str}
          </Text>
          <Text style={[styles.horarioDuracao, { color: theme.textSecondary }]}>
            {horario.duracao_minutos} minutos • {horario.capacidade_por_instrutora} alunos
          </Text>
        </View>

        <View
          style={[
            styles.checkButton,
            {
              backgroundColor: horario.jaAtribuido ? theme.success : theme.border,
            },
          ]}
        >
          <Text style={styles.checkIcon}>
            {horario.jaAtribuido ? '✓' : ''}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <StatusBar style={isDarkMode ? 'light' : 'dark'} />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
            Carregando agenda...
          </Text>
        </View>
      </View>
    );
  }

  if (!instrutora) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <Text style={[styles.errorText, { color: theme.danger }]}>
          Erro ao carregar instrutora
        </Text>
      </View>
    );
  }

  const nomeCompleto = `${instrutora.first_name || ''} ${instrutora.last_name || ''}`.trim();
  const iniciais = nomeCompleto
    ? nomeCompleto.split(' ').map(n => n.charAt(0)).join('').slice(0, 2).toUpperCase()
    : instrutora.email.charAt(0).toUpperCase();

  const totalHorariosAtribuidos = atribuicoesExistentes.length;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>
          Atribuir Horários
        </Text>
        <TouchableOpacity
          style={styles.themeButton}
          onPress={toggleTheme}
        >
          <Text style={{ fontSize: 20 }}>
            {isDarkMode ? '☀️' : '🌙'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.primary}
          />
        }
      >
        {/* Card da Instrutora */}
        <View style={[styles.instrutoraCard, { backgroundColor: theme.card }]}>
          <View style={styles.instrutoraHeader}>
            {instrutora.foto_perfil_url ? (
              <Image
                source={{ uri: instrutora.foto_perfil_url }}
                style={styles.instrutoraAvatar}
              />
            ) : (
              <View style={[styles.avatarPlaceholder, { backgroundColor: theme.primary }]}>
                <Text style={styles.avatarText}>{iniciais}</Text>
              </View>
            )}

            <View style={styles.instrutoraInfo}>
              <Text style={[styles.instruторaNome, { color: theme.text }]}>
                {nomeCompleto || instrutora.email}
              </Text>
              <Text style={[styles.instrutoraEmail, { color: theme.textSecondary }]}>
                📧 {instrutora.email}
              </Text>
            </View>
          </View>

          {/* Estatísticas */}
          <View style={styles.statsContainer}>
            <View style={[styles.statBox, { backgroundColor: theme.background }]}>
              <Text style={[styles.statNumber, { color: theme.primary }]}>
                {totalHorariosAtribuidos}
              </Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                Horários
              </Text>
            </View>

            <View style={[styles.statBox, { backgroundColor: theme.background }]}>
              <Text style={[styles.statNumber, { color: theme.success }]}>
                {diasDisponiveis.filter(d => getDiaAtribuicoes(d.id).atribuidos > 0).length}
              </Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                Dias ativos
              </Text>
            </View>

            <View style={[styles.statBox, { backgroundColor: theme.background }]}>
              <Text style={[styles.statNumber, { color: theme.warning }]}>
                {horariosDisponiveis.length - totalHorariosAtribuidos}
              </Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                Disponíveis
              </Text>
            </View>
          </View>
        </View>

        {/* Título da Seção */}
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          📅 Dias da Semana
        </Text>

        {/* Lista de Dias */}
        {diasDisponiveis.length > 0 ? (
          diasDisponiveis
            .filter(dia => dia.ativo)
            .map((dia) => renderDiaCard(dia))
        ) : (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>📅</Text>
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              Nenhum dia disponível configurado
            </Text>
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Modal de Horários */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
            {/* Header do Modal */}
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                {selectedDia?.dia_nome}
              </Text>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                style={styles.modalCloseButton}
              >
                <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>
                  ✕
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
              Selecione os horários para atribuir
            </Text>

            {/* Lista de Horários */}
            <ScrollView style={styles.modalScroll}>
              {horariosParaAtribuir.length > 0 ? (
                horariosParaAtribuir.map((horario) => renderHorarioItem(horario))
              ) : (
                <View style={styles.emptyContainer}>
                  <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                    Nenhum horário cadastrado para este dia
                  </Text>
                </View>
              )}
            </ScrollView>

            {/* Botão Fechar */}
            <TouchableOpacity
              style={[styles.modalButton, { backgroundColor: theme.primary }]}
              onPress={() => setModalVisible(false)}
            >
              <Text style={styles.modalButtonText}>Concluir</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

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

  themeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },

  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },

  errorText: {
    textAlign: 'center',
    marginTop: 20,
    fontSize: 16,
  },

  scrollContent: {
    padding: 20,
  },

  instrutoraCard: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },

  instrutoraHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },

  instrutoraAvatar: {
    width: 70,
    height: 70,
    borderRadius: 35,
  },

  avatarPlaceholder: {
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },

  instrutoraInfo: {
    flex: 1,
    marginLeft: 16,
  },

  instruторaNome: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  instrutoraEmail: {
    fontSize: 14,
  },

  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  statBox: {
    flex: 1,
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginHorizontal: 4,
  },

  statNumber: {
    fontSize: 28,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  statLabel: {
    fontSize: 12,
  },

  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 16,
  },

  diaCard: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },

  diaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },

  diaNome: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  diaStatus: {
    fontSize: 14,
  },

  badge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },

  badgeText: {
    fontSize: 14,
    fontWeight: '700',
  },

  progressBar: {
    height: 6,
    borderRadius: 3,
    marginBottom: 12,
    overflow: 'hidden',
  },

  progressFill: {
    height: '100%',
    borderRadius: 3,
  },

  configButton: {
    alignItems: 'center',
    paddingVertical: 8,
  },

  configButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },

  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },

  emptyIcon: {
    fontSize: 60,
    marginBottom: 12,
  },

  emptyText: {
    fontSize: 16,
    textAlign: 'center',
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },

  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    maxHeight: '80%',
  },

  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },

  modalTitle: {
    fontSize: 24,
    fontWeight: 'bold',
  },

  modalCloseButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalCloseText: {
    fontSize: 24,
  },

  modalSubtitle: {
    fontSize: 14,
    marginBottom: 20,
  },

  modalScroll: {
    maxHeight: 400,
  },

  horarioItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 2,
  },

  horarioInfo: {
    flex: 1,
  },

  horarioTime: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },

  horarioDuracao: {
    fontSize: 14,
  },

  checkButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  checkIcon: {
    fontSize: 18,
    color: '#fff',
    fontWeight: 'bold',
  },

  modalButton: {
    marginTop: 16,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },

  modalButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
});