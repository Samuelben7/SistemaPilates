import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { databaseService, syncService } from '../services/database';
import { fetchList, deleteResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

export default function ListarPlanosScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();
  const [planos, setPlanos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isInstrutora, setIsInstrutora] = useState(false);

  const CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 horas
  const CACHE_KEY = '@planos_last_fetch';
  const SYNC_FLAG_KEY = '@planos_needs_sync'; // Flag para sincronizar após criar/editar

  // Extender tema para incluir cores adicionais
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    info: isDarkMode ? '#0a84ff' : '#007aff',
    warning: '#ff9500',
  };

  // Função para calcular valor_por_aula (usado ao carregar do SQLite ou API)
  const calcularValorPorAula = (planos) => {
    return planos.map(plano => {
      let valorPorAula = plano.valor_por_aula || 0;

      // Se não veio ou é zero, calcular
      if (!valorPorAula || valorPorAula === 0) {
        if (plano.tipo === 'fixo') {
          const totalAulas = (plano.vezes_por_semana || 0) * 4; // 4 semanas no mês
          valorPorAula = totalAulas > 0 ? plano.valor_total / totalAulas : 0;
        } else if (plano.tipo === 'rotativo') {
          const totalAulas = plano.total_aulas || plano.quantidade_aulas || 0;
          valorPorAula = totalAulas > 0 ? plano.valor_total / totalAulas : 0;
        }
      }

      return {
        ...plano,
        valor_por_aula: valorPorAula
      };
    });
  };

  // Carrega dados ao abrir a tela
  useFocusEffect(
    useCallback(() => {
      AsyncStorage.getItem('@userTipo').then((tipo) => setIsInstrutora(tipo === 'instrutora'));
      loadPlanos();
    }, [])
  );

  // Carrega planos DIRETO da API (sem cache local), escopado por estúdio.
  const loadPlanos = async () => {
    try {
      setLoading(true);
      const eid = await AsyncStorage.getItem('@estudioId');
      const params = eid ? { estudio: eid, estudio_id: eid } : null;
      const result = await fetchList(API_ENDPOINTS.PLANOS.BASE, params);
      if (result.success) {
        setPlanos(calcularValorPorAula(result.data || []));
      } else {
        console.log('Erro ao buscar planos:', result.error);
        setPlanos([]);
      }
    } catch (error) {
      console.error('❌ Erro ao carregar planos:', error.message);
      setPlanos([]);
    } finally {
      setLoading(false);
    }
  };

  // Alias mantido para chamadas externas (refresh / pós-criar plano).
  const syncFromAPI = loadPlanos;

  // Pull-to-refresh: força sincronização manual
  const onRefresh = async () => {
    setRefreshing(true);
    await AsyncStorage.removeItem(CACHE_KEY); // Força atualização
    console.log('🔄 Pull-to-refresh: forçando sincronização...');
    await syncFromAPI();
    setRefreshing(false);
  };

  const handleDeletePlano = (plano) => {
    Alert.alert(
      'Excluir Plano',
      `Tem certeza que deseja excluir o plano "${plano.nome}"?`,
      [
        {
          text: 'Cancelar',
          style: 'cancel',
        },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: () => confirmDeletePlano(plano.id),
        },
      ]
    );
  };

  const confirmDeletePlano = async (planoId) => {
    const result = await deleteResource(`/planos/${planoId}/`);

    if (result.success) {
      // Deletar do banco local também
      await databaseService.delete('planos', 'id = ?', [planoId]);
      console.log(`✅ Plano ${planoId} deletado do banco local`);

      // Marcar flag para sincronizar (garante consistência)
      await AsyncStorage.setItem(SYNC_FLAG_KEY, 'true');
      console.log('🚩 Flag de sincronização marcada (plano deletado)');

      setPlanos(planos.filter((p) => p.id !== planoId));
      Alert.alert('Sucesso! 🎉', 'Plano excluído com sucesso');
    } else {
      Alert.alert('Erro', result.error || 'Não foi possível excluir o plano');
    }
  };

  const formatMoney = (value) => {
    const num = parseFloat(value);
    if (isNaN(num) || num === null || num === undefined) {
      return '0,00';
    }
    return num.toFixed(2).replace('.', ',');
  };

  const getTipoIcon = (tipo) => {
    return tipo === 'fixo' ? '📅' : '🔄';
  };

  const getPeriodicidadeLabel = (periodicidade) => {
    const labels = {
      'diario': 'Diário',
      'semanal': 'Semanal',
      'mensal': 'Mensal',
      'trimestral': 'Trimestral',
      'semestral': 'Semestral',
      'anual': 'Anual',
    };
    return labels[periodicidade] || periodicidade;
  };

  const renderPlano = (plano) => {
    return (
      <View
        key={plano.id}
        style={[styles.card, { backgroundColor: theme.card }]}
      >
        {/* Header do Card */}
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderLeft}>
            <Text style={styles.icon}>{getTipoIcon(plano.tipo)}</Text>
            <View>
              <Text style={[styles.planoNome, { color: theme.text }]}>
                {plano.nome}
              </Text>
              <Text style={[styles.planoTipo, { color: theme.textSecondary }]}>
                {plano.tipo_display}
                {plano.tipo === 'fixo' && ` • ${getPeriodicidadeLabel(plano.periodicidade)}`}
              </Text>
            </View>
          </View>

          {!plano.ativo && (
            <View style={[styles.inactiveBadge, { backgroundColor: theme.danger + '20' }]}>
              <Text style={[styles.inactiveBadgeText, { color: theme.danger }]}>
                Inativo
              </Text>
            </View>
          )}
        </View>

        {/* Info do Plano */}
        <View style={styles.infoContainer}>
          {plano.tipo === 'fixo' ? (
            <View style={[styles.infoPill, { backgroundColor: theme.info + '20' }]}>
              <Text style={[styles.infoPillText, { color: theme.info }]}>
                {plano.vezes_por_semana}x por semana
              </Text>
            </View>
          ) : (
            <View style={[styles.infoPill, { backgroundColor: theme.warning + '20' }]}>
              <Text style={[styles.infoPillText, { color: theme.warning }]}>
                {plano.total_aulas || plano.quantidade_aulas} aulas
              </Text>
            </View>
          )}

          {plano.total_matriculas > 0 && (
            <View style={[styles.infoPill, { backgroundColor: theme.primary + '20' }]}>
              <Text style={[styles.infoPillText, { color: theme.primary }]}>
                👥 {plano.total_matriculas}
              </Text>
            </View>
          )}
        </View>

        {/* Valores — card com look vidro fosco roxo (mesmo padrão dos
            cards de atribuição / nova matrícula / modal de matrícula). */}
        <View style={styles.valoresCard}>
          <LinearGradient
            colors={[
              isDarkMode ? 'rgba(168,85,247,0.22)' : 'rgba(168,85,247,0.10)',
              isDarkMode ? 'rgba(139,61,255,0.10)' : 'rgba(139,61,255,0.04)',
              isDarkMode ? 'rgba(99,42,176,0.18)' : 'rgba(168,85,247,0.08)',
            ]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: 12,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: isDarkMode
                  ? 'rgba(168,85,247,0.40)'
                  : 'rgba(168,85,247,0.20)',
              },
            ]}
            pointerEvents="none"
          />
          <View style={styles.valorRow}>
            <Text style={[styles.valorLabel, { color: theme.textSecondary }]}>
              Valor Total
            </Text>
            <Text style={[styles.valorTotal, { color: theme.primary }]}>
              R$ {formatMoney(plano.valor_total)}
            </Text>
          </View>

          <View style={styles.valorRow}>
            <Text style={[styles.valorLabel, { color: theme.textSecondary }]}>
              Por Aula
            </Text>
            <Text style={[styles.valorAula, { color: theme.text }]}>
              R$ {formatMoney(plano.valor_por_aula)}
            </Text>
          </View>
        </View>

        {/* Botões de Ação — somente a dona */}
        {!isInstrutora && (
          <View style={styles.actionsContainer}>
            <TouchableOpacity
              style={[styles.actionButton, { backgroundColor: theme.info + '20' }]}
              onPress={() => navigation.navigate('CriarPlanoScreen', { planoId: plano.id })}
              activeOpacity={0.7}
            >
              <Text style={[styles.actionButtonText, { color: theme.info }]}>
                ✏️ Editar
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionButton, { backgroundColor: theme.danger + '20' }]}
              onPress={() => handleDeletePlano(plano)}
              activeOpacity={0.7}
            >
              <Text style={[styles.actionButtonText, { color: theme.danger }]}>
                🗑️ Excluir
              </Text>
            </TouchableOpacity>
          </View>
        )}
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
          {isInstrutora ? 'Planos e valores' : 'Planos'}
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
            Carregando planos...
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
              {planos.length}
            </Text>
            <Text style={[styles.counterLabel, { color: theme.textSecondary }]}>
              {planos.length === 1 ? 'Plano cadastrado' : 'Planos cadastrados'}
            </Text>
          </View>

          {/* Lista de Planos */}
          {planos.length > 0 ? (
            planos.map((plano) => renderPlano(plano))
          ) : (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyIcon}>📋</Text>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                Nenhum plano cadastrado
              </Text>
              <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
                Crie planos para oferecer aos seus alunos
              </Text>
              {!isInstrutora && (
                <TouchableOpacity
                  style={[styles.addButton, { backgroundColor: theme.primary }]}
                  onPress={() => navigation.navigate('CriarPlanoScreen')}
                >
                  <Text style={styles.addButtonText}>
                    ➕ Criar Primeiro Plano
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Botão Adicionar (quando há planos) */}
          {planos.length > 0 && !isInstrutora && (
            <TouchableOpacity
              style={[styles.floatingAddButton, { backgroundColor: theme.primary }]}
              onPress={() => navigation.navigate('CriarPlanoScreen')}
            >
              <Text style={styles.floatingAddButtonText}>
                ➕ Criar Novo Plano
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
    marginBottom: 20,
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

  card: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 0,
  },

  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },

  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },

  icon: {
    fontSize: 32,
    marginRight: 12,
  },

  planoNome: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  planoTipo: {
    fontSize: 14,
  },

  inactiveBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },

  inactiveBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },

  infoContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },

  infoPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },

  infoPillText: {
    fontSize: 13,
    fontWeight: '600',
  },

  valoresCard: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    overflow: 'hidden',
  },

  valorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },

  valorLabel: {
    fontSize: 14,
  },

  valorTotal: {
    fontSize: 20,
    fontWeight: 'bold',
  },

  valorAula: {
    fontSize: 16,
    fontWeight: '600',
  },

  actionsContainer: {
    flexDirection: 'row',
    gap: 12,
  },

  actionButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },

  actionButtonText: {
    fontSize: 14,
    fontWeight: '700',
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