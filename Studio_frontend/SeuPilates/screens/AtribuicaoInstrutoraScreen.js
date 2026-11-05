import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Modal,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchList, fetchDetail, createResource, deleteResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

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
  const [savingHorarioId, setSavingHorarioId] = useState(null);
  const [savingLote, setSavingLote] = useState(false);
  const [pendingAdd, setPendingAdd] = useState([]);
  const [pendingRemove, setPendingRemove] = useState([]);
  const [salasConfig, setSalasConfig] = useState({ modo: 'livre', salas: [] });
  const [salaSel, setSalaSel] = useState(null);
  const savingRef = useRef(false);
  const selectedDiaRef = useRef(null);

  // Extender tema para incluir cores adicionais
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    warning: '#ff9500',
    success: '#34c759',
  };

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const instrutoraResult = await fetchDetail(API_ENDPOINTS.INSTRUTORAS.DETAIL(instrutoraId));
      if (!instrutoraResult.success) {
        throw new Error('Erro ao carregar instrutora');
      }
      const instrutoraData = instrutoraResult.data;
      setInstrutora(instrutoraData);

      const eid = await AsyncStorage.getItem('@estudioId');
      if (eid) {
        const salasRes = await fetchDetail(`/estudios/${eid}/salas/`);
        if (salasRes.success && salasRes.data) {
          setSalasConfig({
            modo: salasRes.data.modo || 'livre',
            salas: Array.isArray(salasRes.data.salas) ? salasRes.data.salas : [],
          });
        }
      }

      const diasResult = await fetchList('/dias_disponiveis/');
      if (!diasResult.success) {
        console.error('Erro ao carregar dias:', diasResult.statusCode);
        throw new Error('Erro ao carregar dias disponíveis');
      }
      const diasData = diasResult.data;
      setDiasDisponiveis(diasData);

      const horariosResult = await fetchList('/horarios_disponiveis/');
      if (!horariosResult.success) {
        console.error('Erro ao carregar horários:', horariosResult.statusCode);
        throw new Error('Erro ao carregar horários disponíveis');
      }
      const horariosData = horariosResult.data;
      setHorariosDisponiveis(horariosData);

      const atribuicoesResult = await fetchList(
        API_ENDPOINTS.ATRIBUICOES.BASE,
        { instrutora: instrutoraId }
      );

      if (atribuicoesResult.success) {
        const atribuicoesData = atribuicoesResult.data;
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

  const closeModal = () => {
    if (savingRef.current) return;

    const temAlteracoesPendentes = pendingAdd.length > 0 || pendingRemove.length > 0;
    setModalVisible(false);
    selectedDiaRef.current = null;
    setSelectedDia(null);
    setHorariosParaAtribuir([]);
    setPendingAdd([]);
    setPendingRemove([]);

    if (temAlteracoesPendentes) {
      Alert.alert(
        'Atribuição de horários cancelada',
        'As alterações não foram salvas. Clique em Concluir para aplicar.',
      );
    }
  };

  const openModalParaDia = (dia) => {
    if (savingRef.current) return;

    // Filtrar horários deste dia
    const horariosDoDia = horariosDisponiveis.filter(h => h.dia === dia.id);

    // Verificar quais já estão atribuídos A ESTA INSTRUTORA
    const horariosComStatus = horariosDoDia.map(horario => {
      const jaAtribuido = atribuicoesExistentes.some(
        atrib => atrib.horario === horario.id && atrib.instrutora === instrutoraId
      );
      return { ...horario, jaAtribuido };
    });

    selectedDiaRef.current = dia;
    setSelectedDia(dia);
    setHorariosParaAtribuir(horariosComStatus);
    setPendingAdd([]);
    setPendingRemove([]);
    setSalaSel(null);
    setModalVisible(true);
  };

  const handleAtribuirHorario = (horario) => {
    if (savingRef.current) return;

    const diaAtual = selectedDiaRef.current;
    if (!diaAtual || horario.dia !== diaAtual.id) return;

    const estavaAtribuido = !!horario.jaAtribuido;
    const id = horario.id;

    if (estavaAtribuido) {
      if (pendingAdd.includes(id)) {
        setPendingAdd(prev => prev.filter(x => x !== id));
      } else {
        setPendingRemove(prev => prev.includes(id) ? prev : [...prev, id]);
      }
    } else {
      if (pendingRemove.includes(id)) {
        setPendingRemove(prev => prev.filter(x => x !== id));
      } else {
        setPendingAdd(prev => prev.includes(id) ? prev : [...prev, id]);
      }
    }

    setHorariosParaAtribuir(prev =>
      prev.map(h => h.id === id ? { ...h, jaAtribuido: !estavaAtribuido } : h)
    );
  };

  const salvarLote = async () => {
    if (savingRef.current) return;
    if (pendingAdd.length === 0 && pendingRemove.length === 0) {
      closeModal();
      return;
    }
    if (salasConfig.modo === 'obrigatorio' && pendingAdd.length > 0 && !salaSel) {
      Alert.alert('Escolha a sala', 'Este estúdio exige uma sala para as atribuições.');
      return;
    }

    savingRef.current = true;
    setSavingLote(true);
    let ok = false;
    try {
      const result = await createResource(API_ENDPOINTS.ATRIBUICOES.BATCH, {
        instrutora: instrutoraId,
        adicionar: pendingAdd,
        remover: pendingRemove,
        sala_id: salaSel,
      });

      if (result.success) {
        await AsyncStorage.setItem('@cache_needs_update', 'true');
        await AsyncStorage.setItem('@instrutoras_needs_sync', 'true');
        console.log('🚩 Lote de atribuições salvo:', pendingAdd.length, 'adições,', pendingRemove.length, 'remoções');
        ok = true;
      } else {
        Alert.alert('Erro', result.error || 'Não foi possível salvar os horários');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão');
      console.error(error);
    } finally {
      savingRef.current = false;
      setSavingLote(false);
    }

    if (ok) {
      setPendingAdd([]);
      setPendingRemove([]);
      setModalVisible(false);
      selectedDiaRef.current = null;
      setSelectedDia(null);
      setHorariosParaAtribuir([]);
      loadData();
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
        style={styles.diaCard}
        onPress={() => openModalParaDia(dia)}
        activeOpacity={0.7}
      >
        {/* Fundo "vidro fosco" roxo com leve reflexo de cima. */}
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
        {/* Borda sutil pra dar o "frame" do vidro. */}
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: 16,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: isDarkMode ? 'rgba(168,85,247,0.40)' : 'rgba(168,85,247,0.20)',
            },
          ]}
          pointerEvents="none"
        />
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

        <TouchableOpacity
          style={styles.configButton}
          onPress={() => openModalParaDia(dia)}
          activeOpacity={0.6}
        >
          <Text style={[styles.configButtonText, { color: theme.primary }]}>
            ⚙️ Configurar
          </Text>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  const renderHorarioItem = (horario) => {
    const atrib = !!horario.jaAtribuido;
    const saving = savingLote || savingHorarioId !== null;
    const savingThis = savingHorarioId === horario.id;
    return (
      <TouchableOpacity
        key={horario.id}
        style={[
          styles.horarioItem,
          { borderColor: atrib ? theme.success : 'transparent' },
          saving && !savingThis && { opacity: 0.5 },
        ]}
        onPress={() => handleAtribuirHorario(horario)}
        disabled={saving}
        activeOpacity={0.7}
      >
        {/* Fundo "vidro fosco" — roxo neutro p/ não atribuído, verde
            (translúcido) p/ já atribuído. Leve reflexo de cima. */}
        <LinearGradient
          colors={
            atrib
              ? [
                  isDarkMode ? 'rgba(48,209,88,0.22)' : 'rgba(48,209,88,0.18)',
                  isDarkMode ? 'rgba(48,209,88,0.10)' : 'rgba(48,209,88,0.08)',
                ]
              : [
                  isDarkMode ? 'rgba(168,85,247,0.18)' : 'rgba(255,255,255,0.7)',
                  isDarkMode ? 'rgba(139,61,255,0.10)' : 'rgba(168,85,247,0.04)',
                ]
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: 12,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: atrib
                ? 'rgba(48,209,88,0.50)'
                : (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(0,0,0,0.08)'),
            },
          ]}
          pointerEvents="none"
        />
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
              backgroundColor: atrib ? theme.success : 'transparent',
              borderColor: atrib ? theme.success : (isDarkMode ? 'rgba(168,85,247,0.30)' : theme.border),
              borderWidth: atrib ? 0 : 1,
            },
          ]}
        >
          {savingThis ? (
            <ActivityIndicator size="small" color={theme.primary} />
          ) : (
            <Text style={styles.checkIcon}>
              {atrib ? '✓' : ''}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        {isDarkMode && <AuroraLayer />}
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
        {isDarkMode && <AuroraLayer />}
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
        <View style={styles.instrutoraCard}>
          {/* Fundo "vidro fosco" roxo com leve reflexo de cima. */}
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
          {/* Borda sutil pra dar o "frame" do vidro. */}
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: 16,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: isDarkMode ? 'rgba(168,85,247,0.40)' : 'rgba(168,85,247,0.20)',
              },
            ]}
            pointerEvents="none"
          />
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
            <View style={styles.statBox}>
              {/* Overlay vidro fosco por trás do statBox 1 (Horários). */}
              <LinearGradient
                colors={[
                  isDarkMode ? 'rgba(168,85,247,0.20)' : 'rgba(255,255,255,0.6)',
                  isDarkMode ? 'rgba(139,61,255,0.08)' : 'rgba(168,85,247,0.04)',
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
                    borderColor: isDarkMode ? 'rgba(168,85,247,0.35)' : 'rgba(0,0,0,0.08)',
                  },
                ]}
                pointerEvents="none"
              />
              <Text style={[styles.statNumber, { color: theme.primary }]}>
                {totalHorariosAtribuidos}
              </Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                Horários
              </Text>
            </View>

            <View style={styles.statBox}>
              {/* Overlay vidro fosco — verde translúcido (Dias ativos). */}
              <LinearGradient
                colors={[
                  isDarkMode ? 'rgba(48,209,88,0.20)' : 'rgba(48,209,88,0.16)',
                  isDarkMode ? 'rgba(48,209,88,0.08)' : 'rgba(48,209,88,0.06)',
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
                    borderColor: isDarkMode ? 'rgba(48,209,88,0.40)' : 'rgba(48,209,88,0.20)',
                  },
                ]}
                pointerEvents="none"
              />
              <Text style={[styles.statNumber, { color: theme.success }]}>
                {diasDisponiveis.filter(d => getDiaAtribuicoes(d.id).atribuidos > 0).length}
              </Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                Dias ativos
              </Text>
            </View>

            <View style={styles.statBox}>
              {/* Overlay vidro fosco — laranja translúcido (Disponíveis). */}
              <LinearGradient
                colors={[
                  isDarkMode ? 'rgba(255,159,10,0.20)' : 'rgba(255,149,0,0.16)',
                  isDarkMode ? 'rgba(255,159,10,0.08)' : 'rgba(255,149,0,0.06)',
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
                    borderColor: isDarkMode ? 'rgba(255,159,10,0.40)' : 'rgba(255,149,0,0.20)',
                  },
                ]}
                pointerEvents="none"
              />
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
        onRequestClose={closeModal}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}>
            {/* Header do Modal */}
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                {selectedDia?.dia_nome}
              </Text>
              <TouchableOpacity
                onPress={closeModal}
                disabled={savingLote}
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

            {salasConfig.salas.length > 0 && (
              <View style={styles.salaArea}>
                <Text style={[styles.salaLabel, { color: theme.textSecondary }]}>
                  {salasConfig.modo === 'obrigatorio' ? 'Sala obrigatória' : 'Sala (opcional)'}
                </Text>
                <View style={styles.salaRow}>
                  {salasConfig.modo === 'livre' && (
                    <TouchableOpacity
                      onPress={() => setSalaSel(null)}
                      style={[styles.salaChip, { borderColor: !salaSel ? theme.primary : theme.border, backgroundColor: !salaSel ? theme.primary + '22' : 'transparent' }]}
                    >
                      <Text style={{ color: !salaSel ? theme.primary : theme.textSecondary }}>Sem sala</Text>
                    </TouchableOpacity>
                  )}
                  {salasConfig.salas.map((sala) => (
                    <TouchableOpacity
                      key={sala.id}
                      onPress={() => setSalaSel(sala.id)}
                      style={[styles.salaChip, { borderColor: salaSel === sala.id ? theme.primary : theme.border, backgroundColor: salaSel === sala.id ? theme.primary + '22' : 'transparent' }]}
                    >
                      <Text style={{ color: salaSel === sala.id ? theme.primary : theme.text }}>{sala.nome}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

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
              onPress={salvarLote}
              disabled={savingLote}
              style={[styles.modalButton, { backgroundColor: theme.primary, opacity: savingLote ? 0.6 : 1 }]}
            >
              <Text style={styles.modalButtonText}>{savingLote ? 'Salvando...' : 'Concluir'}</Text>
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
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 0,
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
    overflow: 'hidden',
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
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 0,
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
    overflow: 'hidden',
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
  salaArea: { paddingHorizontal: 18, paddingTop: 10 },
  salaLabel: { fontSize: 12, fontWeight: '700', marginBottom: 8, textTransform: 'uppercase' },
  salaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  salaChip: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },

});