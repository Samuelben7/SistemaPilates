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
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';

// Chaves do AsyncStorage
const CACHE_KEYS = {
  INSTRUTORAS: '@cache_instrutoras',
  ATRIBUICOES: '@cache_atribuicoes',
  LAST_UPDATE: '@cache_instrutoras_lastUpdate',
};

export default function ListarInstrutorasScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();
  const [instrutoras, setInstrutoras] = useState([]);
  const [atribuicoes, setAtribuicoes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Extender cores para incluir danger e info
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    info: isDarkMode ? '#0a84ff' : '#007aff',
  };

  useEffect(() => {
    loadInstrutoras();
  }, []);

  // Recarregar dados quando a tela ganha foco (volta da tela de atribuicao)
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      checkForUpdates();
    });
    return unsubscribe;
  }, [navigation]);

  // Verificar se precisa atualizar (chamado no focus)
  const checkForUpdates = async () => {
    try {
      const needsUpdate = await AsyncStorage.getItem('@cache_needs_update');
      if (needsUpdate === 'true') {
        await AsyncStorage.removeItem('@cache_needs_update');
        setRefreshing(true);
        await fetchFromAPI(true);
      }
    } catch (error) {
      console.error('Erro ao verificar atualizações:', error);
    }
  };

  // Carregar do cache primeiro, depois da API se necessário
  const loadInstrutoras = async () => {
    try {
      // Tentar carregar do cache primeiro
      const cachedInstrutoras = await AsyncStorage.getItem(CACHE_KEYS.INSTRUTORAS);
      const cachedAtribuicoes = await AsyncStorage.getItem(CACHE_KEYS.ATRIBUICOES);

      if (cachedInstrutoras && cachedAtribuicoes) {
        const instData = JSON.parse(cachedInstrutoras);
        const atribData = JSON.parse(cachedAtribuicoes);
        setInstrutoras(instData);
        setAtribuicoes(atribData);
        setLoading(false);

        // Verificar se precisa atualizar
        const needsUpdate = await AsyncStorage.getItem('@cache_needs_update');
        if (needsUpdate !== 'true') {
          setRefreshing(false);
          return;
        }
      }

      // Buscar da API
      await fetchFromAPI(!cachedInstrutoras);
    } catch (error) {
      console.error('Erro ao carregar instrutoras:', error);
      Alert.alert('Erro', 'Falha ao carregar dados');
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Buscar dados da API e salvar no cache
  const fetchFromAPI = async (showLoading = true) => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');

      // Buscar instrutoras e atribuições em paralelo
      const [instrutorasRes, atribuicoesRes] = await Promise.all([
        fetch('http://192.168.1.114:8000/api/instrutoras/', {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }),
        fetch('http://192.168.1.114:8000/api/atribuicoes_instrutoras/', {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }),
      ]);

      if (instrutorasRes.ok) {
        const instrutorasData = await instrutorasRes.json();
        const atribuicoesData = atribuicoesRes.ok ? await atribuicoesRes.json() : [];

        // Salvar no cache
        await AsyncStorage.multiSet([
          [CACHE_KEYS.INSTRUTORAS, JSON.stringify(instrutorasData)],
          [CACHE_KEYS.ATRIBUICOES, JSON.stringify(atribuicoesData)],
          [CACHE_KEYS.LAST_UPDATE, new Date().toISOString()],
        ]);
        await AsyncStorage.removeItem('@cache_needs_update');

        setInstrutoras(instrutorasData);
        setAtribuicoes(atribuicoesData);
      } else {
        Alert.alert('Erro', 'Não foi possível carregar as instrutoras');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão com o servidor');
      console.error('Erro ao carregar instrutoras:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchFromAPI(false); // Forçar busca da API no pull-to-refresh
  };

  const handleRemoveInstrutora = (instrutora) => {
    Alert.alert(
      'Remover Instrutora',
      `Tem certeza que deseja remover ${instrutora.first_name || instrutora.email} do estúdio?`,
      [
        {
          text: 'Cancelar',
          style: 'cancel',
        },
        {
          text: 'Remover',
          style: 'destructive',
          onPress: () => confirmRemoveInstrutora(instrutora.id),
        },
      ]
    );
  };

  const confirmRemoveInstrutora = async (instrutoraId) => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');

      const response = await fetch(
        `http://192.168.1.114:8000/api/instrutoras/${instrutoraId}/`,
        {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }
      );

      if (response.ok) {
        // Atualizar estado local
        const updatedInstrutoras = instrutoras.filter((i) => i.id !== instrutoraId);
        const updatedAtribuicoes = atribuicoes.filter((a) => a.instrutora !== instrutoraId);

        setInstrutoras(updatedInstrutoras);
        setAtribuicoes(updatedAtribuicoes);

        // Atualizar cache
        await AsyncStorage.multiSet([
          [CACHE_KEYS.INSTRUTORAS, JSON.stringify(updatedInstrutoras)],
          [CACHE_KEYS.ATRIBUICOES, JSON.stringify(updatedAtribuicoes)],
        ]);

        Alert.alert('Sucesso!', 'Instrutora removida com sucesso');
      } else {
        Alert.alert('Erro', 'Não foi possível remover a instrutora');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão com o servidor');
      console.error('Erro ao remover instrutora:', error);
    }
  };

  const formatCPF = (cpf) => {
    if (!cpf) return 'N/A';
    const cleaned = cpf.replace(/\D/g, '');
    if (cleaned.length !== 11) return cpf;
    return `${cleaned.slice(0, 3)}.${cleaned.slice(3, 6)}.${cleaned.slice(6, 9)}-${cleaned.slice(9)}`;
  };

  // Calcular total de horários de uma instrutora baseado nas atribuições
  const getTotalHorarios = (instrutoraId) => {
    return atribuicoes.filter(a => a.instrutora === instrutoraId).length;
  };

  const renderInstrutora = (instrutora) => {
    const nomeCompleto = `${instrutora.first_name || ''} ${instrutora.last_name || ''}`.trim();
    const nome = nomeCompleto || instrutora.email;
    const iniciais = nomeCompleto
      ? nomeCompleto.split(' ').map(n => n.charAt(0)).join('').slice(0, 2).toUpperCase()
      : instrutora.email.charAt(0).toUpperCase();

    // Calcular estatísticas a partir das atribuições locais (dados reais)
    const totalHorarios = getTotalHorarios(instrutora.id);
    const totalAlunos = instrutora.total_alunos || 0;

    return (
      <View
        key={instrutora.id}
        style={[styles.card, { backgroundColor: theme.card }]}
      >
        {/* Área clicável principal */}
        <TouchableOpacity
          style={styles.cardContent}
          onPress={() => navigation.navigate('AtribuicaoInstrutoraScreen', {
            instrutoraId: instrutora.id,
          })}
          activeOpacity={0.7}
        >
          {/* Avatar */}
          {instrutora.foto_perfil_url ? (
            <Image
              source={{ uri: instrutora.foto_perfil_url }}
              style={styles.avatar}
              onError={() => {
                const updated = instrutoras.map(i =>
                  i.id === instrutora.id ? { ...i, foto_perfil_url: null } : i
                );
                setInstrutoras(updated);
              }}
            />
          ) : (
            <View style={[styles.avatarPlaceholder, { backgroundColor: theme.primary }]}>
              <Text style={styles.avatarText}>{iniciais}</Text>
            </View>
          )}

          {/* Informações */}
          <View style={styles.infoContainer}>
            <Text style={[styles.nome, { color: theme.text }]}>
              {nome}
            </Text>
            <Text style={[styles.email, { color: theme.textSecondary }]}>
              📧 {instrutora.email}
            </Text>
            <Text style={[styles.cpf, { color: theme.textSecondary }]}>
              🆔 {formatCPF(instrutora.cpf_cnpj)}
            </Text>

            {/* Estatísticas em linha */}
            {(totalHorarios > 0 || totalAlunos > 0) && (
              <View style={styles.statsRow}>
                {totalHorarios > 0 && (
                  <View style={[styles.statPill, { backgroundColor: theme.info + '20' }]}>
                    <Text style={[styles.statPillText, { color: theme.info }]}>
                      🕐 {totalHorarios} {totalHorarios === 1 ? 'horário' : 'horários'}
                    </Text>
                  </View>
                )}
                {totalAlunos > 0 && (
                  <View style={[styles.statPill, { backgroundColor: theme.primary + '20' }]}>
                    <Text style={[styles.statPillText, { color: theme.primary }]}>
                      👥 {totalAlunos} {totalAlunos === 1 ? 'aluno' : 'alunos'}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </TouchableOpacity>

        {/* Botões de ação */}
        <View style={styles.actionsContainer}>
          {/* Botão Atribuir Horários */}
          <TouchableOpacity
            style={[styles.actionButton, { backgroundColor: theme.info + '20' }]}
            onPress={() => navigation.navigate('AtribuicaoInstrutoraScreen', {
              instrutoraId: instrutora.id,
            })}
            activeOpacity={0.7}
          >
            <Text style={[styles.actionButtonText, { color: theme.info }]}>
              ⚙️
            </Text>
          </TouchableOpacity>

          {/* Botão Remover */}
          <TouchableOpacity
            style={[styles.actionButton, { backgroundColor: theme.danger + '20' }]}
            onPress={() => handleRemoveInstrutora(instrutora)}
            activeOpacity={0.7}
          >
            <Text style={[styles.actionButtonText, { color: theme.danger }]}>
              🗑️
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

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
          Instrutoras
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

      {/* Conteúdo */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
            Carregando instrutoras...
          </Text>
        </View>
      ) : (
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
          {/* Contador */}
          <View style={[styles.counterCard, { backgroundColor: theme.card }]}>
            <Text style={[styles.counterNumber, { color: theme.primary }]}>
              {instrutoras.length}
            </Text>
            <Text style={[styles.counterLabel, { color: theme.textSecondary }]}>
              {instrutoras.length === 1 ? 'Instrutora cadastrada' : 'Instrutoras cadastradas'}
            </Text>
          </View>

          {/* Dica de uso */}
          {instrutoras.length > 0 && (
            <View style={[styles.tipCard, { backgroundColor: theme.info + '15' }]}>
              <Text style={[styles.tipText, { color: theme.info }]}>
                💡 Toque em uma instrutora para atribuir horários
              </Text>
            </View>
          )}

          {/* Lista de Instrutoras */}
          {instrutoras.length > 0 ? (
            instrutoras.map((instrutora) => renderInstrutora(instrutora))
          ) : (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyIcon}>👩‍🏫</Text>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                Nenhuma instrutora cadastrada
              </Text>
              <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
                Adicione instrutoras para gerenciar o estúdio
              </Text>
              <TouchableOpacity
                style={[styles.addButton, { backgroundColor: theme.primary }]}
                onPress={() => navigation.navigate('AdicionarInstrutoraScreen')}
              >
                <Text style={styles.addButtonText}>
                  ➕ Adicionar Instrutora
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Botão Adicionar (quando há instrutoras) */}
          {instrutoras.length > 0 && (
            <TouchableOpacity
              style={[styles.floatingAddButton, { backgroundColor: theme.primary }]}
              onPress={() => navigation.navigate('AdicionarInstrutoraScreen')}
            >
              <Text style={styles.floatingAddButtonText}>
                ➕ Adicionar Instrutora
              </Text>
            </TouchableOpacity>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
      )}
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

  scrollContent: {
    padding: 20,
  },

  counterCard: {
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },

  counterNumber: {
    fontSize: 48,
    fontWeight: 'bold',
  },

  counterLabel: {
    fontSize: 16,
    marginTop: 4,
  },

  tipCard: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },

  tipText: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },

  card: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },

  cardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },

  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },

  avatarPlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarText: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#fff',
  },

  infoContainer: {
    flex: 1,
    marginLeft: 16,
  },

  nome: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  email: {
    fontSize: 14,
    marginBottom: 2,
  },

  cpf: {
    fontSize: 14,
    marginBottom: 8,
  },

  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  statPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },

  statPillText: {
    fontSize: 12,
    fontWeight: '600',
  },

  actionsContainer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },

  actionButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },

  actionButtonText: {
    fontSize: 20,
  },

  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },

  emptyIcon: {
    fontSize: 80,
    marginBottom: 20,
  },

  emptyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 8,
  },

  emptySubtitle: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 30,
  },

  addButton: {
    paddingHorizontal: 32,
    paddingVertical: 16,
    borderRadius: 12,
  },

  addButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  floatingAddButton: {
    marginTop: 20,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },

  floatingAddButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
});