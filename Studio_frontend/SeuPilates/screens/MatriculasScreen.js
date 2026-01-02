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
  Modal,
  TextInput,
  RefreshControl,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import { useFocusEffect } from '@react-navigation/native';

export default function MatriculasScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();

  // Estados
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [matriculas, setMatriculas] = useState([]);
  const [planos, setPlanos] = useState([]);
  const [instrutoras, setInstrutoras] = useState([]);
  const [atribuicoes, setAtribuicoes] = useState([]);
  const [matriculasHorarios, setMatriculasHorarios] = useState([]); // Matriculas de horários

  // Filtros
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [showFilterModal, setShowFilterModal] = useState(false);

  // Modal de detalhes
  const [selectedMatricula, setSelectedMatricula] = useState(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  // Modal de edição de horários
  const [showEditModal, setShowEditModal] = useState(false);
  const [horariosAluno, setHorariosAluno] = useState([]);
  const [selectedAtribuicoes, setSelectedAtribuicoes] = useState([]);
  const [loadingHorarios, setLoadingHorarios] = useState(false);
  const [saving, setSaving] = useState(false);

  // Tema estendido
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    warning: isDarkMode ? '#ff9f0a' : '#ff9500',
    success: isDarkMode ? '#30d158' : '#34c759',
    info: isDarkMode ? '#0a84ff' : '#007aff',
    purple: isDarkMode ? '#bf5af2' : '#af52de',
  };

  const API_URL = 'http://192.168.1.114:8000/api';

  // Recarregar quando a tela ganhar foco
  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [])
  );

  const loadData = async () => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');

      const [matriculasRes, planosRes, instrutorasRes, atribuicoesRes, matriculasHorariosRes] = await Promise.all([
        fetch(`${API_URL}/matriculas_plano/`, {
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        }),
        fetch(`${API_URL}/planos/`, {
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        }),
        fetch(`${API_URL}/instrutoras/`, {
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        }),
        fetch(`${API_URL}/atribuicoes_instrutoras/`, {
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        }),
        fetch(`${API_URL}/matriculas/`, {
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        }),
      ]);

      if (matriculasRes.ok) {
        const data = await matriculasRes.json();
        setMatriculas(data);
      }

      if (planosRes.ok) {
        const data = await planosRes.json();
        setPlanos(data);
      }

      if (instrutorasRes.ok) {
        const data = await instrutorasRes.json();
        setInstrutoras(data);
      }

      if (atribuicoesRes.ok) {
        const data = await atribuicoesRes.json();
        setAtribuicoes(data);
      }

      if (matriculasHorariosRes.ok) {
        const data = await matriculasHorariosRes.json();
        console.log('📋 Matriculas Horarios carregadas:', data.length, data);
        setMatriculasHorarios(data);
      } else {
        console.log('❌ Erro ao carregar matriculas horarios:', matriculasHorariosRes.status);
      }

    } catch (error) {
      console.error('Erro ao carregar dados:', error);
      Alert.alert('Erro', 'Falha ao carregar dados');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  // Funções auxiliares
  const formatDate = (date) => {
    if (!date) return '';
    const d = new Date(date);
    return `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
  };

  const formatCurrency = (value) => {
    const num = parseFloat(value);
    if (isNaN(num)) return 'R$ 0,00';
    return `R$ ${num.toFixed(2).replace('.', ',')}`;
  };

  const calcularDiasRestantes = (dataFim) => {
    if (!dataFim) return null;
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const fim = new Date(dataFim);
    fim.setHours(0, 0, 0, 0);
    const diff = Math.ceil((fim - hoje) / (1000 * 60 * 60 * 24));
    return diff;
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'ativo': return theme.success;
      case 'suspenso': return theme.warning;
      case 'cancelado': return theme.danger;
      case 'finalizado': return theme.textSecondary;
      default: return theme.textSecondary;
    }
  };

  const getStatusLabel = (status) => {
    const labels = {
      'ativo': 'Ativo',
      'suspenso': 'Suspenso',
      'cancelado': 'Cancelado',
      'finalizado': 'Finalizado',
    };
    return labels[status] || status;
  };

  // Buscar horários do aluno (comparação robusta para string/number)
  const getHorariosDoAluno = (alunoId) => {
    const result = matriculasHorarios.filter(m => {
      // Comparação flexível (pode ser string ou number)
      return String(m.aluno) === String(alunoId);
    });
    console.log(`🔍 Horarios do aluno ${alunoId}:`, result.length, result);
    return result;
  };

  // Filtrar matrículas
  const filteredMatriculas = matriculas.filter(mat => {
    const alunoNome = mat.aluno_nome?.toLowerCase() || '';
    const planoNome = mat.plano_nome?.toLowerCase() || '';
    const search = searchText.toLowerCase();
    const matchSearch = alunoNome.includes(search) || planoNome.includes(search);
    const matchStatus = statusFilter === 'todos' || mat.status === statusFilter;
    return matchSearch && matchStatus;
  });

  // Estatísticas
  const stats = {
    total: matriculas.length,
    ativos: matriculas.filter(m => m.status === 'ativo').length,
    vencendo: matriculas.filter(m => {
      const dias = calcularDiasRestantes(m.data_fim);
      return m.status === 'ativo' && dias !== null && dias <= 7 && dias >= 0;
    }).length,
    vencidos: matriculas.filter(m => {
      const dias = calcularDiasRestantes(m.data_fim);
      return m.status === 'ativo' && dias !== null && dias < 0;
    }).length,
  };

  // ========== AÇÕES ==========

  const handleChangeStatus = async (matriculaId, newStatus) => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');

      const response = await fetch(`${API_URL}/matriculas_plano/${matriculaId}/`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: newStatus }),
      });

      if (response.ok) {
        Alert.alert('Sucesso', `Status alterado para ${getStatusLabel(newStatus)}`);
        loadData();
        setShowDetailModal(false);
      } else {
        Alert.alert('Erro', 'Falha ao alterar status');
      }
    } catch (error) {
      console.error('Erro:', error);
      Alert.alert('Erro', 'Falha ao alterar status');
    }
  };

  const handleRenovar = async (matricula) => {
    Alert.alert(
      'Renovar Matrícula',
      `Deseja renovar a matrícula de ${matricula.aluno_nome}?\n\nIsso irá criar uma nova matrícula com o mesmo plano a partir de amanhã.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Renovar',
          onPress: async () => {
            try {
              const token = await AsyncStorage.getItem('@accessToken');

              const response = await fetch(`${API_URL}/matriculas_plano/${matricula.id}/renovar/`, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  valor_pago: matricula.valor_pago,
                }),
              });

              if (response.ok) {
                Alert.alert('Sucesso', 'Matrícula renovada com sucesso!');
                loadData();
                setShowDetailModal(false);
              } else {
                const error = await response.json();
                Alert.alert('Erro', error.detail || 'Falha ao renovar matrícula');
              }
            } catch (error) {
              console.error('Erro:', error);
              Alert.alert('Erro', 'Falha ao renovar matrícula');
            }
          },
        },
      ]
    );
  };

  // ========== EDITAR HORÁRIOS ==========

  const handleOpenEditModal = (matricula) => {
    // Usar horarios_vinculados que vem direto da API
    const horariosAtuais = matricula.horarios_vinculados || [];

    // Mapear para o formato de seleção
    const selecionados = horariosAtuais.map(h => ({
      id: h.atribuicao_id, // ID da atribuição
      matriculaId: h.id, // ID da matrícula de horário para poder deletar
      instrutora_id: h.instrutora_id,
      instrutora_nome: h.instrutora_nome,
      dia_nome: h.dia_nome,
      horario_str: h.horario_str,
    }));

    console.log('✏️ Abrindo modal de edição com horários:', selecionados);
    setSelectedAtribuicoes(selecionados);
    setShowEditModal(true);
  };

  const handleSaveHorarios = async () => {
    if (!selectedMatricula) return;

    setSaving(true);

    try {
      const token = await AsyncStorage.getItem('@accessToken');
      const alunoId = selectedMatricula.aluno;

      // Buscar horários atuais
      const horariosAtuais = getHorariosDoAluno(alunoId);
      const atribuicoesAtuais = horariosAtuais.map(h => h.atribuicao);
      const atribuicoesNovas = selectedAtribuicoes.map(a => a.id);

      // Encontrar o que remover e o que adicionar
      const paraRemover = horariosAtuais.filter(h => !atribuicoesNovas.includes(h.atribuicao));
      const paraAdicionar = atribuicoesNovas.filter(id => !atribuicoesAtuais.includes(id));

      // Remover horários
      for (const horario of paraRemover) {
        await fetch(`${API_URL}/matriculas/${horario.id}/`, {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });
      }

      // Adicionar novos horários
      for (const atribuicaoId of paraAdicionar) {
        await fetch(`${API_URL}/matriculas/`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            aluno: alunoId,
            atribuicao: atribuicaoId,
          }),
        });
      }

      Alert.alert('Sucesso', 'Horários atualizados com sucesso!');
      setShowEditModal(false);
      setShowDetailModal(false);
      loadData();

    } catch (error) {
      console.error('Erro:', error);
      Alert.alert('Erro', 'Falha ao salvar horários');
    } finally {
      setSaving(false);
    }
  };

  // ========== DELETAR MATRÍCULA ==========

  const handleDeleteMatricula = (matricula) => {
    Alert.alert(
      'Excluir Matrícula',
      `Tem certeza que deseja excluir a matrícula de ${matricula.aluno_nome}?\n\n⚠️ Esta ação é irreversível!\n\nNota: Os dados do aluno e histórico financeiro serão mantidos.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            try {
              const token = await AsyncStorage.getItem('@accessToken');

              // Primeiro, remover os horários vinculados a este aluno
              const horariosDoAluno = getHorariosDoAluno(matricula.aluno);
              for (const horario of horariosDoAluno) {
                await fetch(`${API_URL}/matriculas/${horario.id}/`, {
                  method: 'DELETE',
                  headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json',
                  },
                });
              }

              // Depois, deletar a matrícula do plano
              const response = await fetch(`${API_URL}/matriculas_plano/${matricula.id}/`, {
                method: 'DELETE',
                headers: {
                  'Authorization': `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
              });

              if (response.ok || response.status === 204) {
                Alert.alert('Sucesso', 'Matrícula excluída com sucesso!');
                setShowDetailModal(false);
                loadData();
              } else {
                const error = await response.json();
                Alert.alert('Erro', error.detail || 'Falha ao excluir matrícula');
              }
            } catch (error) {
              console.error('Erro:', error);
              Alert.alert('Erro', 'Falha ao excluir matrícula');
            }
          },
        },
      ]
    );
  };

  // ========== RENDERIZAÇÃO ==========

  // Renderização do card de matrícula
  const renderMatriculaCard = (matricula) => {
    const diasRestantes = calcularDiasRestantes(matricula.data_fim);
    const statusColor = getStatusColor(matricula.status);
    // Usar horarios_vinculados que vem direto da API
    const horariosCount = (matricula.horarios_vinculados || []).length;

    let urgencia = null;
    if (matricula.status === 'ativo') {
      if (diasRestantes !== null && diasRestantes < 0) {
        urgencia = { label: 'VENCIDO', color: theme.danger };
      } else if (diasRestantes !== null && diasRestantes <= 3) {
        urgencia = { label: `${diasRestantes}d`, color: theme.danger };
      } else if (diasRestantes !== null && diasRestantes <= 7) {
        urgencia = { label: `${diasRestantes}d`, color: theme.warning };
      }
    }

    return (
      <TouchableOpacity
        key={matricula.id}
        style={[styles.card, { backgroundColor: theme.card }]}
        onPress={() => {
          setSelectedMatricula(matricula);
          setShowDetailModal(true);
        }}
        activeOpacity={0.7}
      >
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderLeft}>
            {matricula.aluno_foto ? (
              <Image source={{ uri: matricula.aluno_foto }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatarPlaceholder, { backgroundColor: theme.primary }]}>
                <Text style={styles.avatarText}>
                  {matricula.aluno_nome?.[0]?.toUpperCase() || '?'}
                </Text>
              </View>
            )}
            <View style={styles.cardHeaderInfo}>
              <Text style={[styles.alunoNome, { color: theme.text }]} numberOfLines={1}>
                {matricula.aluno_nome}
              </Text>
              <Text style={[styles.planoNome, { color: theme.textSecondary }]} numberOfLines={1}>
                {matricula.plano_nome}
              </Text>
            </View>
          </View>

          <View style={styles.cardHeaderRight}>
            <View style={[styles.statusBadge, { backgroundColor: statusColor + '20' }]}>
              <Text style={[styles.statusBadgeText, { color: statusColor }]}>
                {getStatusLabel(matricula.status)}
              </Text>
            </View>
            {urgencia && (
              <View style={[styles.urgenciaBadge, { backgroundColor: urgencia.color }]}>
                <Text style={styles.urgenciaBadgeText}>{urgencia.label}</Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.cardBody}>
          <View style={styles.cardRow}>
            <View style={styles.cardInfo}>
              <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>Início</Text>
              <Text style={[styles.cardValue, { color: theme.text }]}>
                {formatDate(matricula.data_inicio)}
              </Text>
            </View>
            <View style={styles.cardInfo}>
              <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>Término</Text>
              <Text style={[styles.cardValue, { color: theme.text }]}>
                {formatDate(matricula.data_fim)}
              </Text>
            </View>
            <View style={styles.cardInfo}>
              <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>Valor</Text>
              <Text style={[styles.cardValue, { color: theme.success }]}>
                {formatCurrency(matricula.valor_pago)}
              </Text>
            </View>
          </View>

          <View style={styles.cardFooter}>
            {matricula.plano_tipo === 'rotativo' && (
              <View style={[styles.aulasRestantesContainer, { backgroundColor: theme.info + '15' }]}>
                <Text style={[styles.aulasRestantesText, { color: theme.info }]}>
                  {matricula.aulas_restantes || 0} aulas restantes
                </Text>
              </View>
            )}
            <View style={[styles.horariosCountBadge, { backgroundColor: theme.purple + '15' }]}>
              <Text style={[styles.horariosCountText, { color: theme.purple }]}>
                {horariosCount} horário(s)
              </Text>
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  // Modal de detalhes
  const renderDetailModal = () => {
    if (!selectedMatricula) return null;

    console.log('📄 Matricula selecionada:', selectedMatricula);
    console.log('💰 Valor do plano:', selectedMatricula.plano_valor);
    console.log('📅 Horarios vinculados:', selectedMatricula.horarios_vinculados);

    const diasRestantes = calcularDiasRestantes(selectedMatricula.data_fim);

    // USAR horarios_vinculados que vem direto da API!
    const horariosDoAluno = selectedMatricula.horarios_vinculados || [];

    const isVencido = diasRestantes !== null && diasRestantes < 0 && selectedMatricula.status === 'ativo';
    const isCancelado = selectedMatricula.status === 'cancelado';

    // Buscar valor do plano se não vier na matrícula
    const planoInfo = planos.find(p => p.id === selectedMatricula.plano);
    const valorPlano = selectedMatricula.plano_valor || planoInfo?.valor_total || 0;

    return (
      <Modal
        visible={showDetailModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowDetailModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                Detalhes da Matrícula
              </Text>
              <TouchableOpacity
                onPress={() => setShowDetailModal(false)}
                style={styles.modalCloseButton}
              >
                <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>X</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>
              {/* Alerta de Vencido */}
              {isVencido && (
                <View style={[styles.alertBox, { backgroundColor: theme.danger + '20' }]}>
                  <Text style={[styles.alertText, { color: theme.danger }]}>
                    ⚠️ Esta matrícula está VENCIDA há {Math.abs(diasRestantes)} dia(s)!
                  </Text>
                  <TouchableOpacity
                    style={[styles.alertButton, { backgroundColor: theme.primary }]}
                    onPress={() => handleRenovar(selectedMatricula)}
                  >
                    <Text style={styles.alertButtonText}>Renovar Agora</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Info do Aluno */}
              <View style={[styles.detailSection, { backgroundColor: theme.background }]}>
                <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                  Aluno
                </Text>
                <View style={styles.detailRow}>
                  {selectedMatricula.aluno_foto ? (
                    <Image source={{ uri: selectedMatricula.aluno_foto }} style={styles.detailAvatar} />
                  ) : (
                    <View style={[styles.detailAvatarPlaceholder, { backgroundColor: theme.primary }]}>
                      <Text style={styles.detailAvatarText}>
                        {selectedMatricula.aluno_nome?.[0]?.toUpperCase() || '?'}
                      </Text>
                    </View>
                  )}
                  <View style={styles.detailInfo}>
                    <Text style={[styles.detailName, { color: theme.text }]}>
                      {selectedMatricula.aluno_nome}
                    </Text>
                    <Text style={[styles.detailEmail, { color: theme.textSecondary }]}>
                      {selectedMatricula.aluno_email}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Horários/Instrutoras */}
              <View style={[styles.detailSection, { backgroundColor: theme.background }]}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                    Horários & Instrutoras
                  </Text>
                  <TouchableOpacity
                    style={[styles.editButton, { backgroundColor: theme.primary + '20' }]}
                    onPress={() => handleOpenEditModal(selectedMatricula)}
                  >
                    <Text style={[styles.editButtonText, { color: theme.primary }]}>✏️ Editar</Text>
                  </TouchableOpacity>
                </View>

                {horariosDoAluno.length > 0 ? (
                  horariosDoAluno.map((horario, index) => {
                    // Agora usa os dados diretamente do horario (vem da API)
                    return (
                      <View key={horario.id || index} style={[styles.horarioItem, { borderLeftColor: theme.success }]}>
                        <Text style={[styles.horarioDia, { color: theme.text }]}>
                          {horario.dia_nome}
                        </Text>
                        <Text style={[styles.horarioTime, { color: theme.primary }]}>
                          {horario.horario_str}
                        </Text>
                        <Text style={[styles.horarioInstrutora, { color: theme.textSecondary }]}>
                          {horario.instrutora_nome}
                        </Text>
                      </View>
                    );
                  })
                ) : (
                  <Text style={[styles.emptyHorarios, { color: theme.textSecondary }]}>
                    Nenhum horário vinculado
                  </Text>
                )}
              </View>

              {/* Info do Plano */}
              <View style={[styles.detailSection, { backgroundColor: theme.background }]}>
                <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                  Plano
                </Text>
                <View style={styles.detailGrid}>
                  <View style={styles.detailGridItem}>
                    <Text style={[styles.detailGridLabel, { color: theme.textSecondary }]}>Nome</Text>
                    <Text style={[styles.detailGridValue, { color: theme.text }]}>
                      {selectedMatricula.plano_nome}
                    </Text>
                  </View>
                  <View style={styles.detailGridItem}>
                    <Text style={[styles.detailGridLabel, { color: theme.textSecondary }]}>Tipo</Text>
                    <Text style={[styles.detailGridValue, { color: theme.text }]}>
                      {selectedMatricula.plano_tipo === 'fixo' ? 'Fixo' : 'Rotativo'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Vigência */}
              <View style={[styles.detailSection, { backgroundColor: theme.background }]}>
                <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                  Vigência
                </Text>
                <View style={styles.detailGrid}>
                  <View style={styles.detailGridItem}>
                    <Text style={[styles.detailGridLabel, { color: theme.textSecondary }]}>Início</Text>
                    <Text style={[styles.detailGridValue, { color: theme.text }]}>
                      {formatDate(selectedMatricula.data_inicio)}
                    </Text>
                  </View>
                  <View style={styles.detailGridItem}>
                    <Text style={[styles.detailGridLabel, { color: theme.textSecondary }]}>Término</Text>
                    <Text style={[styles.detailGridValue, { color: theme.text }]}>
                      {formatDate(selectedMatricula.data_fim)}
                    </Text>
                  </View>
                </View>

                {diasRestantes !== null && (
                  <View style={[
                    styles.diasRestantesBox,
                    {
                      backgroundColor: diasRestantes < 0 ? theme.danger + '20'
                        : diasRestantes <= 7 ? theme.warning + '20'
                        : theme.success + '20'
                    }
                  ]}>
                    <Text style={[
                      styles.diasRestantesText,
                      {
                        color: diasRestantes < 0 ? theme.danger
                          : diasRestantes <= 7 ? theme.warning
                          : theme.success
                      }
                    ]}>
                      {diasRestantes < 0
                        ? `⚠️ Vencido há ${Math.abs(diasRestantes)} dia(s)`
                        : diasRestantes === 0
                        ? '⏰ Vence hoje!'
                        : `✓ ${diasRestantes} dia(s) restantes`
                      }
                    </Text>
                  </View>
                )}
              </View>

              {/* Financeiro */}
              <View style={[styles.detailSection, { backgroundColor: theme.background }]}>
                <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                  Financeiro
                </Text>
                <View style={styles.detailGrid}>
                  <View style={styles.detailGridItem}>
                    <Text style={[styles.detailGridLabel, { color: theme.textSecondary }]}>Valor Pago</Text>
                    <Text style={[styles.detailGridValue, { color: theme.success, fontWeight: 'bold', fontSize: 18 }]}>
                      {formatCurrency(selectedMatricula.valor_pago)}
                    </Text>
                  </View>
                  <View style={styles.detailGridItem}>
                    <Text style={[styles.detailGridLabel, { color: theme.textSecondary }]}>Valor Plano</Text>
                    <Text style={[styles.detailGridValue, { color: theme.text }]}>
                      {formatCurrency(valorPlano)}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Aulas (se rotativo) */}
              {selectedMatricula.plano_tipo === 'rotativo' && (
                <View style={[styles.detailSection, { backgroundColor: theme.background }]}>
                  <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                    Aulas
                  </Text>
                  <View style={styles.detailGrid}>
                    <View style={styles.detailGridItem}>
                      <Text style={[styles.detailGridLabel, { color: theme.textSecondary }]}>Restantes</Text>
                      <Text style={[styles.detailGridValue, { color: theme.info, fontWeight: 'bold', fontSize: 18 }]}>
                        {selectedMatricula.aulas_restantes || 0}
                      </Text>
                    </View>
                    <View style={styles.detailGridItem}>
                      <Text style={[styles.detailGridLabel, { color: theme.textSecondary }]}>Realizadas</Text>
                      <Text style={[styles.detailGridValue, { color: theme.text }]}>
                        {selectedMatricula.total_aulas_realizadas || 0}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {/* Status atual */}
              <View style={[styles.detailSection, { backgroundColor: theme.background }]}>
                <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                  Status Atual
                </Text>
                <View style={[
                  styles.statusBox,
                  { backgroundColor: getStatusColor(selectedMatricula.status) + '20' }
                ]}>
                  <Text style={[
                    styles.statusBoxText,
                    { color: getStatusColor(selectedMatricula.status) }
                  ]}>
                    {getStatusLabel(selectedMatricula.status)}
                  </Text>
                </View>
              </View>

              {/* Observações */}
              {selectedMatricula.observacoes && (
                <View style={[styles.detailSection, { backgroundColor: theme.background }]}>
                  <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                    Observações
                  </Text>
                  <Text style={[styles.observacoesText, { color: theme.text }]}>
                    {selectedMatricula.observacoes}
                  </Text>
                </View>
              )}
            </ScrollView>

            {/* Ações */}
            <View style={styles.actionsContainer}>
              {selectedMatricula.status === 'ativo' && (
                <>
                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: theme.warning + '20' }]}
                    onPress={() => handleChangeStatus(selectedMatricula.id, 'suspenso')}
                  >
                    <Text style={[styles.actionButtonText, { color: theme.warning }]}>
                      Suspender
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: theme.danger + '20' }]}
                    onPress={() => handleChangeStatus(selectedMatricula.id, 'cancelado')}
                  >
                    <Text style={[styles.actionButtonText, { color: theme.danger }]}>
                      Cancelar
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: theme.primary }]}
                    onPress={() => handleRenovar(selectedMatricula)}
                  >
                    <Text style={[styles.actionButtonText, { color: '#fff' }]}>
                      Renovar
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {selectedMatricula.status === 'suspenso' && (
                <>
                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: theme.success + '20' }]}
                    onPress={() => handleChangeStatus(selectedMatricula.id, 'ativo')}
                  >
                    <Text style={[styles.actionButtonText, { color: theme.success }]}>
                      Reativar
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: theme.danger + '20' }]}
                    onPress={() => handleChangeStatus(selectedMatricula.id, 'cancelado')}
                  >
                    <Text style={[styles.actionButtonText, { color: theme.danger }]}>
                      Cancelar
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {isCancelado && (
                <TouchableOpacity
                  style={[styles.actionButton, styles.deleteButton, { backgroundColor: theme.danger }]}
                  onPress={() => handleDeleteMatricula(selectedMatricula)}
                >
                  <Text style={[styles.actionButtonText, { color: '#fff' }]}>
                    🗑️ Excluir Matrícula
                  </Text>
                </TouchableOpacity>
              )}

              {selectedMatricula.status === 'finalizado' && (
                <>
                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: theme.success + '20' }]}
                    onPress={() => handleChangeStatus(selectedMatricula.id, 'ativo')}
                  >
                    <Text style={[styles.actionButtonText, { color: theme.success }]}>
                      Reativar
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: theme.primary }]}
                    onPress={() => handleRenovar(selectedMatricula)}
                  >
                    <Text style={[styles.actionButtonText, { color: '#fff' }]}>
                      Renovar
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  // Modal de edição de horários
  const renderEditModal = () => {
    if (!selectedMatricula) return null;

    return (
      <Modal
        visible={showEditModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowEditModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                Editar Horários
              </Text>
              <TouchableOpacity
                onPress={() => setShowEditModal(false)}
                style={styles.modalCloseButton}
              >
                <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>X</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
              Selecione os horários para {selectedMatricula.aluno_nome}
            </Text>

            <ScrollView style={styles.modalScroll}>
              {instrutoras.map((instrutora) => {
                const nome = `${instrutora.first_name || ''} ${instrutora.last_name || ''}`.trim() || instrutora.email;
                const atribuicoesInstrutora = atribuicoes.filter(a => a.instrutora === instrutora.id);

                if (atribuicoesInstrutora.length === 0) return null;

                return (
                  <View key={instrutora.id} style={styles.instrutoraSection}>
                    <View style={[styles.instrutoraHeader, { backgroundColor: theme.primary + '10' }]}>
                      {instrutora.foto_perfil_url ? (
                        <Image source={{ uri: instrutora.foto_perfil_url }} style={styles.instrutoraAvatar} />
                      ) : (
                        <View style={[styles.instrutoraAvatarPlaceholder, { backgroundColor: theme.primary }]}>
                          <Text style={styles.instrutoraIniciais}>{nome[0]?.toUpperCase()}</Text>
                        </View>
                      )}
                      <View style={styles.instrutoraInfoHeader}>
                        <Text style={[styles.instrutoraNome, { color: theme.text }]}>{nome}</Text>
                        <Text style={[styles.instrutoraHorariosCount, { color: theme.textSecondary }]}>
                          {atribuicoesInstrutora.length} horário(s)
                        </Text>
                      </View>
                    </View>

                    {atribuicoesInstrutora.map((atrib) => {
                      const isSelected = selectedAtribuicoes.some(a => a.id === atrib.id);
                      const isFull = atrib.vagas_disponiveis <= 0 && !isSelected;

                      return (
                        <TouchableOpacity
                          key={atrib.id}
                          style={[
                            styles.horarioSelectItem,
                            { backgroundColor: isSelected ? theme.success + '15' : theme.background },
                            isSelected && { borderColor: theme.success, borderWidth: 2 },
                            isFull && { opacity: 0.5 },
                          ]}
                          onPress={() => {
                            if (isFull) {
                              Alert.alert('Lotado', 'Este horário não tem mais vagas');
                              return;
                            }

                            const atribuicaoData = {
                              id: atrib.id,
                              instrutora_id: instrutora.id,
                              instrutora_nome: nome,
                              dia_nome: atrib.dia_nome,
                              horario_str: atrib.horario_str,
                            };

                            if (isSelected) {
                              setSelectedAtribuicoes(prev => prev.filter(a => a.id !== atrib.id));
                            } else {
                              setSelectedAtribuicoes(prev => [...prev, atribuicaoData]);
                            }
                          }}
                        >
                          <View style={styles.horarioSelectInfo}>
                            <Text style={[styles.horarioSelectDia, { color: theme.text }]}>
                              {atrib.dia_nome}
                            </Text>
                            <Text style={[styles.horarioSelectTime, { color: theme.primary }]}>
                              {atrib.horario_str}
                            </Text>
                            <Text style={[styles.horarioSelectVagas, { color: isFull ? theme.danger : theme.success }]}>
                              {isFull ? 'Lotado' : `${atrib.vagas_disponiveis}/${atrib.capacidade} vagas`}
                            </Text>
                          </View>

                          <View
                            style={[
                              styles.horarioCheck,
                              { backgroundColor: isSelected ? theme.success : theme.border },
                            ]}
                          >
                            {isSelected && <Text style={styles.horarioCheckText}>✓</Text>}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                );
              })}
            </ScrollView>

            {/* Resumo */}
            {selectedAtribuicoes.length > 0 && (
              <View style={[styles.selectionSummary, { backgroundColor: theme.success + '15' }]}>
                <Text style={[styles.selectionSummaryText, { color: theme.success }]}>
                  {selectedAtribuicoes.length} horário(s) selecionado(s)
                </Text>
              </View>
            )}

            <View style={styles.editActions}>
              <TouchableOpacity
                style={[styles.editActionButton, { backgroundColor: theme.textSecondary + '20' }]}
                onPress={() => setShowEditModal(false)}
              >
                <Text style={[styles.editActionButtonText, { color: theme.text }]}>
                  Cancelar
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.editActionButton, { backgroundColor: theme.primary }]}
                onPress={handleSaveHorarios}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={[styles.editActionButtonText, { color: '#fff' }]}>
                    Salvar
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  // Modal de filtros
  const renderFilterModal = () => (
    <Modal
      visible={showFilterModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowFilterModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.filterModalContent, { backgroundColor: theme.card }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Filtrar por Status
            </Text>
            <TouchableOpacity
              onPress={() => setShowFilterModal(false)}
              style={styles.modalCloseButton}
            >
              <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          {['todos', 'ativo', 'suspenso', 'cancelado', 'finalizado'].map((status) => (
            <TouchableOpacity
              key={status}
              style={[
                styles.filterOption,
                { backgroundColor: statusFilter === status ? theme.primary + '20' : theme.background },
              ]}
              onPress={() => {
                setStatusFilter(status);
                setShowFilterModal(false);
              }}
            >
              <Text style={[
                styles.filterOptionText,
                { color: statusFilter === status ? theme.primary : theme.text }
              ]}>
                {status === 'todos' ? 'Todos' : getStatusLabel(status)}
              </Text>
              {statusFilter === status && (
                <Text style={{ color: theme.primary }}>✓</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </Modal>
  );

  // ========== RENDER PRINCIPAL ==========

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <StatusBar style={isDarkMode ? 'light' : 'dark'} />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
            Carregando matrículas...
          </Text>
        </View>
      </View>
    );
  }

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
          Matrículas
        </Text>

        <TouchableOpacity style={styles.themeButton} onPress={toggleTheme}>
          <Text style={{ fontSize: 20 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.primary}
          />
        }
      >
        {/* Estatísticas */}
        <View style={styles.statsContainer}>
          <View style={[styles.statCard, { backgroundColor: theme.card }]}>
            <Text style={[styles.statNumber, { color: theme.primary }]}>{stats.total}</Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Total</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: theme.card }]}>
            <Text style={[styles.statNumber, { color: theme.success }]}>{stats.ativos}</Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Ativos</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: theme.card }]}>
            <Text style={[styles.statNumber, { color: theme.warning }]}>{stats.vencendo}</Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Vencendo</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: theme.card }]}>
            <Text style={[styles.statNumber, { color: theme.danger }]}>{stats.vencidos}</Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Vencidos</Text>
          </View>
        </View>

        {/* Busca e Filtros */}
        <View style={styles.searchFilterContainer}>
          <View style={[styles.searchContainer, { backgroundColor: theme.card }]}>
            <Text style={styles.searchIcon}>🔍</Text>
            <TextInput
              style={[styles.searchInput, { color: theme.text }]}
              placeholder="Buscar por aluno ou plano..."
              placeholderTextColor={theme.textSecondary}
              value={searchText}
              onChangeText={setSearchText}
            />
          </View>

          <TouchableOpacity
            style={[
              styles.filterButton,
              { backgroundColor: statusFilter !== 'todos' ? theme.primary : theme.card }
            ]}
            onPress={() => setShowFilterModal(true)}
          >
            <Text style={{
              color: statusFilter !== 'todos' ? '#fff' : theme.text,
              fontSize: 16,
            }}>
              ⚙️
            </Text>
          </TouchableOpacity>
        </View>

        {/* Filtro ativo */}
        {statusFilter !== 'todos' && (
          <View style={[styles.activeFilterContainer, { backgroundColor: theme.primary + '15' }]}>
            <Text style={[styles.activeFilterText, { color: theme.primary }]}>
              Filtro: {getStatusLabel(statusFilter)}
            </Text>
            <TouchableOpacity onPress={() => setStatusFilter('todos')}>
              <Text style={{ color: theme.primary, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Lista de Matrículas */}
        {filteredMatriculas.length > 0 ? (
          filteredMatriculas.map(renderMatriculaCard)
        ) : (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>📋</Text>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              Nenhuma matrícula encontrada
            </Text>
            <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
              {searchText || statusFilter !== 'todos'
                ? 'Tente ajustar os filtros de busca'
                : 'Crie uma nova matrícula para começar'
              }
            </Text>
          </View>
        )}

        {/* Botão de Nova Matrícula */}
        <TouchableOpacity
          style={[styles.newButton, { backgroundColor: theme.primary }]}
          onPress={() => navigation.navigate('MatricularAlunoScreen')}
        >
          <Text style={styles.newButtonText}>+ Nova Matrícula</Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Modais */}
      {renderDetailModal()}
      {renderEditModal()}
      {renderFilterModal()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 16,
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

  // Loading
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },

  // Scroll
  scrollView: {
    flex: 1,
  },

  scrollContent: {
    padding: 20,
  },

  // Stats
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },

  statCard: {
    flex: 1,
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginHorizontal: 4,
  },

  statNumber: {
    fontSize: 24,
    fontWeight: 'bold',
  },

  statLabel: {
    fontSize: 11,
    marginTop: 4,
  },

  // Search & Filter
  searchFilterContainer: {
    flexDirection: 'row',
    marginBottom: 16,
    gap: 10,
  },

  searchContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
  },

  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },

  searchInput: {
    flex: 1,
    fontSize: 16,
  },

  filterButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  activeFilterContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
  },

  activeFilterText: {
    fontSize: 14,
    fontWeight: '600',
  },

  // Card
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

  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },

  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },

  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },

  avatarPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },

  cardHeaderInfo: {
    marginLeft: 12,
    flex: 1,
  },

  alunoNome: {
    fontSize: 16,
    fontWeight: 'bold',
  },

  planoNome: {
    fontSize: 13,
    marginTop: 2,
  },

  cardHeaderRight: {
    alignItems: 'flex-end',
    gap: 4,
  },

  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },

  statusBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },

  urgenciaBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },

  urgenciaBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#fff',
  },

  cardBody: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(128, 128, 128, 0.2)',
    paddingTop: 12,
  },

  cardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  cardInfo: {
    alignItems: 'center',
  },

  cardLabel: {
    fontSize: 11,
    marginBottom: 4,
  },

  cardValue: {
    fontSize: 13,
    fontWeight: '600',
  },

  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 12,
    gap: 8,
  },

  aulasRestantesContainer: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },

  aulasRestantesText: {
    fontSize: 12,
    fontWeight: '600',
  },

  horariosCountBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },

  horariosCountText: {
    fontSize: 12,
    fontWeight: '600',
  },

  // Alert Box
  alertBox: {
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
    alignItems: 'center',
  },

  alertText: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 12,
  },

  alertButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },

  alertButtonText: {
    color: '#fff',
    fontWeight: '600',
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },

  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    maxHeight: '90%',
  },

  filterModalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
  },

  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },

  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },

  modalSubtitle: {
    fontSize: 14,
    marginBottom: 16,
  },

  modalCloseButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalCloseText: {
    fontSize: 20,
    fontWeight: '600',
  },

  modalScroll: {
    maxHeight: 400,
  },

  // Detail section
  detailSection: {
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },

  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },

  detailSectionTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },

  editButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },

  editButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },

  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  detailAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },

  detailAvatarPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },

  detailAvatarText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
  },

  detailInfo: {
    marginLeft: 12,
    flex: 1,
  },

  detailName: {
    fontSize: 16,
    fontWeight: 'bold',
  },

  detailEmail: {
    fontSize: 13,
    marginTop: 2,
  },

  detailGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },

  detailGridItem: {
    width: '50%',
    marginBottom: 8,
  },

  detailGridLabel: {
    fontSize: 11,
    marginBottom: 4,
  },

  detailGridValue: {
    fontSize: 14,
    fontWeight: '500',
  },

  // Horarios
  horarioItem: {
    padding: 12,
    borderLeftWidth: 3,
    marginBottom: 8,
    borderRadius: 4,
  },

  horarioDia: {
    fontSize: 14,
    fontWeight: '600',
  },

  horarioTime: {
    fontSize: 13,
    marginTop: 2,
  },

  horarioInstrutora: {
    fontSize: 12,
    marginTop: 2,
  },

  emptyHorarios: {
    fontSize: 14,
    fontStyle: 'italic',
  },

  diasRestantesBox: {
    marginTop: 8,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },

  diasRestantesText: {
    fontSize: 14,
    fontWeight: '600',
  },

  statusBox: {
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },

  statusBoxText: {
    fontSize: 16,
    fontWeight: 'bold',
  },

  observacoesText: {
    fontSize: 14,
    lineHeight: 20,
  },

  // Actions
  actionsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
    gap: 8,
    flexWrap: 'wrap',
  },

  actionButton: {
    flex: 1,
    minWidth: '30%',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
  },

  deleteButton: {
    flex: 1,
    minWidth: '100%',
  },

  actionButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },

  // Instrutora Section (Edit Modal)
  instrutoraSection: {
    marginBottom: 16,
  },

  instrutoraHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
  },

  instrutoraAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },

  instrutoraAvatarPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },

  instrutoraIniciais: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#fff',
  },

  instrutoraInfoHeader: {
    marginLeft: 12,
  },

  instrutoraNome: {
    fontSize: 16,
    fontWeight: '600',
  },

  instrutoraHorariosCount: {
    fontSize: 12,
    marginTop: 2,
  },

  horarioSelectItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },

  horarioSelectInfo: {
    flex: 1,
  },

  horarioSelectDia: {
    fontSize: 14,
    fontWeight: '600',
  },

  horarioSelectTime: {
    fontSize: 13,
    marginTop: 2,
  },

  horarioSelectVagas: {
    fontSize: 11,
    marginTop: 4,
  },

  horarioCheck: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },

  horarioCheckText: {
    color: '#fff',
    fontWeight: 'bold',
  },

  selectionSummary: {
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8,
  },

  selectionSummaryText: {
    fontSize: 14,
    fontWeight: '600',
  },

  editActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },

  editActionButton: {
    flex: 1,
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
  },

  editActionButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },

  // Filter options
  filterOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
  },

  filterOptionText: {
    fontSize: 16,
  },

  // Empty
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
  },

  // New button
  newButton: {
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

  newButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
});
