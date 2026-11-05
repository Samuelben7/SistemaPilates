import React, { useState, useEffect, useCallback } from 'react';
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
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import Avatar from '../components/Avatar';
import { fetchList, deleteResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';
import { databaseService, syncService } from '../services/database';

export default function ListarInstrutorasScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();
  const [instrutoras, setInstrutoras] = useState([]);
  const [atribuicoes, setAtribuicoes] = useState([]);
  const [alunosPorInstrutora, setAlunosPorInstrutora] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isOwner, setIsOwner] = useState(false); // RBAC: só a dona adiciona/remove instrutoras
  const [isInstrutora, setIsInstrutora] = useState(false);
  const [currentUserId, setCurrentUserId] = useState(null);

  const CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 horas (1x por dia)
  const CACHE_KEY = '@instrutoras_last_fetch';
  const SYNC_FLAG_KEY = '@instrutoras_needs_sync'; // Flag para eventos

  // Extender cores para incluir danger, info, success e purple
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    info: isDarkMode ? '#0a84ff' : '#007aff', // Azul para botões
    purple: isDarkMode ? '#bf5af2' : '#af52de', // Roxo para horários
    success: isDarkMode ? '#32d74b' : '#34c759', // Verde para alunos
  };

  // Carrega dados ao abrir a tela
  useFocusEffect(
    useCallback(() => {
      loadInstrutoras();
      AsyncStorage.multiGet(['@userTipo', '@userId']).then((kv) => {
        const map = Object.fromEntries(kv);
        setIsOwner(map['@userTipo'] === 'estudio');
        setIsInstrutora(map['@userTipo'] === 'instrutora');
        setCurrentUserId(map['@userId'] || null);
      });
    }, [])
  );

  // Cache local desativado — sempre busca fresco da API (Redis alivia o servidor).
  const loadInstrutoras = async () => {
    try {
      setLoading(true);
      await loadLocalData();
    } catch (error) {
      console.error('❌ Erro ao carregar:', error);
    } finally {
      setLoading(false);
    }
  };

  // Busca instrutoras + atribuições direto da API (sem SQLite local), escopado por estúdio.
  const loadLocalData = async () => {
    const eid = await AsyncStorage.getItem('@estudioId');
    const params = eid ? { estudio_id: eid } : null;
    const [instrutorasRes, atribuicoesRes] = await Promise.all([
      fetchList(API_ENDPOINTS.INSTRUTORAS.BASE, params),
      fetchList(API_ENDPOINTS.ATRIBUICOES.BASE, params),
    ]);

    const todas = instrutorasRes.success ? (instrutorasRes.data || []) : [];
    const atribuicoesData = atribuicoesRes.success ? (atribuicoesRes.data || []) : [];
    const userId = await AsyncStorage.getItem('@userId');
    const tipo = await AsyncStorage.getItem('@userTipo');
    // Instrutora só vê a própria linha; dona vê todas.
    const instrutorasData = tipo === 'instrutora'
      ? todas.filter((i) => String(i.id) === String(userId))
      : todas;

    setInstrutoras(instrutorasData);
    setAtribuicoes(
      tipo === 'instrutora'
        ? atribuicoesData.filter((a) => String(a.instrutora_id) === String(userId))
        : atribuicoesData
    );

    // Alunos ÚNICOS por instrutora — vem pronto do backend (COUNT DISTINCT).
    const alunosCount = {};
    for (const inst of instrutorasData) {
      alunosCount[inst.id] = inst.total_alunos || 0;
    }
    setAlunosPorInstrutora(alunosCount);

    console.log(`✅ ${instrutorasData.length} instrutoras carregadas da API`);
  };

  // Sincroniza com API e salva no banco local
  const syncFromAPI = async () => {
    try {
      // Sincronizar instrutoras e atribuições
      await syncService.syncInstrutoras();
      await syncService.syncAtribuicoes();

      // Atualizar timestamp no AsyncStorage
      await AsyncStorage.setItem(CACHE_KEY, Date.now().toString());
      console.log('⏰ Timestamp atualizado no cache');

      // Recarregar dados locais
      await loadLocalData();
      setLoading(false);

      console.log('✅ Sincronização completa');
    } catch (error) {
      console.error('❌ Erro ao sincronizar:', error);
      setLoading(false);
    }
  };

  // Pull-to-refresh: força sincronização manual
  const onRefresh = async () => {
    setRefreshing(true);
    await AsyncStorage.removeItem(CACHE_KEY); // Força atualização
    console.log('🔄 Pull-to-refresh: forçando sincronização...');
    await syncFromAPI();
    setRefreshing(false);
  };

  /**
   * DEPRECATED - mantido para compatibilidade
   */
  const fetchFromAPI = async () => {
    try {
      console.log('🔄 Sincronizando instrutoras com API...');

      const eid = await AsyncStorage.getItem('@estudioId');
      const params = eid ? { estudio_id: eid } : null;
      const [instrutorasResult, atribuicoesResult] = await Promise.all([
        fetchList(API_ENDPOINTS.INSTRUTORAS.BASE, params),
        fetchList(API_ENDPOINTS.ATRIBUICOES.BASE, params),
      ]);

      if (instrutorasResult.success) {
        const instrutorasData = instrutorasResult.data;
        const atribuicoesData = atribuicoesResult.success ? atribuicoesResult.data : [];

        // Salvar no banco local (SQLite)
        await syncService.syncInstrutoras();
        await syncService.syncAtribuicoes();

        setInstrutoras(instrutorasData);
        setAtribuicoes(atribuicoesData);

        console.log('✅ Instrutoras sincronizadas');
      } else {
        Alert.alert('Erro', instrutorasResult.error || 'Não foi possível carregar as instrutoras');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão com o servidor');
      console.error('❌ Erro ao sincronizar instrutoras:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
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
      const endpoint = API_ENDPOINTS.INSTRUTORAS.DETAIL(instrutoraId);
      const result = await deleteResource(endpoint);

      if (result.success) {
        // Deletar do SQLite
        await databaseService.delete('usuarios', 'id = ?', [instrutoraId]);
        console.log(`✅ Instrutora ${instrutoraId} removida do banco local`);

        // Recarregar dados locais
        await loadLocalData();

        Alert.alert('Sucesso!', 'Instrutora removida com sucesso');
      } else {
        Alert.alert('Erro', result.error || 'Não foi possível remover a instrutora');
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
    return atribuicoes.filter(a => a.instrutora_id === instrutoraId).length;
  };

  const renderInstrutora = (instrutora) => {
    const nomeCompleto = `${instrutora.first_name || ''} ${instrutora.last_name || ''}`.trim();
    const nome = nomeCompleto || instrutora.email;
    const iniciais = nomeCompleto
      ? nomeCompleto.split(' ').map(n => n.charAt(0)).join('').slice(0, 2).toUpperCase()
      : instrutora.email.charAt(0).toUpperCase();

    // Calcular estatísticas a partir dos dados locais (SQLite)
    const totalHorarios = getTotalHorarios(instrutora.id);
    const totalAlunos = alunosPorInstrutora[instrutora.id] || 0;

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
          <Avatar
            foto={instrutora.foto_perfil_url || instrutora.foto_perfil}
            nome={nomeCompleto || instrutora.email}
            size={60}
            color={theme.primary}
          />

          {/* Informações */}
          <View style={styles.infoContainer}>
            <Text style={[styles.nome, { color: theme.text }]}>
              {nome}
            </Text>
            <Text style={[styles.email, { color: theme.textSecondary }]}>
              📧 {instrutora.email}
            </Text>
            <Text style={[styles.cpf, { color: theme.textSecondary }]}>
              🆔 ID: {instrutora.id}
            </Text>

            {/* Estatísticas em linha */}
            <View style={styles.statsRow}>
              <View style={[styles.statPill, { backgroundColor: theme.purple + '20' }]}>
                <Text style={[styles.statPillText, { color: theme.purple }]}>
                  🕐 {totalHorarios} {totalHorarios === 1 ? 'horário' : 'horários'}
                </Text>
              </View>
              <View style={[styles.statPill, { backgroundColor: theme.success + '20' }]}>
                <Text style={[styles.statPillText, { color: theme.success }]}>
                  👥 {totalAlunos} {totalAlunos === 1 ? 'aluno' : 'alunos'}
                </Text>
              </View>
            </View>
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

          {/* Botão Remover — só a dona */}
          {isOwner && (
            <TouchableOpacity
              style={[styles.actionButton, { backgroundColor: theme.danger + '20' }]}
              onPress={() => handleRemoveInstrutora(instrutora)}
              activeOpacity={0.7}
            >
              <Text style={[styles.actionButtonText, { color: theme.danger }]}>
                🗑️
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {isDarkMode && <AuroraLayer />}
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
          {isInstrutora ? 'Meus Horários' : 'Instrutoras'}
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
              {isOwner && (
                <TouchableOpacity
                  style={[styles.addButton, { backgroundColor: theme.primary }]}
                  onPress={() => navigation.navigate('AdicionarInstrutoraScreen')}
                >
                  <Text style={styles.addButtonText}>
                    ➕ Adicionar Instrutora
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Botão Adicionar (quando há instrutoras) — só a dona */}
          {instrutoras.length > 0 && isOwner && (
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
    elevation: 0,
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
    elevation: 0,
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
    elevation: 0,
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
    elevation: 0,
  },

  floatingAddButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
});