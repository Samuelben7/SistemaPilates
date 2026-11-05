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
  Share,
  Switch,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { useFocusEffect } from '@react-navigation/native';
import { databaseService, syncService } from '../services/database';
import {
  resolveFotoUrl,
  fetchList,
  fetchDetail,
  createResource,
  patchResource,
  deleteResource,
  apiPost,
} from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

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
  // Cobrança Asaas — 'rapida' (link, aluno preenche) | 'avulsa' | 'recorrente'
  const [cobrancaLoading, setCobrancaLoading] = useState(false);
  const [cobrancaModo, setCobrancaModo] = useState('rapida');
  const [statusLoading, setStatusLoading] = useState(false);
  const [cobrancaStatus, setCobrancaStatus] = useState(null);
  const [asaasAtivo, setAsaasAtivo] = useState(false);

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


  const CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 horas
  const CACHE_KEY = '@matriculas_last_fetch';

  // Recarregar quando a tela ganhar foco
  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [])
  );

  /**
   * Carrega dados do banco local (SQLite)
   */
  const loadDataFromLocal = async () => {
    try {
      console.log('🌐 Carregando dados da API (sem cache local)...');

      // Tudo DIRETO da API, escopado por estúdio.
      const eid = await AsyncStorage.getItem('@estudioId');
      const p = eid ? { estudio_id: eid, estudio: eid } : null;
      const [mpRes, planosRes, instrRes, atribRes, mhRes, asaasRes, regrasRes] = await Promise.all([
        fetchList(API_ENDPOINTS.MATRICULAS_PLANO.BASE, p),
        fetchList(API_ENDPOINTS.PLANOS.BASE, p),
        fetchList(API_ENDPOINTS.INSTRUTORAS.BASE, p),
        fetchList(API_ENDPOINTS.ATRIBUICOES.BASE, p),
        fetchList('/matriculas/', p),
        fetchDetail('/finance/asaas-credential/'),
        eid ? fetchDetail(`/estudios/${eid}/regras/`) : Promise.resolve({ success: false }),
      ]);
      const matriculasLocal = mpRes.success ? (mpRes.data || []) : [];
      const planosLocal = planosRes.success ? (planosRes.data || []) : [];
      const instrutorasLocal = instrRes.success ? (instrRes.data || []) : [];
      const atribuicoesLocal = atribRes.success ? (atribRes.data || []) : [];
      const matriculasHorariosLocal = mhRes.success ? (mhRes.data || []) : [];

      // Enriquecer matrículas com horários vinculados
      // CORREÇÃO: Apenas mostrar horários para matrículas ATIVAS
      const matriculasEnriquecidas = matriculasLocal.map(mat => {
        // Só vincular horários se a matrícula estiver ativa
        let horariosVinculados = [];

        if (mat.status === 'ativo') {
          // Buscar horários do aluno desta matrícula
          const horariosAluno = matriculasHorariosLocal.filter(mh =>
            String(mh.matricula_plano_id) === String(mat.id)
          );

          console.log(`🔍 Matrícula ${mat.id} (aluno ${mat.aluno_id}): ${horariosAluno.length} horários encontrados`);

          horariosVinculados = horariosAluno.map(mh => {
            const atrib = atribuicoesLocal.find(a => a.id === mh.atribuicao_id);
            const inst = instrutorasLocal.find(i => i.id === atrib?.instrutora_id);

            return {
              id: mh.id,
              atribuicao_id: mh.atribuicao_id,
              instrutora_id: atrib?.instrutora_id,
              instrutora_nome: inst ? `${inst.first_name || ''} ${inst.last_name || ''}`.trim() || inst.email : 'N/A',
              dia_nome: atrib?.dia_nome || 'N/A',
              horario_str: atrib?.horario_str || 'N/A',
            };
          });
        }

        return {
          ...mat,
          horarios_vinculados: horariosVinculados,
        };
      });

      setMatriculas(matriculasEnriquecidas);
      setPlanos(planosLocal);
      setInstrutoras(instrutorasLocal);
      setAtribuicoes(atribuicoesLocal);
      setMatriculasHorarios(matriculasHorariosLocal);
      setAsaasAtivo(
        !!(asaasRes.success && asaasRes.data) &&
        regrasRes.success &&
        regrasRes.data?.billing_mode === 'asaas'
      );

      console.log(`✅ Dados locais carregados: ${matriculasEnriquecidas.length} matrículas`);
    } catch (error) {
      console.error('❌ Erro ao carregar dados locais:', error);
    }
  };

  // Recarrega tudo da API (loadDataFromLocal já busca direto da API agora).
  const syncFromAPI = loadDataFromLocal;

  const loadData = async () => {
    try {
      setLoading(true);
      await loadDataFromLocal();
    } catch (error) {
      console.error('❌ Erro ao carregar dados:', error);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Pull-to-refresh
   */
  const onRefresh = async () => {
    setRefreshing(true);
    await loadDataFromLocal();
    setRefreshing(false);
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
    const result = await patchResource(`/matriculas_plano/${matriculaId}/`, {
      status: newStatus,
    });

    if (result.success) {
      await AsyncStorage.setItem('@agenda_instrutoras_needs_sync', 'true');
      Alert.alert('Sucesso', `Status alterado para ${getStatusLabel(newStatus)}`);
      onRefresh();
      setShowDetailModal(false);
    } else {
      Alert.alert('Erro', result.error || 'Falha ao alterar status');
    }
  };

  // Gera a cobrança Asaas da matrícula e oferece compartilhar o link com o aluno.
  const gerarCobranca = async (matricula) => {
    setCobrancaLoading(true);
    const res = await apiPost(`/finance/matriculas/${matricula.id}/cobranca`, {
      modo: cobrancaModo,
    });
    setCobrancaLoading(false);
    if (res.success && res.data?.invoice_url) {
      const link = res.data.invoice_url;
      const msg =
        res.data.modo === 'recorrente'
          ? 'Assinatura mensal criada. Compartilhe o link da 1ª cobrança com o aluno.'
          : res.data.modo === 'rapida'
          ? 'Link de cobrança criado — o aluno preenche os dados e paga. Compartilhe.'
          : 'Cobrança criada. Compartilhe o link com o aluno.';
      Alert.alert(
        'Cobrança criada ✅',
        msg,
        [
          { text: 'Fechar', style: 'cancel' },
          {
            text: 'Compartilhar',
            onPress: () =>
              Share.share({ message: `Olá ${matricula.aluno_nome}! Pague sua matrícula aqui: ${link}` }),
          },
        ]
      );
    } else if (res.success) {
      Alert.alert('Cobrança criada', 'Criada no Asaas, mas o link ainda não está disponível.');
    } else {
      Alert.alert('Ops', res.error || 'Não foi possível gerar a cobrança.');
    }
  };

  // Registro manual de pagamento (dinheiro/PIX fora do Asaas). A renovação
  // da vigência é feita pelo botão Renovar, com a nova data calculada no backend.
  const registrarPagamentoManual = async (matricula) => {
    Alert.alert(
      'Registrar pagamento manual',
      `Confirmar pagamento de R$ ${Number(matricula.valor_pago || 0).toFixed(2)} para ${matricula.aluno_nome}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar',
          onPress: async () => {
            const hoje = new Date().toISOString().split('T')[0];
            const res = await createResource('/finance/manual-payments/', {
              matricula_plano_id: matricula.id,
              valor: Number(matricula.valor_pago || 0),
              data_pagamento: hoje,
              metodo: 'dinheiro',
              observacoes: 'Pagamento registrado manualmente pelo estúdio',
            });
            if (res.success) {
              Alert.alert('Pagamento registrado ✅', 'Agora use Renovar para estender a vigência.');
              onRefresh();
            } else {
              Alert.alert('Ops', res.error || 'Não foi possível registrar o pagamento.');
            }
          },
        },
      ]
    );
  };

  // Consulta no Asaas se a cobrança da matrícula já foi paga (pull, sem webhook).
  const consultarStatusCobranca = async (matricula) => {
    setStatusLoading(true);
    setCobrancaStatus(null);
    const res = await fetchDetail(`/finance/matriculas/${matricula.id}/cobranca/status`);
    setStatusLoading(false);
    if (res.success) {
      setCobrancaStatus(res.data);
      if (!res.data?.tem_cobranca) {
        Alert.alert('Sem cobrança', 'Nenhuma cobrança Asaas foi gerada para esta matrícula ainda.');
      }
    } else {
      Alert.alert('Ops', res.error || 'Não foi possível consultar o status.');
    }
  };

  const executarRenovacao = async (matricula) => {
    const result = await apiPost(
      `/matriculas_plano/${matricula.id}/renovar/`,
      { valor_pago: matricula.valor_pago }
    );
    if (result.success) {
      Alert.alert('Sucesso', 'Matrícula renovada e valor lançado no financeiro.');
      onRefresh();
      setShowDetailModal(false);
    } else {
      Alert.alert('Erro', result.error || 'Falha ao renovar matrícula');
    }
  };

  const gerarCobrancaRenovacao = async (matricula, modo = 'rapida') => {
    setCobrancaLoading(true);
    const res = await apiPost(`/finance/matriculas/${matricula.id}/cobranca`, {
      modo,
      billing_type: modo === 'recorrente' ? 'CREDIT_CARD' : 'PIX',
    });
    setCobrancaLoading(false);
    if (res.success && res.data?.invoice_url) {
      const link = res.data.invoice_url;
      Alert.alert(
        modo === 'recorrente' ? 'Assinatura criada' : 'Cobrança criada',
        'O aluno deve pagar pelo link. A renovação será confirmada após o pagamento.',
        [
          { text: 'Fechar', style: 'cancel' },
          {
            text: 'Compartilhar',
            onPress: () => Share.share({ message: `Olá ${matricula.aluno_nome}! Pague sua renovação aqui: ${link}` }),
          },
        ]
      );
    } else if (res.success) {
      Alert.alert('Cobrança criada', 'O link ainda não está disponível.');
    } else {
      Alert.alert('Ops', res.error || 'Não foi possível gerar a cobrança.');
    }
  };

  const handleRenovar = (matricula) => {
    if (!asaasAtivo) {
      Alert.alert(
        'Renovar Matrícula',
        `Confirmar renovação de ${matricula.aluno_nome}? O valor total será lançado no financeiro.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Renovar', onPress: () => executarRenovacao(matricula) },
        ]
      );
      return;
    }
    Alert.alert(
      'Renovar Matrícula',
      'Como o aluno pagou?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Pagamento manual', onPress: () => executarRenovacao(matricula) },
        {
          text: 'Cobrar no Asaas',
          onPress: () => Alert.alert(
            'Cobrança Asaas',
            'Escolha a forma de cobrança. O cartão é sempre preenchido pelo aluno no checkout.',
            [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'PIX / link', onPress: () => gerarCobrancaRenovacao(matricula, 'rapida') },
              { text: 'Cartão recorrente', onPress: () => gerarCobrancaRenovacao(matricula, 'recorrente') },
            ]
          ),
        },
      ]
    );
  };

  // ========== EDITAR HORÁRIOS ==========

  const handleOpenEditModal = (matricula) => {
    const horariosAtuais = matricula.horarios_vinculados || [];

    const selecionados = horariosAtuais.map(h => ({
      id: h.atribuicao_id,
      matriculaHorarioId: h.id,
      instrutora_id: h.instrutora_id,
      instrutora_nome: h.instrutora_nome,
      dia_nome: h.dia_nome,
      horario_str: h.horario_str,
    }));

    setSelectedAtribuicoes(selecionados);
    // RN não empilha 2 modais: fecha o de detalhes antes de abrir o de edição,
    // senão "clica e não aparece nada".
    setShowDetailModal(false);
    setTimeout(() => setShowEditModal(true), 250);
  };

  const handleSaveHorarios = async () => {
    if (!selectedMatricula) return;

    setSaving(true);

    try {
      const alunoId = selectedMatricula.aluno_id;

      const horariosAtuais = selectedMatricula.horarios_vinculados || [];
      const atribuicoesAtuaisIds = horariosAtuais.map(h => h.atribuicao_id);
      const atribuicoesNovasIds = selectedAtribuicoes.map(a => a.id);

      const paraRemover = horariosAtuais.filter(h => !atribuicoesNovasIds.includes(h.atribuicao_id));
      const paraAdicionarIds = atribuicoesNovasIds.filter(id => !atribuicoesAtuaisIds.includes(id));

      const deletePromises = paraRemover.map(h =>
        deleteResource(`/matriculas/${h.id}/`)
      );

      const addPromises = paraAdicionarIds.map(atribuicaoId =>
        createResource('/matriculas/', {
          aluno: alunoId,
          atribuicao: atribuicaoId,
          matricula_plano: selectedMatricula.id,
        })
      );

      const results = await Promise.all([...deletePromises, ...addPromises]);
      const failed = results.find(result => !result.success);
      if (failed) {
        throw new Error(failed.error || 'Falha ao atualizar um dos horários');
      }

      // Forçar a proxima tela de agenda a sincronizar
      await AsyncStorage.setItem('@agenda_instrutoras_needs_sync', 'true');

      Alert.alert('Sucesso', 'Horários atualizados com sucesso!');
      setShowEditModal(false);
      setShowDetailModal(false);
      onRefresh(); // Força a atualização imediata da tela atual

    } catch (error) {
      console.error('Erro ao salvar horários:', error);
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
            const result = await deleteResource(
              `/matriculas_plano/${matricula.id}/`
            );

            if (result.success) {
              Alert.alert('Sucesso', 'Matrícula excluída com sucesso!');
              setShowDetailModal(false);
              onRefresh();
            } else {
              Alert.alert('Erro', result.error || 'Falha ao excluir matrícula');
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
            {matricula.aluno_foto_url ? (
              <Image source={{ uri: resolveFotoUrl(matricula.aluno_foto_url) }} style={styles.avatar} />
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
  // GlassSection: wrapper com gradiente roxo translúcido (vidro fosco)
  // + border hairline. Reaproveita o mesmo padrão visual das telas de
  // atribuição / nova matrícula.
  const GlassSection = ({ children, style }) => (
    <View style={[styles.glassSection, style]}>
      <LinearGradient
        colors={[
          isDarkMode ? 'rgba(168,85,247,0.18)' : 'rgba(255,255,255,0.7)',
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
            borderRadius: 14,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: isDarkMode
              ? 'rgba(168,85,247,0.30)'
              : 'rgba(0,0,0,0.08)',
          },
        ]}
        pointerEvents="none"
      />
      {children}
    </View>
  );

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
          <View style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}>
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
              <GlassSection>
                <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                  Aluno
                </Text>
                <View style={styles.detailRow}>
                  {selectedMatricula.aluno_foto_url ? (
                    <Image source={{ uri: resolveFotoUrl(selectedMatricula.aluno_foto_url) }} style={styles.detailAvatar} />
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
              </GlassSection>

              {/* Horários/Instrutoras */}
              <GlassSection>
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
              </GlassSection>

              {/* Cobrança via Asaas: só é oferecida no fluxo de Renovar. */}
              {!asaasAtivo && (
              <GlassSection>
                <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                  {asaasAtivo ? 'Cobrança (Asaas)' : 'Pagamento'}
                </Text>
                {asaasAtivo ? (
                  <Text style={{ color: theme.textSecondary, fontSize: 12, marginBottom: 10 }}>
                    Escolha como cobrar (cartão, PIX ou boleto).
                  </Text>
                ) : (
                  <Text style={{ color: theme.textSecondary, fontSize: 12, marginBottom: 10 }}>
                    O Asaas não está ativado. Use o registro de pagamento manual abaixo.
                  </Text>
                )}
                {asaasAtivo && (<>
                  {[
                    { k: 'rapida', t: '⚡ Cobrança rápida', d: 'Link — o aluno preenche os dados. Ótimo p/ anual/à vista.' },
                    { k: 'avulsa', t: '🧾 Cobrança manual', d: 'Cobrança única com os dados do aluno (precisa CPF/CNPJ).' },
                    { k: 'recorrente', t: '🔁 Assinatura mensal', d: 'Recorrente todo mês (só plano mensal; precisa CPF/CNPJ).' },
                  ].map((opt) => {
                  const sel = cobrancaModo === opt.k;
                  return (
                    <TouchableOpacity
                      key={opt.k}
                      onPress={() => setCobrancaModo(opt.k)}
                      style={{
                        borderWidth: 1.5,
                        borderColor: sel ? theme.primary : theme.border,
                        backgroundColor: sel ? theme.primary + '18' : 'transparent',
                        borderRadius: 12,
                        padding: 12,
                        marginBottom: 8,
                      }}
                    >
                      <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>{opt.t}</Text>
                      <Text style={{ color: theme.textSecondary, fontSize: 12, marginTop: 2 }}>{opt.d}</Text>
                    </TouchableOpacity>
                  );
                })}
                ])}
                <TouchableOpacity
                  style={[styles.editButton, { backgroundColor: theme.primary, alignSelf: 'stretch', alignItems: 'center', paddingVertical: 12, marginTop: 4 }]}
                  disabled={cobrancaLoading}
                  onPress={() => gerarCobranca(selectedMatricula)}
                >
                  {cobrancaLoading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={{ color: '#fff', fontWeight: '700' }}>
                      {cobrancaModo === 'recorrente' ? 'Criar assinatura' : 'Gerar cobrança e compartilhar'}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ alignSelf: 'stretch', alignItems: 'center', paddingVertical: 10, marginTop: 8, borderRadius: 12, borderWidth: 1.5, borderColor: theme.primary }}
                  disabled={statusLoading}
                  onPress={() => consultarStatusCobranca(selectedMatricula)}
                >
                  {statusLoading ? (
                    <ActivityIndicator color={theme.primary} />
                  ) : (
                    <Text style={{ color: theme.primary, fontWeight: '700' }}>Consultar pagamento</Text>
                  )}
                </TouchableOpacity>
                {cobrancaStatus?.tem_cobranca && (
                  <View style={{ marginTop: 10, alignItems: 'center' }}>
                    <Text style={{ color: cobrancaStatus.pago ? theme.success : theme.warning || '#ff9f0a', fontWeight: '800', fontSize: 15 }}>
                      {cobrancaStatus.pago ? '✅ Pago' : '⏳ Aguardando pagamento'}
                    </Text>
                    <Text style={{ color: theme.textSecondary, fontSize: 11, marginTop: 2 }}>
                      Status Asaas: {cobrancaStatus.status}
                    </Text>
                  </View>
                )}

                </>)}

                <TouchableOpacity
                  style={{ alignSelf: 'stretch', alignItems: 'center', paddingVertical: 11, marginTop: 10, borderRadius: 12, borderWidth: 1.5, borderColor: theme.success }}
                  onPress={() => registrarPagamentoManual(selectedMatricula)}
                >
                  <Text style={{ color: theme.success, fontWeight: '700' }}>Registrar pagamento manual</Text>
                </TouchableOpacity>
              </GlassSection>
              )}

              {/* Info do Plano */}
              <GlassSection>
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
              </GlassSection>

              {/* Vigência */}
              <GlassSection>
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
              </GlassSection>

              {/* Financeiro */}
              <GlassSection>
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
              </GlassSection>

              {/* Aulas (se rotativo) */}
              {selectedMatricula.plano_tipo === 'rotativo' && (
                <GlassSection>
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
                </GlassSection>
              )}

              {/* Status atual */}
              <GlassSection>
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
              </GlassSection>

              {/* Observações */}
              {selectedMatricula.observacoes && (
                <GlassSection>
                  <Text style={[styles.detailSectionTitle, { color: theme.primary }]}>
                    Observações
                  </Text>
                  <Text style={[styles.observacoesText, { color: theme.text }]}>
                    {selectedMatricula.observacoes}
                  </Text>
                </GlassSection>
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
          <View style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                Editar Horários e Instrutoras
              </Text>
              <TouchableOpacity
                onPress={() => setShowEditModal(false)}
                style={styles.modalCloseButton}
              >
                <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>X</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
              Selecione os horários e instrutoras para {selectedMatricula.aluno_nome}.
              Cada horário está sob uma instrutora — trocar o horário troca a instrutora.
            </Text>

            <ScrollView style={styles.modalScroll}>
              {instrutoras.map((instrutora) => {
                const nome = `${instrutora.first_name || ''} ${instrutora.last_name || ''}`.trim() || instrutora.email;
                const atribuicoesInstrutora = atribuicoes.filter(a => a.instrutora_id === instrutora.id);

                if (atribuicoesInstrutora.length === 0) return null;

                return (
                  <View key={instrutora.id} style={styles.instrutoraSection}>
                    <View style={[styles.instrutoraHeader, { backgroundColor: theme.primary + '10' }]}>
                      {instrutora.foto_perfil_url ? (
                        <Image source={{ uri: resolveFotoUrl(instrutora.foto_perfil_url) }} style={styles.instrutoraAvatar} />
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
      {isDarkMode && <AuroraLayer />}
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
    elevation: 0,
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

  // Detail section (wrapper — fundo é aplicado via <GlassSection>).
  glassSection: {
    padding: 16,
    borderRadius: 14,
    marginBottom: 12,
    overflow: 'hidden',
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
    elevation: 0,
  },

  newButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
});
