import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Dimensions,
  FlatList,
} from 'react-native';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { useFocusEffect, useNavigation } from '@react-navigation/native';


// Importar componentes e utilitarios otimizados
import {
  AlunoCard,
  AlunoModal,
  DIAS_SEMANA,
  DIAS_SEMANA_COMPLETO,
  MESES,
  BACKEND_DIA_MAP,
  MENSAGENS_STATUS,
  CACHE_KEYS,
} from '../components/Agenda';
import {
  isFeriado,
  isToday,
  formatTime,
  formatDateForAPI,
  getStatusColor,
  getSiglaStatus,
  getDaysInMonth,
  getWeekDays,
} from '../components/Agenda/utils';
import BottomTabBar from '../components/BottomTabBar';
import { fetchList, fetchDetail, apiGet, apiPost, resolveFotoUrl } from '../services/apiService';
import Avatar from '../components/Avatar';
import { API_ENDPOINTS } from '../config/api';
import { databaseService, agendaHelper, syncService } from '../services/database';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function AgendaInstrutoras({ navigation }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();

  // Estados principais
  const [instrutoras, setInstrutoras] = useState([]);
  const [selectedInstrutora, setSelectedInstrutora] = useState(null);
  const [agendaData, setAgendaData] = useState(null);
  const [matriculasPlano, setMatriculasPlano] = useState([]);
  const [diasEstudio, setDiasEstudio] = useState([]); // Dias de funcionamento do estudio

  // Estados de UI
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [viewMode, setViewMode] = useState('semanal'); // mensal, semanal, diario, lista
  const [filtroSemana, setFiltroSemana] = useState('estudio'); // 'estudio' ou 'instrutora'
  const [showInstrutoraModal, setShowInstrutoraModal] = useState(false);
  const [showAlunoModal, setShowAlunoModal] = useState(false);
  const [selectedAluno, setSelectedAluno] = useState(null);
  const [statusAula, setStatusAula] = useState('aguardando'); // Status atual da aula
  const [salvandoStatus, setSalvandoStatus] = useState(false);
  const [podeEditarStatus, setPodeEditarStatus] = useState(true); // Se pode editar o status
  const [carregandoStatus, setCarregandoStatus] = useState(false); // Loading ao buscar status
  const statusRequestRef = useRef(0);
  const [userTipo, setUserTipo] = useState(null); // 'estudio', 'instrutora', 'aluno'

  // Estados de navegacao temporal
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(new Date());

  // Tema estendido
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    warning: isDarkMode ? '#ff9f0a' : '#ff9500',
    success: isDarkMode ? '#30d158' : '#34c759',
    info: isDarkMode ? '#0a84ff' : '#007aff',
    purple: isDarkMode ? '#bf5af2' : '#af52de',
    orange: isDarkMode ? '#ff9f0a' : '#ff9500',
    teal: isDarkMode ? '#64d2ff' : '#5ac8fa',
  };

  useFocusEffect(
    useCallback(() => {
      loadInitialData();
    }, [])
  );

  useEffect(() => {
    if (selectedInstrutora) {
      loadAgendaInstrutora(selectedInstrutora.id);
    }
  }, [selectedInstrutora, currentDate]);

  /**
   * Pull-to-refresh: sincroniza dados com API (manual)
   */
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      console.log('🔄 Pull-to-refresh: Sincronizando com API...');

      // Buscar dados do usuário logado
      const user = JSON.parse(await AsyncStorage.getItem('@user'));

      if (user?.tipo === 'estudio') {
        // Sincronizar todos os dados do estúdio
        await syncService.syncEstudioData();
        // Marcar flag para forçar atualização da agenda
        await AsyncStorage.setItem('@agenda_instrutoras_needs_sync', 'true');
        // Recarregar dados locais
        await loadInitialData();
      } else if (user?.tipo === 'instrutora') {
        // Sincronizar dados da instrutora
        await syncService.syncInstrutoraData(user.user_id);
        // Marcar flag para forçar atualização da agenda
        await AsyncStorage.setItem('@agenda_instrutoras_needs_sync', 'true');
        // Recarregar agenda dos dados locais atualizados
        if (selectedInstrutora) {
          await loadAgendaInstrutora(selectedInstrutora.id);
        }
      }

      console.log('✅ Sincronização completa');
    } catch (error) {
      console.error('❌ Erro ao sincronizar:', error);
    } finally {
      setRefreshing(false);
    }
  };

  // ==========================================
  // FUNCOES DE CARREGAMENTO
  // ==========================================

  const loadInitialData = async () => {
    // Garante que a agenda sempre abra no dia atual, *reforçado*
    const today = new Date();
    setCurrentDate(today); // Força a data atual
    setSelectedDay(today); // Força o dia selecionado para o dia atual
    
    try {
      const userData = await AsyncStorage.getItem('@userData');
      const user = userData ? JSON.parse(userData) : null;

      // Salvar tipo de usuario
      setUserTipo(user?.tipo || null);

      // Se for aluno, carregar agenda do aluno
      if (user?.tipo === 'aluno') {
        // Para alunos, não mostra a agenda completa - apenas suas próprias aulas
        // Carregar matriculas do aluno
        const matriculasResult = await fetchList(`${API_ENDPOINTS.MATRICULAS_PLANO.BASE}ativas/`);

        if (matriculasResult.success) {
          setMatriculasPlano(matriculasResult.data);
        }
        setLoading(false);
        return;
      }

      // Se for instrutora: abre na PRÓPRIA agenda por padrão, mas também
      // carrega a lista do estúdio para poder visualizar outras agendas.
      if (user?.tipo === 'instrutora') {
        const eidInstr = await AsyncStorage.getItem('@estudioId');
        const instrRes = await fetchList(
          API_ENDPOINTS.INSTRUTORAS.BASE,
          eidInstr ? { estudio_id: eidInstr } : null
        );
        const instrutorasLoaded = instrRes.success ? (instrRes.data || []) : [];

        // Instrutora só gerencia a própria agenda — nunca mostra seletor de colegas.
        const eu =
          instrutorasLoaded.find((i) => String(i.id) === String(user.user_id)) || {
            id: user.user_id,
            email: user.email,
            first_name: user.first_name,
            last_name: user.last_name,
            foto_perfil_url: user.foto_perfil,
          };
        setInstrutoras([eu]);
        setSelectedInstrutora(eu);
        await loadAgendaInstrutora(eu.id);
      } else {
        // Se for estudio, carregar lista de instrutoras da API (escopado por estúdio)
        const eidAg = await AsyncStorage.getItem('@estudioId');
        const instrRes = await fetchList(
          API_ENDPOINTS.INSTRUTORAS.BASE,
          eidAg ? { estudio_id: eidAg } : null
        );
        const instrutorasLoaded = instrRes.success ? instrRes.data : [];
        setInstrutoras(instrutorasLoaded);

        // Selecionar primeira instrutora por padrao
        if (instrutorasLoaded.length > 0) {
          setSelectedInstrutora(instrutorasLoaded[0]);
        }
      }

      // Matrículas ativas + dias de funcionamento DIRETO da API (sem SQLite), por estúdio.
      const eidAg2 = await AsyncStorage.getItem('@estudioId');
      const pAg = eidAg2 ? { estudio_id: eidAg2, estudio: eidAg2 } : null;
      const [mpRes, diasRes] = await Promise.all([
        fetchList(API_ENDPOINTS.MATRICULAS_PLANO.BASE, pAg),
        fetchList(`${API_ENDPOINTS.DIAS.BASE}disponiveis/`, pAg),
      ]);
      const matriculasAtivas = (mpRes.success ? (mpRes.data || []) : []).filter(
        (m) => m.status === 'ativo'
      );
      setMatriculasPlano(matriculasAtivas);
      const diasAtivos = (diasRes.success ? (diasRes.data || []) : []).map((d) => d.dia_semana);
      setDiasEstudio(diasAtivos);

    } catch (error) {
      console.error('Erro ao carregar dados:', error);
      Alert.alert('Erro', 'Falha ao carregar dados');
      // Em caso de erro, ainda garantir que a data seja a de hoje
      setCurrentDate(today);
      setSelectedDay(today);
    } finally {
      setLoading(false);
      setRefreshing(false);
      // Última garantia de que as datas estão corretas ao finalizar
      setCurrentDate(today);
      setSelectedDay(today);
    }
  };

  const loadAgendaInstrutora = async (instrutoraId) => {
    // 100% API (sem SQLite/cache): busca a agenda completa do backend.
    try {
      const result = await fetchList(
        `${API_ENDPOINTS.INSTRUTORAS.DETAIL(instrutoraId)}agenda_completa/`
      );

      if (result.success && result.data) {
        setAgendaData({
          instrutora_id: instrutoraId,
          agenda: result.data.agenda || [],
          aulas_extras: result.data.aulas_extras || [],
          aulas_cedidas: result.data.aulas_cedidas || [],
          estatisticas: result.data.estatisticas || {},
        });
        console.log(`✅ Agenda da API: ${(result.data.agenda || []).length} dias`);
      } else {
        setAgendaData({ instrutora_id: instrutoraId, agenda: [], estatisticas: {} });
        console.warn('⚠️ Agenda vazia/erro:', result.error);
      }
    } catch (error) {
      console.error('❌ Erro ao carregar agenda:', error);
      Alert.alert('Erro', 'Falha ao carregar agenda');
    }
  };

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadInitialData();
  }, []);

  // ==========================================
  // FUNCOES AUXILIARES
  // ==========================================

  const getMatriculaPlanoAluno = (alunoId) => {
    // Esta função agora é mais um fallback, a lógica principal deve usar o ID direto
    return matriculasPlano.find(m => m.aluno_id === alunoId);
  };

  // Funcao para consultar status atual da aula
  // Aceita uma data opcional para quando chamado da view semanal
  // OTIMIZADO: Primeiro verifica cache local antes de fazer request
  const consultarStatusAula = async (aluno, horario, dataOverride = null) => {
    const requestId = ++statusRequestRef.current;
    setCarregandoStatus(true);
    setStatusAula('aguardando');
    setPodeEditarStatus(false);

    try {
      // Usa o matricula_plano_id que vem do aluno na agenda, que é o correto
      const matriculaPlanoId = aluno.matricula_plano_id;

      if (!matriculaPlanoId || !selectedInstrutora) {
        if (requestId === statusRequestRef.current) {
          setStatusAula('aguardando');
          setPodeEditarStatus(false);
        }
        return;
      }

      const dataParaUsar = dataOverride || selectedDay;
      const dataAula = formatDateForAPI(dataParaUsar);

      const params = {
        matricula_plano: matriculaPlanoId,
        instrutora: selectedInstrutora.id,
        data_aula: dataAula,
        horario_inicio: horario.inicio,
      };

      const result = await fetchList(`${API_ENDPOINTS.AULAS.BASE}consultar_status/`, params);

      // Ignora respostas antigas se o usuário já abriu outro dia/aluno.
      if (requestId !== statusRequestRef.current) return;

      if (result.success) {
        const status = result.data.status === 'nao_iniciada' ? 'aguardando' : result.data.status;
        setStatusAula(status);
        setPodeEditarStatus(!!result.data.pode_editar);
      } else {
        setStatusAula('aguardando');
        setPodeEditarStatus(false);
      }
    } catch (error) {
      if (requestId !== statusRequestRef.current) return;
      console.error('Erro ao consultar status:', error);
      setStatusAula('aguardando');
      setPodeEditarStatus(false);
    } finally {
      if (requestId === statusRequestRef.current) {
        setCarregandoStatus(false);
      }
    }
  };

  // Funcao para atualizar status da aula
  const atualizarStatusAula = async (status) => {
    if (!selectedAluno || !selectedAluno.horario) {
      Alert.alert('Erro', 'Dados do aluno ou horario nao encontrados');
      return;
    }

    setSalvandoStatus(true);

    try {
      // Pega o ID da matrícula do plano diretamente do aluno selecionado.
      // Este é o ID correto para o horário/plano específico.
      const matriculaPlanoId = selectedAluno.matricula_plano_id;

      if (!matriculaPlanoId) {
        Alert.alert('Erro', 'ID da matrícula do plano não foi encontrado no aluno selecionado.');
        setSalvandoStatus(false);
        return;
      }

      // Instrutora só altera status no dia da aula; dona pode corrigir qualquer dia.
      // Isso evita seleção acidental em outro dia e impacto financeiro indevido.
      const dataRefInstr = selectedAluno.dataAula || selectedDay;
      if (userTipo === 'instrutora') {
        const hojeInstr = new Date();
        const dInstr = new Date(dataRefInstr);
        if (
          dInstr.getFullYear() !== hojeInstr.getFullYear() ||
          dInstr.getMonth() !== hojeInstr.getMonth() ||
          dInstr.getDate() !== hojeInstr.getDate()
        ) {
          Alert.alert('Dia da aula', 'Você só pode alterar o status no dia da aula.');
          setSalvandoStatus(false);
          return;
        }
      }

      // Trava de data (espelha o backend): não marcar aulas de datas futuras COMO DADAS.
      // Só trava finalizada/nao_compareceu (aula "aconteceu"). Cancelamentos com
      // antecedência (ausencia_justificada/profissional) e "aguardando" são liberados
      // no futuro (é o fluxo de cancelar/repor).
      // instrutora: só hoje/passado. dona (estudio): até amanhã.
      const marcaComoDada = status === 'finalizada' || status === 'nao_compareceu';
      if (marcaComoDada && userTipo !== 'admin') {
        const dataReferencia = selectedAluno.dataAula || selectedDay;
        const hojeD = new Date(); hojeD.setHours(0, 0, 0, 0);
        const diaD = new Date(dataReferencia); diaD.setHours(0, 0, 0, 0);
        const limiteD = new Date(hojeD);
        if (userTipo === 'estudio') limiteD.setDate(limiteD.getDate() + 1);
        if (diaD > limiteD) {
          Alert.alert(
            'Data futura',
            userTipo === 'estudio'
              ? 'Você só pode dar aulas até amanhã. Marque no dia da aula ou depois.'
              : 'Não dá pra marcar aula futura como dada. Marque no dia da aula ou depois.'
          );
          setSalvandoStatus(false);
          return;
        }
      }

      const dataReferencia = selectedAluno.dataAula || selectedDay;
      const dataAula = formatDateForAPI(dataReferencia);

      const result = await apiPost(`${API_ENDPOINTS.AULAS.BASE}registrar_aula/`, {
        matricula_plano: matriculaPlanoId, // USA O ID CORRETO
        atribuicao: selectedAluno.horario.atribuicao_id,
        instrutora_id: selectedInstrutora?.id,
        data_aula: dataAula,
        horario_inicio: selectedAluno.horario.inicio,
        horario_fim: selectedAluno.horario.fim,
        status: status,
      });

      if (result.success) {
        setStatusAula(status);
        // A dona pode continuar corrigindo o status; a instrutora só registra.
        setPodeEditarStatus(userTipo === 'estudio' || userTipo === 'admin');
        Alert.alert('Sucesso', MENSAGENS_STATUS[status] || 'Status atualizado');
      } else {
        Alert.alert('Erro', result.error || 'Erro ao atualizar status');
      }
    } catch (error) {
      console.error('Erro ao atualizar status:', error);
      Alert.alert('Erro', 'Falha ao atualizar status da aula');
    } finally {
      setSalvandoStatus(false);
    }
  };

  // NOTA: getStatusColor e getSiglaStatus agora sao importados de ../components/Agenda/utils
  // Usar como: getStatusColor(status, theme) e getSiglaStatus(status)

  const getDaysInMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDay = firstDay.getDay();

    const days = [];

    // Dias do mes anterior
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startingDay - 1; i >= 0; i--) {
      days.push({
        day: prevMonthLastDay - i,
        isCurrentMonth: false,
        date: new Date(year, month - 1, prevMonthLastDay - i),
      });
    }

    // Dias do mes atual
    for (let i = 1; i <= daysInMonth; i++) {
      days.push({
        day: i,
        isCurrentMonth: true,
        date: new Date(year, month, i),
      });
    }

    // Dias do proximo mes
    const remainingDays = 42 - days.length; // 6 semanas
    for (let i = 1; i <= remainingDays; i++) {
      days.push({
        day: i,
        isCurrentMonth: false,
        date: new Date(year, month + 1, i),
      });
    }

    return days;
  };

  const getWeekDays = (date) => {
    const day = date.getDay();
    const diff = date.getDate() - day;
    const sunday = new Date(date.getFullYear(), date.getMonth(), diff);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(sunday);
      d.setDate(sunday.getDate() + i);
      days.push(d);
    }
    return days;
  };

  // Retorna os dias da semana baseado no filtro selecionado
  const getWeekDaysFiltered = (date) => {
    const allDays = getWeekDays(date);

    // Filtro "estudio" - mostra os dias de funcionamento do estudio
    if (filtroSemana === 'estudio') {
      // Se nao tem dados de dias do estudio, retorna todos os dias
      if (!diasEstudio || diasEstudio.length === 0) return allDays;

      return allDays.filter(d => {
        const jsDay = d.getDay(); // JS: 0=Domingo, 1=Segunda, ..., 6=Sabado
        // Converter para formato backend: 0=Segunda, ..., 6=Domingo
        const backendDay = jsDay === 0 ? 6 : jsDay - 1;
        return diasEstudio.includes(backendDay);
      });
    }

    // Filtro "instrutora" - mostra apenas os dias que a instrutora trabalha
    if (filtroSemana === 'instrutora') {
      // Se nao tem dados de agenda, retorna todos os dias
      if (!agendaData?.agenda) return allDays;

      // Pega os dias que a instrutora tem horarios atribuidos
      const diasInstrutora = [
        ...agendaData.agenda
          .filter(d => d.horarios && d.horarios.length > 0)
          .map(d => d.dia_semana),
        ...(agendaData.aulas_extras || []).map((e) => {
          const [y, m, dd] = (e.data || '').split('-').map(Number);
          const dt = new Date(y, m - 1, dd);
          const jsDay = dt.getDay();
          return jsDay === 0 ? 6 : jsDay - 1;
        }),
      ];

      return allDays.filter(d => {
        const jsDay = d.getDay();
        const backendDay = jsDay === 0 ? 6 : jsDay - 1;
        return diasInstrutora.includes(backendDay);
      });
    }

    // Fallback - retorna todos os dias
    return allDays;
  };

  const getHorariosForDay = (date) => {
    if (!agendaData?.agenda) return [];

    const dayOfWeek = date.getDay();
    const backendDayOfWeek = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

    const diaAgenda = agendaData.agenda.find(d => d.dia_semana === backendDayOfWeek);

    // Clonar os horários para não modificar o estado original. Se não houver
    // grade fixa nesse dia, ainda pode haver aula pontual de substituição/reposição.
    const horariosDoDia = diaAgenda
      ? JSON.parse(JSON.stringify(diaAgenda.horarios))
      : [];

    // Para cada horário, filtrar os alunos cuja matrícula ainda está ativa na data específica
    horariosDoDia.forEach(horario => {
      if (horario.alunos_matriculados) {
        horario.alunos_matriculados = horario.alunos_matriculados.filter(aluno => {
          // Filtra pela data de fim (lógica existente)
          if (!aluno.data_fim) return false;
          const dataFimAluno = new Date(`${aluno.data_fim}T23:59:59`);
          if (!(date <= dataFimAluno)) {
            return false;
          }

          // NOVO: Filtra por aulas_restantes para planos 'rotativo'
          if (aluno.plano_tipo === 'rotativo') {
            // Só mostra o aluno se ainda tiver aulas restantes
            return aluno.aulas_restantes > 0;
          }

          // Para planos 'fixo', apenas a data de fim é relevante (já tratada acima)
          return true; // Mantém o aluno se todas as condições anteriores forem atendidas
        });
      }
    });

    // Aulas pontuais de substituição/reposição: aparecem só na data real,
    // nunca como se fossem parte da grade fixa da instrutora.
    const dataKey = formatDateForAPI(date);
    const extras = (agendaData.aulas_extras || [])
      .filter((e) => e.data === dataKey)
      .map((e) => ({ ...e, extra: true }));

    // A grade fixa da própria instrutora fica vermelha e somente leitura
    // quando aquela aula foi cedida por substituição/reposição.
    horariosDoDia.forEach((h) => {
      const cedida = (agendaData.aulas_cedidas || []).some((c) => {
        if (c.data !== dataKey) return false;
        if (c.atribuicao_id && h.atribuicao_id && c.atribuicao_id !== h.atribuicao_id) return false;
        if (c.horario_inicio && !h.inicio.startsWith(c.horario_inicio.slice(0, 5))) return false;
        return true;
      });
      if (cedida) {
        h.somenteLeitura = true;
        h.cedida = true;
      }
    });

    // Retornar apenas os horários que ainda têm alunos após a filtragem
    const recorrentes = horariosDoDia.filter(
      (h) => h.alunos_matriculados && h.alunos_matriculados.length > 0
    );
    return [...recorrentes, ...extras];
  };

  const hasAulasOnDay = (date) => {
    return getHorariosForDay(date).length > 0;
  };

  const getTotalAlunosOnDay = (date) => {
    const horarios = getHorariosForDay(date);
    return horarios.reduce((acc, h) => acc + (h.alunos_matriculados?.length || 0), 0);
  };

  const navigateMonth = (direction) => {
    const newDate = new Date(currentDate);
    newDate.setMonth(currentDate.getMonth() + direction);
    setCurrentDate(newDate);
  };

  const navigateWeek = (direction) => {
    const newDate = new Date(currentDate);
    newDate.setDate(currentDate.getDate() + (7 * direction));
    setCurrentDate(newDate);
  };

  const navigateDay = (direction) => {
    const newDate = new Date(selectedDay);
    newDate.setDate(selectedDay.getDate() + direction);
    setSelectedDay(newDate);
  };

  const isToday = (date) => {
    const today = new Date();
    return date.getDate() === today.getDate() &&
           date.getMonth() === today.getMonth() &&
           date.getFullYear() === today.getFullYear();
  };

  const formatTime = (inicio, fim) => {
    const formatTimeStr = (time) => {
      if (typeof time === 'string') return time.substring(0, 5);
      return time;
    };
    return `${formatTimeStr(inicio)} - ${formatTimeStr(fim)}`;
  };

  // ==========================================
  // COMPONENTES DE VISUALIZACAO
  // ==========================================

  // Seletor de modo de visualizacao
  const renderViewModeSelector = () => (
    <View style={[styles.viewModeContainer, { backgroundColor: theme.card }]}>
      {[
        { key: 'mensal', label: 'Mes', icon: '📅' },
        { key: 'semanal', label: 'Semana', icon: '📊' },
        { key: 'diario', label: 'Dia', icon: '📋' },
        { key: 'lista', label: 'Lista', icon: '📝' },
      ].map((mode) => (
        <TouchableOpacity
          key={mode.key}
          style={[
            styles.viewModeButton,
            viewMode === mode.key && { backgroundColor: theme.primary },
          ]}
          onPress={() => setViewMode(mode.key)}
        >
          <Text style={styles.viewModeIcon}>{mode.icon}</Text>
          <Text
            style={[
              styles.viewModeText,
              { color: viewMode === mode.key ? '#fff' : theme.textSecondary },
            ]}
          >
            {mode.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  // Card do Aluno
  const renderAlunoCard = (aluno, horario, showHorario = true, dataOverride = null) => {
    const planoNome = aluno.plano_nome;
    const iniciais = aluno.first_name && aluno.last_name
      ? `${aluno.first_name[0]}${aluno.last_name[0]}`.toUpperCase()
      : aluno.email[0].toUpperCase();
    const somenteLeitura = !!horario?.somenteLeitura;

    return (
      <TouchableOpacity
        key={`${aluno.id}-${horario?.id || 'list'}`}
        disabled={somenteLeitura}
        style={[
          styles.alunoCard,
          { backgroundColor: somenteLeitura ? theme.danger + '12' : theme.card },
          somenteLeitura && { borderWidth: 1, borderColor: theme.danger, opacity: 0.9 },
        ]}
        onPress={() => {
          const dataAula = dataOverride || selectedDay;
          setSelectedDay(dataAula);
          setSelectedAluno({ ...aluno, horario, planoNome, dataAula });
          setShowAlunoModal(true);
          // Consultar status real da aula na data correta
          if (horario) {
            consultarStatusAula(aluno, horario, dataAula);
          }
        }}
        activeOpacity={0.7}
      >
        {/* Foto do aluno */}
        {aluno.foto_perfil_url ? (
          <Image
            source={{ uri: resolveFotoUrl(aluno.foto_perfil_url) }}
            style={styles.alunoFoto}
          />
        ) : (
          <View style={[styles.alunoFotoPlaceholder, { backgroundColor: theme.primary }]}>
            <Text style={styles.alunoIniciais}>{iniciais}</Text>
          </View>
        )}

        {/* Info do aluno */}
        <View style={styles.alunoInfo}>
          <Text style={[styles.alunoNome, { color: theme.text }]} numberOfLines={1}>
            {aluno.first_name} {aluno.last_name}
          </Text>

          {/* Plano */}
          <View style={[styles.planoBadge, { backgroundColor: theme.purple + '20' }]}>
            <Text style={[styles.planoText, { color: theme.purple }]} numberOfLines={1}>
              {planoNome}
            </Text>
          </View>

          {/* Horario */}
          {showHorario && horario && (
            <Text style={[styles.alunoHorario, { color: theme.textSecondary }]}>
              {formatTime(horario.inicio, horario.fim)}
            </Text>
          )}
          {somenteLeitura && (
            <Text style={{ color: theme.danger, fontSize: 10, fontWeight: '800', marginTop: 3 }}>
              SUBSTITUÍDA · somente leitura
            </Text>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  // Visualizacao Mensal
  const renderMonthlyView = () => {
    const days = getDaysInMonth(currentDate);

    return (
      <View style={styles.monthlyContainer}>
        {/* Navegacao do mes */}
        <View style={styles.navigationHeader}>
          <TouchableOpacity
            style={[styles.navButton, { backgroundColor: theme.card }]}
            onPress={() => navigateMonth(-1)}
          >
            <Text style={[styles.navButtonText, { color: theme.text }]}>{'‹'}</Text>
          </TouchableOpacity>

          <Text style={[styles.navigationTitle, { color: theme.text }]}>
            {MESES[currentDate.getMonth()]} {currentDate.getFullYear()}
          </Text>

          <TouchableOpacity
            style={[styles.navButton, { backgroundColor: theme.card }]}
            onPress={() => navigateMonth(1)}
          >
            <Text style={[styles.navButtonText, { color: theme.text }]}>{'›'}</Text>
          </TouchableOpacity>
        </View>

        {/* Cabecalho dos dias da semana */}
        <View style={styles.weekHeader}>
          {DIAS_SEMANA.map((dia, index) => (
            <View key={index} style={styles.weekHeaderCell}>
              <Text style={[styles.weekHeaderText, { color: theme.textSecondary }]}>
                {dia}
              </Text>
            </View>
          ))}
        </View>

        {/* Grid do calendario */}
        <View style={styles.monthGrid}>
          {days.map((dayInfo, index) => {
            const hasAulas = hasAulasOnDay(dayInfo.date);
            const totalAlunos = getTotalAlunosOnDay(dayInfo.date);
            const isSelected = dayInfo.date.toDateString() === selectedDay.toDateString();
            const isTodayDate = isToday(dayInfo.date);
            const feriado = isFeriado(dayInfo.date);

            return (
              <TouchableOpacity
                key={index}
                style={[
                  styles.monthDayCell,
                  !dayInfo.isCurrentMonth && styles.monthDayCellOther,
                  isSelected && { backgroundColor: theme.primary + '20', borderColor: theme.primary },
                  isTodayDate && { borderColor: theme.info, borderWidth: 2 },
                  feriado && dayInfo.isCurrentMonth && { backgroundColor: theme.danger + '15' },
                ]}
                onPress={() => {
                  setSelectedDay(dayInfo.date);
                  if (hasAulas) {
                    setViewMode('diario');
                  }
                }}
              >
                <Text
                  style={[
                    styles.monthDayText,
                    { color: dayInfo.isCurrentMonth ? theme.text : theme.textSecondary },
                    isTodayDate && { color: theme.info, fontWeight: 'bold' },
                    feriado && dayInfo.isCurrentMonth && { color: theme.danger, fontWeight: 'bold' },
                  ]}
                >
                  {dayInfo.day}
                </Text>

                {feriado && dayInfo.isCurrentMonth ? (
                  <View style={[styles.dayIndicator, { backgroundColor: theme.danger }]}>
                    <Text style={styles.dayIndicatorText}>{hasAulas ? totalAlunos : '!'}</Text>
                  </View>
                ) : hasAulas ? (
                  <View style={[styles.dayIndicator, { backgroundColor: theme.success }]}>
                    <Text style={styles.dayIndicatorText}>{totalAlunos}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Legenda */}
        <View style={[styles.legendContainer, { backgroundColor: theme.card }]}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: theme.success }]} />
            <Text style={[styles.legendText, { color: theme.textSecondary }]}>
              Dias com aulas
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: theme.danger }]} />
            <Text style={[styles.legendText, { color: theme.textSecondary }]}>
              Feriado
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: theme.info }]} />
            <Text style={[styles.legendText, { color: theme.textSecondary }]}>
              Hoje
            </Text>
          </View>
        </View>
      </View>
    );
  };

  // Visualizacao Semanal
  const renderWeeklyView = () => {
    const weekDays = getWeekDaysFiltered(currentDate);

    return (
      <View style={styles.weeklyContainer}>
        {/* Navegacao da semana */}
        <View style={styles.navigationHeader}>
          <TouchableOpacity
            style={[styles.navButton, { backgroundColor: theme.card }]}
            onPress={() => navigateWeek(-1)}
          >
            <Text style={[styles.navButtonText, { color: theme.text }]}>{'‹'}</Text>
          </TouchableOpacity>

          <Text style={[styles.navigationTitle, { color: theme.text }]}>
            {MESES[currentDate.getMonth()]} {currentDate.getFullYear()}
          </Text>

          <TouchableOpacity
            style={[styles.navButton, { backgroundColor: theme.card }]}
            onPress={() => navigateWeek(1)}
          >
            <Text style={[styles.navButtonText, { color: theme.text }]}>{'›'}</Text>
          </TouchableOpacity>
        </View>

        {/* Filtro de dias */}
        <View style={[styles.filtroContainer, { backgroundColor: theme.card }]}>
          <TouchableOpacity
            style={[
              styles.filtroButton,
              filtroSemana === 'estudio' && { backgroundColor: theme.primary },
            ]}
            onPress={() => setFiltroSemana('estudio')}
          >
            <Text style={[
              styles.filtroButtonText,
              { color: filtroSemana === 'estudio' ? '#fff' : theme.textSecondary },
            ]}>
              Dias do Estudio
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filtroButton,
              filtroSemana === 'instrutora' && { backgroundColor: theme.primary },
            ]}
            onPress={() => setFiltroSemana('instrutora')}
          >
            <Text style={[
              styles.filtroButtonText,
              { color: filtroSemana === 'instrutora' ? '#fff' : theme.textSecondary },
            ]}>
              Dias da Instrutora
            </Text>
          </TouchableOpacity>
        </View>

        {/* Cabecalho dos dias */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.weekDaysHeader}>
            {weekDays.map((date) => {
              const isTodayDate = isToday(date);
              const hasAulas = hasAulasOnDay(date);
              const isSelected = date.toDateString() === selectedDay.toDateString();
              const feriado = isFeriado(date);
              const dateKey = `header-${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${filtroSemana}`;

              return (
                <TouchableOpacity
                  key={dateKey}
                  style={[
                    styles.weekDayHeaderCell,
                    { backgroundColor: theme.card },
                    isSelected && { backgroundColor: theme.primary + '30', borderColor: theme.primary },
                    isTodayDate && { borderColor: theme.info, borderWidth: 2 },
                    feriado && { borderColor: theme.danger, borderWidth: 2 },
                  ]}
                  onPress={() => setSelectedDay(date)}
                >
                  <Text style={[
                    styles.weekDayName,
                    { color: theme.textSecondary },
                    feriado && { color: theme.danger, fontWeight: 'bold' },
                  ]}>
                    {DIAS_SEMANA[date.getDay()]}
                  </Text>
                  <Text
                    style={[
                      styles.weekDayNumber,
                      { color: theme.text },
                      isTodayDate && { color: theme.info },
                      feriado && { color: theme.danger },
                    ]}
                  >
                    {date.getDate()}
                  </Text>
                  {feriado ? (
                    <View style={[styles.weekDayDot, { backgroundColor: theme.danger }]} />
                  ) : hasAulas ? (
                    <View style={[styles.weekDayDot, { backgroundColor: theme.success }]} />
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>

        {/* Conteudo da semana */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.weekContentContainer}
          nestedScrollEnabled={true}
        >
          <View style={styles.weekContent}>
            {weekDays.map((date) => {
              const horarios = getHorariosForDay(date);
              const feriado = isFeriado(date);
              const dateKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${filtroSemana}`;

              return (
                <View key={dateKey} style={styles.weekDayColumn}>
                  {/* Cabecalho com dia da semana + data */}
                  <View style={[
                    styles.weekColumnHeader,
                    { backgroundColor: feriado ? theme.danger + '20' : theme.primary + '10' }
                  ]}>
                    <Text style={[
                      styles.weekColumnHeaderText,
                      { color: feriado ? theme.danger : theme.text }
                    ]}>
                      {DIAS_SEMANA[date.getDay()]} {date.getDate()}
                    </Text>
                    {feriado && (
                      <Text style={[styles.weekColumnFeriadoText, { color: theme.danger }]}>
                        {feriado.nome}
                      </Text>
                    )}
                  </View>

                  {horarios.length > 0 ? (
                    horarios.map((horario, horarioIndex) => (
                      <View
                        key={horarioIndex}
                        style={[
                          styles.weekHorarioCard,
                          { backgroundColor: horario.extra ? theme.warning + '12' : theme.card },
                          horario.extra && { borderWidth: 1.5, borderColor: theme.warning },
                          feriado && { borderLeftWidth: 3, borderLeftColor: theme.danger },
                        ]}
                      >
                        <View style={[
                          styles.weekHorarioHeader,
                          { backgroundColor: horario.extra ? theme.warning + '25' : (feriado ? theme.danger + '20' : theme.primary + '20') }
                        ]}>
                          <Text style={[
                            styles.weekHorarioTime,
                            { color: horario.extra ? theme.warning : (feriado ? theme.danger : theme.primary) }
                          ]}>
                            {formatTime(horario.inicio, horario.fim)}
                          </Text>
                          <Text style={[styles.weekHorarioCount, { color: theme.textSecondary }]}>
                            {horario.alunos_matriculados?.length || 0} aluno(s)
                          </Text>
                        </View>
                        {horario.extra ? (
                          <Text style={{ color: theme.warning, fontSize: 9, fontWeight: '800', paddingHorizontal: 6, marginTop: 3 }}>
                            {horario.substituicao ? 'SUBSTITUIÇÃO' : 'REPOSIÇÃO'} · somente neste dia
                          </Text>
                        ) : null}

                        {horario.alunos_matriculados?.map((aluno, alunoIndex) => (
                          <TouchableOpacity
                            key={alunoIndex}
                            disabled={!!horario.somenteLeitura}
                            style={[
                              styles.weekAlunoItem,
                              horario.somenteLeitura && {
                                backgroundColor: theme.danger + '15',
                                borderWidth: 1,
                                borderColor: theme.danger,
                              },
                            ]}
                            onPress={() => {
                              if (horario.somenteLeitura) return;
                              // IMPORTANTE: Atualizar selectedDay para a data desta coluna!
                              setSelectedDay(date);
                              setSelectedAluno({ ...aluno, horario, planoNome: aluno.plano_nome, dataAula: date });
                              setShowAlunoModal(true);
                              // Consultar status real da aula - usar a data correta
                              setTimeout(() => consultarStatusAula(aluno, horario, date), 100);
                            }}
                          >
                            {aluno.foto_perfil_url ? (
                              <Image
                                source={{ uri: resolveFotoUrl(aluno.foto_perfil_url) }}
                                style={styles.weekAlunoFoto}
                              />
                            ) : (
                              <View style={[styles.weekAlunoFotoPlaceholder, { backgroundColor: theme.purple }]}>
                                <Text style={styles.weekAlunoIniciais}>
                                  {aluno.first_name?.[0] || aluno.email[0]}
                                </Text>
                              </View>
                            )}
                            <View style={styles.weekAlunoInfo}>
                              <Text style={[styles.weekAlunoNome, { color: theme.text }]} numberOfLines={1}>
                                {aluno.first_name || aluno.email.split('@')[0]}
                              </Text>
                              <Text style={[styles.weekAlunoPlano, { color: horario.somenteLeitura ? theme.danger : theme.purple }]} numberOfLines={1}>
                                {horario.somenteLeitura ? 'SUBSTITUÍDA · somente leitura' : aluno.plano_nome}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        ))}
                      </View>
                    ))
                  ) : (
                    <View style={[
                      styles.weekEmptyCard,
                      { backgroundColor: theme.card },
                      feriado && { borderLeftWidth: 3, borderLeftColor: theme.danger },
                    ]}>
                      <Text style={[
                        styles.weekEmptyText,
                        { color: feriado ? theme.danger : theme.textSecondary }
                      ]}>
                        {feriado ? 'Feriado' : 'Sem aulas'}
                      </Text>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    );
  };

  // Visualizacao Diaria
  const renderDailyView = () => {
    const horarios = getHorariosForDay(selectedDay);
    const dayName = DIAS_SEMANA_COMPLETO[selectedDay.getDay()];
    const feriado = isFeriado(selectedDay);

    return (
      <View style={styles.dailyContainer}>
        {/* Navegacao do dia */}
        <View style={styles.navigationHeader}>
          <TouchableOpacity
            style={[styles.navButton, { backgroundColor: theme.card }]}
            onPress={() => navigateDay(-1)}
          >
            <Text style={[styles.navButtonText, { color: theme.text }]}>{'‹'}</Text>
          </TouchableOpacity>

          <View style={styles.dayTitleContainer}>
            <Text style={[
              styles.navigationTitle,
              { color: feriado ? theme.danger : theme.text }
            ]}>
              {dayName}
            </Text>
            <Text style={[
              styles.navigationSubtitle,
              { color: feriado ? theme.danger : theme.textSecondary }
            ]}>
              {selectedDay.getDate()} de {MESES[selectedDay.getMonth()]}
            </Text>
            {feriado && (
              <Text style={[styles.feriadoBadge, { color: theme.danger, backgroundColor: theme.danger + '20' }]}>
                {feriado.nome}
              </Text>
            )}
          </View>

          <TouchableOpacity
            style={[styles.navButton, { backgroundColor: theme.card }]}
            onPress={() => navigateDay(1)}
          >
            <Text style={[styles.navButtonText, { color: theme.text }]}>{'›'}</Text>
          </TouchableOpacity>
        </View>

        {/* Botao Hoje */}
        {!isToday(selectedDay) && (
          <TouchableOpacity
            style={[styles.todayButton, { backgroundColor: theme.info + '20' }]}
            onPress={() => setSelectedDay(new Date())}
          >
            <Text style={[styles.todayButtonText, { color: theme.info }]}>
              Ir para Hoje
            </Text>
          </TouchableOpacity>
        )}

        {/* Lista de horarios com alunos */}
        <ScrollView style={styles.dailyScrollView}>
          {horarios.length > 0 ? (
            horarios.map((horario, index) => (
              <View
                key={index}
                style={[
                  styles.dailyHorarioSection,
                  {
                    backgroundColor: horario.extra ? theme.warning + '12' : theme.card,
                    borderWidth: horario.extra ? 1.5 : 0,
                    borderColor: horario.extra ? theme.warning : 'transparent',
                  },
                ]}
              >
                {/* Cabecalho do horario */}
                <View style={[styles.dailyHorarioHeader, { borderBottomColor: theme.border }]}>
                  <View style={[styles.dailyTimeBox, { backgroundColor: horario.extra ? theme.warning : theme.primary }]}>
                    <Text style={styles.dailyTimeText}>
                      {formatTime(horario.inicio, horario.fim)}
                    </Text>
                  </View>
                  {horario.extra ? (
                    <Text style={{ color: theme.warning, fontSize: 10, fontWeight: '800', marginLeft: 8 }}>
                      {horario.substituicao ? 'SUBSTITUIÇÃO' : 'REPOSIÇÃO'}
                    </Text>
                  ) : null}
                  <View style={styles.dailyHorarioStats}>
                    <Text style={[styles.dailyHorarioCount, { color: theme.text }]}>
                      {horario.alunos_matriculados?.length || 0} aluno(s)
                    </Text>
                    <Text style={[styles.dailyHorarioVagas, { color: theme.textSecondary }]}>
                      {horario.vagas_disponiveis || 0} vagas disponiveis
                    </Text>
                  </View>
                </View>

                {/* Lista de alunos */}
                <View style={styles.dailyAlunosList}>
                  {horario.alunos_matriculados?.map((aluno, alunoIndex) =>
                    renderAlunoCard(aluno, horario, false)
                  )}
                </View>
              </View>
            ))
          ) : (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyIcon}>📅</Text>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                Sem aulas neste dia
              </Text>
              <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
                {selectedInstrutora?.first_name || 'A instrutora'} nao tem alunos matriculados para {dayName.toLowerCase()}
              </Text>
            </View>
          )}

          <View style={{ height: 100 }} />
        </ScrollView>
      </View>
    );
  };

  // Data correspondente ao dia da semana (0=Segunda ... 6=Domingo)
  // dentro da semana atualmente exibida.
  const getDateForBackendDia = (diaSemana) => {
    const jsDay = BACKEND_DIA_MAP[diaSemana];
    const week = getWeekDays(currentDate);
    return week.find(d => d.getDay() === jsDay) || selectedDay;
  };

  // Visualizacao em Lista
  const renderListView = () => {
    if (!agendaData?.agenda) {
      return (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyIcon}>📋</Text>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>
            Nenhum dado disponivel
          </Text>
        </View>
      );
    }

    // Agrupar todos os alunos por dia
    const alunosPorDia = agendaData.agenda
      .filter(dia => dia.horarios?.some(h => h.alunos_matriculados?.length > 0))
      .map(dia => ({
        dia: dia.dia_nome,
        dia_semana: dia.dia_semana,
        data: getDateForBackendDia(dia.dia_semana),
        horarios: dia.horarios.filter(h => h.alunos_matriculados?.length > 0),
      }));

    return (
      <ScrollView style={styles.listContainer}>
        {/* Resumo */}
        <View style={[styles.listSummaryCard, { backgroundColor: theme.card }]}>
          <View style={styles.listSummaryItem}>
            <Text style={[styles.listSummaryNumber, { color: theme.primary }]}>
              {agendaData.estatisticas?.total_horarios || 0}
            </Text>
            <Text style={[styles.listSummaryLabel, { color: theme.textSecondary }]}>
              Horarios
            </Text>
          </View>
          <View style={[styles.listSummaryDivider, { backgroundColor: theme.border }]} />
          <View style={styles.listSummaryItem}>
            <Text style={[styles.listSummaryNumber, { color: theme.success }]}>
              {agendaData.estatisticas?.total_alunos || 0}
            </Text>
            <Text style={[styles.listSummaryLabel, { color: theme.textSecondary }]}>
              Alunos
            </Text>
          </View>
          <View style={[styles.listSummaryDivider, { backgroundColor: theme.border }]} />
          <View style={styles.listSummaryItem}>
            <Text style={[styles.listSummaryNumber, { color: theme.warning }]}>
              {agendaData.estatisticas?.total_vagas_disponiveis || 0}
            </Text>
            <Text style={[styles.listSummaryLabel, { color: theme.textSecondary }]}>
              Vagas
            </Text>
          </View>
        </View>

        {/* Lista por dia */}
        {alunosPorDia.length > 0 ? (
          alunosPorDia.map((diaInfo, diaIndex) => (
            <View key={diaIndex} style={styles.listDiaSection}>
              <View style={[styles.listDiaHeader, { backgroundColor: theme.primary + '15' }]}>
                <Text style={[styles.listDiaTitle, { color: theme.primary }]}>
                  {diaInfo.dia}
                </Text>
                <Text style={[styles.listDiaSubtitle, { color: theme.textSecondary }]}>
                  {String(diaInfo.data.getDate()).padStart(2, '0')}/{String(diaInfo.data.getMonth() + 1).padStart(2, '0')} · {diaInfo.horarios.reduce((acc, h) => acc + (h.alunos_matriculados?.length || 0), 0)} aluno(s)
                </Text>
              </View>

              {diaInfo.horarios.map((horario, horarioIndex) => (
                <View key={horarioIndex} style={styles.listHorarioSection}>
                  <View style={[styles.listHorarioHeader, { backgroundColor: theme.card }]}>
                    <Text style={[styles.listHorarioTime, { color: theme.text }]}>
                      {formatTime(horario.inicio, horario.fim)}
                    </Text>
                  </View>

                  {horario.alunos_matriculados?.map((aluno, alunoIndex) => (
                    <View key={alunoIndex} style={styles.listAlunoWrapper}>
                      {renderAlunoCard(aluno, horario, true, diaInfo.data)}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          ))
        ) : (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>📋</Text>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              Nenhum aluno matriculado
            </Text>
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>
    );
  };

  // ==========================================
  // MODAIS
  // ==========================================

  // Modal de selecao de instrutora
  const renderInstrutoraModal = () => (
    <Modal
      visible={showInstrutoraModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowInstrutoraModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Selecionar Instrutora
            </Text>
            <TouchableOpacity
              onPress={() => setShowInstrutoraModal(false)}
              style={styles.modalCloseButton}
            >
              <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>‹</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalScroll}>
            {instrutoras.map((instrutora) => {
              const isSelected = selectedInstrutora?.id === instrutora.id;
              const nome = `${instrutora.first_name || ''} ${instrutora.last_name || ''}`.trim() || instrutora.email;

              return (
                <TouchableOpacity
                  key={instrutora.id}
                  style={[
                    styles.instrutoraModalItem,
                    {
                      backgroundColor: isSelected
                        ? (isDarkMode ? 'rgba(168,85,247,0.25)' : 'rgba(139,61,255,0.12)')
                        : (isDarkMode ? 'rgba(168,85,247,0.08)' : 'rgba(255,255,255,0.7)'),
                      borderColor: isSelected
                        ? theme.primary
                        : (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(0,0,0,0.08)'),
                    },
                  ]}
                  onPress={() => {
                    setSelectedInstrutora(instrutora);
                    setShowInstrutoraModal(false);
                  }}
                >
                  {instrutora.foto_perfil_url ? (
                    <Image
                      source={{ uri: resolveFotoUrl(instrutora.foto_perfil_url) }}
                      style={styles.instrutoraModalAvatar}
                    />
                  ) : (
                    <View style={[styles.instrutoraModalAvatarPlaceholder, { backgroundColor: theme.primary }]}>
                      <Text style={styles.instrutoraModalIniciais}>
                        {nome[0]?.toUpperCase() || '?'}
                      </Text>
                    </View>
                  )}

                  <View style={styles.instrutoraModalInfo}>
                    <Text style={[styles.instrutoraModalNome, { color: theme.text }]}>
                      {nome}
                    </Text>
                    <Text style={[styles.instrutoraModalEmail, { color: theme.textSecondary }]}>
                      {instrutora.email}
                    </Text>
                    <Text style={[styles.instrutoraModalStats, { color: theme.info }]}>
                      {instrutora.total_horarios || 0} horarios | {instrutora.total_alunos || 0} alunos
                    </Text>
                  </View>

                  {/* Botão "Selecionar" sempre visível — verde se já é a atual,
                      roxo/primário caso contrário. Mais claro que o check
                      que só aparecia pra quem já estava marcada. */}
                  <TouchableOpacity
                    style={[
                      styles.instrutoraSelectBtn,
                      {
                        backgroundColor: isSelected
                          ? (isDarkMode ? 'rgba(48,209,88,0.18)' : 'rgba(48,209,88,0.15)')
                          : (isDarkMode ? 'rgba(168,85,247,0.20)' : 'rgba(139,61,255,0.10)'),
                        borderColor: isSelected ? theme.success : theme.primary,
                      },
                    ]}
                    onPress={() => {
                      setSelectedInstrutora(instrutora);
                      setShowInstrutoraModal(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.instrutoraSelectBtnText,
                        { color: isSelected ? theme.success : theme.primary },
                      ]}
                    >
                      {isSelected ? '✓ Selecionada' : 'Selecionar'}
                    </Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  // Modal de detalhes do aluno
  const renderAlunoModal = () => (
    <Modal
      visible={showAlunoModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowAlunoModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1a0e2e' : theme.card }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Detalhes do Aluno
            </Text>
            <TouchableOpacity
              onPress={() => setShowAlunoModal(false)}
              style={styles.modalCloseButton}
            >
              <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>‹</Text>
            </TouchableOpacity>
          </View>

          {selectedAluno && (
            <ScrollView style={styles.alunoModalScroll} showsVerticalScrollIndicator={false}>
              <View style={styles.alunoModalContent}>
                {/* Avatar grande */}
                {selectedAluno.foto_perfil_url ? (
                  <Image
                    source={{ uri: resolveFotoUrl(selectedAluno.foto_perfil_url) }}
                    style={styles.alunoModalAvatar}
                  />
                ) : (
                  <View style={[styles.alunoModalAvatarPlaceholder, { backgroundColor: theme.primary }]}>
                    <Text style={styles.alunoModalIniciais}>
                      {selectedAluno.first_name?.[0] || selectedAluno.email[0]}
                      {selectedAluno.last_name?.[0] || ''}
                    </Text>
                  </View>
                )}

                {/* Nome */}
                <Text style={[styles.alunoModalNome, { color: theme.text }]}>
                  {selectedAluno.first_name} {selectedAluno.last_name}
                </Text>

                {/* Email */}
                <Text style={[styles.alunoModalEmail, { color: theme.textSecondary }]}>
                  {selectedAluno.email}
                </Text>

                {/* Info cards */}
                <View style={styles.alunoModalInfoCards}>
                  {/* Plano */}
                  <View style={[styles.alunoInfoCard, { backgroundColor: theme.purple + '15' }]}>
                    <Text style={[styles.alunoInfoCardLabel, { color: theme.purple }]}>
                      Plano
                    </Text>
                    <Text style={[styles.alunoInfoCardValue, { color: theme.text }]}>
                      {selectedAluno.planoNome}
                    </Text>
                  </View>

                  {/* Horario */}
                  {selectedAluno.horario && (
                    <View style={[styles.alunoInfoCard, { backgroundColor: theme.info + '15' }]}>
                      <Text style={[styles.alunoInfoCardLabel, { color: theme.info }]}>
                        Horario
                      </Text>
                      <Text style={[styles.alunoInfoCardValue, { color: theme.text }]}>
                        {formatTime(selectedAluno.horario.inicio, selectedAluno.horario.fim)}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Nome da Instrutora */}
                {selectedInstrutora && (
                  <View style={[styles.instrutoraInfoCard, { backgroundColor: theme.teal + '15' }]}>
                    <Text style={[styles.instrutoraInfoLabel, { color: theme.teal }]}>
                      Instrutora
                    </Text>
                    <Text style={[styles.instrutoraInfoValue, { color: theme.text }]}>
                      {selectedInstrutora.first_name} {selectedInstrutora.last_name || ''}
                    </Text>
                  </View>
                )}

                {/* Status da Aula */}
                <View style={styles.statusSection}>
                  <Text style={[styles.statusSectionTitle, { color: theme.text }]}>
                    {userTipo === 'aluno' ? 'Confirmar Presenca' : 'Status da Aula'}
                  </Text>
                  <Text style={[styles.statusSectionSubtitle, { color: theme.textSecondary }]}>
                    {!podeEditarStatus
                      ? `Status ja registrado: ${statusAula === 'confirmado' ? 'Presenca confirmada' : statusAula === 'finalizada' ? 'Aula realizada' : statusAula === 'nao_compareceu' ? 'Falta registrada' : statusAula === 'ausencia_justificada' ? 'Falta justificada' : statusAula === 'ausencia_profissional' ? 'Ausencia do prof.' : statusAula}`
                      : userTipo === 'aluno'
                        ? 'Confirme sua presenca ou justifique falta'
                        : 'Selecione o status para registrar a presenca'
                    }
                  </Text>

                  {carregandoStatus ? (
                    <View style={styles.statusLoadingContainer}>
                      <ActivityIndicator size="small" color={theme.primary} />
                      <Text style={[styles.statusLoadingText, { color: theme.textSecondary }]}>
                        Carregando status...
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.statusButtonsContainer}>
                      {/* Para ALUNOS: mostrar apenas opcoes simplificadas */}
                      {userTipo === 'aluno' ? (
                        <>
                          {/* Confirmar Presenca (status confirmado; financeiro só ao finalizar) */}
                          <TouchableOpacity
                            style={[
                              styles.statusButton,
                              styles.statusButtonLarge,
                              { backgroundColor: statusAula === 'confirmado' ? theme.success : theme.success + '20' },
                              !podeEditarStatus && styles.statusButtonDisabled,
                            ]}
                            onPress={() => atualizarStatusAula('confirmado')}
                            disabled={salvandoStatus || !podeEditarStatus}
                          >
                            <Text style={[
                              styles.statusButtonSigla,
                              { color: statusAula === 'confirmado' ? '#fff' : theme.success },
                            ]}>
                              ✓
                            </Text>
                            <Text style={[
                              styles.statusButtonLabel,
                              { color: statusAula === 'confirmado' ? '#fff' : theme.success },
                            ]}>
                              Confirmar Presenca
                            </Text>
                          </TouchableOpacity>

                          {/* Justificar Falta */}
                          <TouchableOpacity
                            style={[
                              styles.statusButton,
                              styles.statusButtonLarge,
                              { backgroundColor: statusAula === 'ausencia_justificada' ? theme.info : theme.info + '20' },
                              !podeEditarStatus && styles.statusButtonDisabled,
                            ]}
                            onPress={() => atualizarStatusAula('ausencia_justificada')}
                            disabled={salvandoStatus || !podeEditarStatus}
                          >
                            <Text style={[
                              styles.statusButtonSigla,
                              { color: statusAula === 'ausencia_justificada' ? '#fff' : theme.info },
                            ]}>
                              !
                            </Text>
                            <Text style={[
                              styles.statusButtonLabel,
                              { color: statusAula === 'ausencia_justificada' ? '#fff' : theme.info },
                            ]}>
                              Justificar Falta
                            </Text>
                          </TouchableOpacity>

                          {/* Ausencia do Professor */}
                          <TouchableOpacity
                            style={[
                              styles.statusButton,
                              styles.statusButtonLarge,
                              { backgroundColor: statusAula === 'ausencia_profissional' ? theme.purple : theme.purple + '20' },
                              !podeEditarStatus && styles.statusButtonDisabled,
                            ]}
                            onPress={() => atualizarStatusAula('ausencia_profissional')}
                            disabled={salvandoStatus || !podeEditarStatus}
                          >
                            <Text style={[
                              styles.statusButtonSigla,
                              { color: statusAula === 'ausencia_profissional' ? '#fff' : theme.purple },
                            ]}>
                              X
                            </Text>
                            <Text style={[
                              styles.statusButtonLabel,
                              { color: statusAula === 'ausencia_profissional' ? '#fff' : theme.purple },
                            ]}>
                              Ausencia do Prof.
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <>
                          {/* Para INSTRUTORAS e ESTUDIO: mostrar todas as opcoes */}
                          {/* Aguardando */}
                          <TouchableOpacity
                            style={[
                              styles.statusButton,
                              { backgroundColor: statusAula === 'aguardando' ? theme.warning : theme.warning + '20' },
                              !podeEditarStatus && styles.statusButtonDisabled,
                            ]}
                            onPress={() => atualizarStatusAula('aguardando')}
                            disabled={salvandoStatus || !podeEditarStatus}
                          >
                            <Text style={[
                              styles.statusButtonSigla,
                              { color: statusAula === 'aguardando' ? '#fff' : theme.warning },
                            ]}>
                              A
                            </Text>
                            <Text style={[
                              styles.statusButtonLabel,
                              { color: statusAula === 'aguardando' ? '#fff' : theme.warning },
                            ]}>
                              Aguardando
                            </Text>
                          </TouchableOpacity>

                          {/* Finalizada */}
                          <TouchableOpacity
                            style={[
                              styles.statusButton,
                              { backgroundColor: statusAula === 'finalizada' ? theme.success : theme.success + '20' },
                              !podeEditarStatus && styles.statusButtonDisabled,
                            ]}
                            onPress={() => atualizarStatusAula('finalizada')}
                            disabled={salvandoStatus || !podeEditarStatus}
                          >
                            <Text style={[
                              styles.statusButtonSigla,
                              { color: statusAula === 'finalizada' ? '#fff' : theme.success },
                            ]}>
                              F
                            </Text>
                            <Text style={[
                              styles.statusButtonLabel,
                              { color: statusAula === 'finalizada' ? '#fff' : theme.success },
                            ]}>
                              Finalizada
                            </Text>
                          </TouchableOpacity>

                          {/* Nao Compareceu */}
                          <TouchableOpacity
                            style={[
                              styles.statusButton,
                              { backgroundColor: statusAula === 'nao_compareceu' ? theme.danger : theme.danger + '20' },
                              !podeEditarStatus && styles.statusButtonDisabled,
                            ]}
                            onPress={() => atualizarStatusAula('nao_compareceu')}
                            disabled={salvandoStatus || !podeEditarStatus}
                          >
                            <Text style={[
                              styles.statusButtonSigla,
                              { color: statusAula === 'nao_compareceu' ? '#fff' : theme.danger },
                            ]}>
                              N
                            </Text>
                            <Text style={[
                              styles.statusButtonLabel,
                              { color: statusAula === 'nao_compareceu' ? '#fff' : theme.danger },
                            ]}>
                              Faltou
                            </Text>
                          </TouchableOpacity>

                          {/* Ausencia Justificada */}
                          <TouchableOpacity
                            style={[
                              styles.statusButton,
                              { backgroundColor: statusAula === 'ausencia_justificada' ? theme.info : theme.info + '20' },
                              !podeEditarStatus && styles.statusButtonDisabled,
                            ]}
                            onPress={() => atualizarStatusAula('ausencia_justificada')}
                            disabled={salvandoStatus || !podeEditarStatus}
                          >
                            <Text style={[
                              styles.statusButtonSigla,
                              { color: statusAula === 'ausencia_justificada' ? '#fff' : theme.info },
                            ]}>
                              AJ
                            </Text>
                            <Text style={[
                              styles.statusButtonLabel,
                              { color: statusAula === 'ausencia_justificada' ? '#fff' : theme.info },
                            ]}>
                              Justificada
                            </Text>
                          </TouchableOpacity>

                          {/* Ausencia do Profissional */}
                          <TouchableOpacity
                            style={[
                              styles.statusButton,
                              { backgroundColor: statusAula === 'ausencia_profissional' ? theme.purple : theme.purple + '20' },
                              !podeEditarStatus && styles.statusButtonDisabled,
                            ]}
                            onPress={() => atualizarStatusAula('ausencia_profissional')}
                            disabled={salvandoStatus || !podeEditarStatus}
                          >
                            <Text style={[
                              styles.statusButtonSigla,
                              { color: statusAula === 'ausencia_profissional' ? '#fff' : theme.purple },
                            ]}>
                              AP
                            </Text>
                            <Text style={[
                              styles.statusButtonLabel,
                              { color: statusAula === 'ausencia_profissional' ? '#fff' : theme.purple },
                            ]}>
                              Aus. Prof.
                            </Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  )}

                  {/* Aviso quando nao pode editar */}
                  {!podeEditarStatus && !carregandoStatus && (
                    <View style={[styles.statusAvisoContainer, { backgroundColor: theme.warning + '20' }]}>
                      <Text style={[styles.statusAvisoText, { color: theme.warning }]}>
                        Esta aula ja foi registrada e nao pode ser alterada.
                      </Text>
                    </View>
                  )}

                  {/* Legenda - apenas para instrutoras e estudio */}
                  {userTipo !== 'aluno' && (
                    <View style={[styles.statusLegenda, { backgroundColor: theme.background }]}>
                      <Text style={[styles.statusLegendaTitle, { color: theme.text }]}>Legenda:</Text>
                      <Text style={[styles.statusLegendaItem, { color: theme.textSecondary }]}>
                        A = Aguardando chegar (padrao)
                      </Text>
                      <Text style={[styles.statusLegendaItem, { color: theme.textSecondary }]}>
                        F = Finalizada (aula dada, valor registrado)
                      </Text>
                      <Text style={[styles.statusLegendaItem, { color: theme.textSecondary }]}>
                        N = Nao compareceu (aula contabilizada)
                      </Text>
                      <Text style={[styles.statusLegendaItem, { color: theme.textSecondary }]}>
                        AJ = Ausencia justificada (permite reposicao)
                      </Text>
                      <Text style={[styles.statusLegendaItem, { color: theme.textSecondary }]}>
                        AP = Ausencia do profissional (permite reposicao)
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </ScrollView>
          )}

          {salvandoStatus && (
            <View style={styles.salvandoOverlay}>
              <ActivityIndicator size="large" color={theme.primary} />
              <Text style={[styles.salvandoText, { color: theme.text }]}>
                Salvando...
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.modalButton, { backgroundColor: theme.primary }]}
            onPress={() => setShowAlunoModal(false)}
          >
            <Text style={styles.modalButtonText}>Fechar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  // ==========================================
  // RENDER PRINCIPAL
  // ==========================================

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
          Agenda
        </Text>

        <TouchableOpacity
          style={styles.themeButton}
          onPress={toggleTheme}
        >
          <Text style={{ fontSize: 20 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      {/* Seletor de Instrutora (select elegante) */}
      {instrutoras.length > 1 && (
        <TouchableOpacity
          style={[styles.instrutoraSelector, { backgroundColor: theme.card, borderColor: theme.primary + '33' }]}
          onPress={() => setShowInstrutoraModal(true)}
          activeOpacity={0.8}
        >
          <Avatar
            foto={selectedInstrutora?.foto_perfil_url}
            nome={selectedInstrutora?.first_name || selectedInstrutora?.email}
            size={44}
            color={theme.primary}
          />
          <View style={styles.instrutoraInfo}>
            <Text style={[styles.instrutoraLabel, { color: theme.textSecondary }]}>INSTRUTORA</Text>
            <Text style={[styles.instrutoraNome, { color: theme.text }]}>
              {selectedInstrutora?.first_name || selectedInstrutora?.email?.split('@')[0] || 'Selecionar'}
            </Text>
          </View>
          <View style={[styles.selectPill, { backgroundColor: theme.primary + '22' }]}>
            <Text style={[styles.selectPillText, { color: theme.primary }]}>Trocar ▾</Text>
          </View>
        </TouchableOpacity>
      )}

      {/* Instrutora unica (para tipo instrutora) */}
      {instrutoras.length <= 1 && selectedInstrutora && (
        <View style={[styles.instrutoraHeader, { backgroundColor: theme.card }]}>
          <Avatar
            foto={selectedInstrutora?.foto_perfil_url}
            nome={`${selectedInstrutora?.first_name || ''} ${selectedInstrutora?.last_name || ''}`.trim() || selectedInstrutora?.email}
            size={44}
            color={theme.primary}
          />
          <View style={styles.instrutoraInfo}>
            <Text style={[styles.instrutoraNome, { color: theme.text }]}>
              {selectedInstrutora?.first_name} {selectedInstrutora?.last_name}
            </Text>
            <Text style={[styles.instrutoraEmail, { color: theme.textSecondary }]}>
              {selectedInstrutora?.email}
            </Text>
          </View>
        </View>
      )}

      {/* Seletor de modo de visualizacao */}
      {renderViewModeSelector()}

      {/* Conteudo baseado no modo de visualizacao */}
      <ScrollView
        style={styles.mainScroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={theme.primary}
          />
        }
      >
        {viewMode === 'mensal' && renderMonthlyView()}
        {viewMode === 'semanal' && renderWeeklyView()}
        {viewMode === 'diario' && renderDailyView()}
        {viewMode === 'lista' && renderListView()}
      </ScrollView>

      {/* Modais */}
      {/* Footer Navigation */}
      <BottomTabBar activeTab="agenda" />

      {renderInstrutoraModal()}
      {renderAlunoModal()}
    </View>
  );
}

// ==========================================
// ESTILOS
// ==========================================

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

  // Seletor de instrutora
  instrutoraSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: 16,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 0,
  },

  selectPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  selectPillText: {
    fontSize: 13,
    fontWeight: '700',
  },

  instrutoraHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: 16,
    padding: 16,
    borderRadius: 16,
  },

  instrutoraAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },

  instrutoraAvatarPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },

  instrutoraIniciais: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
  },

  instrutoraInfo: {
    flex: 1,
    marginLeft: 12,
  },

  instrutoraNome: {
    fontSize: 18,
    fontWeight: 'bold',
  },

  instrutoraLabel: {
    fontSize: 12,
  },

  instrutoraEmail: {
    fontSize: 14,
  },

  instrutoraArrow: {
    fontSize: 24,
  },

  // Seletor de modo de visualizacao
  viewModeContainer: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 16,
    borderRadius: 12,
    padding: 4,
  },

  viewModeButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 10,
    gap: 4,
  },

  viewModeIcon: {
    fontSize: 14,
  },

  viewModeText: {
    fontSize: 12,
    fontWeight: '600',
  },

  mainScroll: {
    flex: 1,
  },

  // Navegacao
  navigationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },

  navButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },

  navButtonText: {
    fontSize: 24,
    fontWeight: '600',
  },

  navigationTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },

  navigationSubtitle: {
    fontSize: 14,
    textAlign: 'center',
  },

  dayTitleContainer: {
    alignItems: 'center',
  },

  feriadoBadge: {
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    fontSize: 11,
    fontWeight: '600',
  },

  // Visualizacao Mensal
  monthlyContainer: {
    padding: 16,
  },

  weekHeader: {
    flexDirection: 'row',
    marginBottom: 8,
  },

  weekHeaderCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
  },

  weekHeaderText: {
    fontSize: 12,
    fontWeight: '600',
  },

  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },

  monthDayCell: {
    width: (SCREEN_WIDTH - 32) / 7,
    height: (SCREEN_WIDTH - 32) / 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },

  monthDayCellOther: {
    opacity: 0.4,
  },

  monthDayText: {
    fontSize: 14,
    fontWeight: '500',
  },

  dayIndicator: {
    position: 'absolute',
    bottom: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },

  dayIndicatorText: {
    fontSize: 10,
    color: '#fff',
    fontWeight: 'bold',
  },

  legendContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 24,
    marginTop: 16,
    padding: 12,
    borderRadius: 12,
  },

  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  legendDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },

  legendText: {
    fontSize: 12,
  },

  // Visualizacao Semanal
  weeklyContainer: {
    // Removido flex: 1 para permitir que o conteudo cresca
  },

  filtroContainer: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 10,
    padding: 4,
  },

  filtroButton: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
  },

  filtroButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },

  weekDaysHeader: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    gap: 8,
  },

  weekDayHeaderCell: {
    width: 60,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },

  weekDayName: {
    fontSize: 12,
    fontWeight: '500',
  },

  weekDayNumber: {
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 4,
  },

  weekDayDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 4,
  },

  weekContentContainer: {
    paddingBottom: 120, // Espaco para nao ficar em cima dos botoes Android
  },

  weekContent: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingTop: 16,
    gap: 8,
    alignItems: 'flex-start', // Alinha as colunas no topo
  },

  weekDayColumn: {
    width: 160,
    // Removido minHeight para deixar crescer naturalmente
  },

  weekColumnHeader: {
    padding: 8,
    borderRadius: 8,
    marginBottom: 8,
    alignItems: 'center',
  },

  weekColumnHeaderText: {
    fontSize: 13,
    fontWeight: 'bold',
  },

  weekColumnFeriadoText: {
    fontSize: 10,
    marginTop: 2,
    textAlign: 'center',
  },

  weekHorarioCard: {
    borderRadius: 12,
    marginBottom: 8,
    overflow: 'hidden',
  },

  weekHorarioHeader: {
    padding: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  weekHorarioTime: {
    fontSize: 12,
    fontWeight: 'bold',
  },

  weekHorarioCount: {
    fontSize: 10,
  },

  weekAlunoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.05)',
  },

  weekAlunoFoto: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },

  weekAlunoFotoPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  weekAlunoIniciais: {
    fontSize: 12,
    color: '#fff',
    fontWeight: 'bold',
  },

  weekAlunoInfo: {
    flex: 1,
    marginLeft: 8,
  },

  weekAlunoNome: {
    fontSize: 12,
    fontWeight: '600',
  },

  weekAlunoPlano: {
    fontSize: 10,
  },

  weekEmptyCard: {
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 100,
  },

  weekEmptyText: {
    fontSize: 12,
  },

  // Visualizacao Diaria
  dailyContainer: {
    flex: 1,
  },

  todayButton: {
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 12,
    borderRadius: 12,
    alignItems: 'center',
  },

  todayButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },

  dailyScrollView: {
    flex: 1,
    paddingHorizontal: 16,
  },

  dailyHorarioSection: {
    borderRadius: 16,
    marginBottom: 16,
    overflow: 'hidden',
  },

  dailyHorarioHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },

  dailyTimeBox: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },

  dailyTimeText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },

  dailyHorarioStats: {
    marginLeft: 16,
  },

  dailyHorarioCount: {
    fontSize: 16,
    fontWeight: 'bold',
  },

  dailyHorarioVagas: {
    fontSize: 12,
  },

  dailyAlunosList: {
    padding: 12,
    gap: 8,
  },

  // Card de Aluno
  alunoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
  },

  alunoFoto: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },

  alunoFotoPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },

  alunoIniciais: {
    fontSize: 16,
    color: '#fff',
    fontWeight: 'bold',
  },

  alunoInfo: {
    flex: 1,
    marginLeft: 12,
  },

  alunoNome: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },

  planoBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginBottom: 4,
  },

  planoText: {
    fontSize: 11,
    fontWeight: '600',
  },

  alunoHorario: {
    fontSize: 12,
  },

  // Visualizacao Lista
  listContainer: {
    flex: 1,
    paddingHorizontal: 16,
  },

  listSummaryCard: {
    flexDirection: 'row',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 0,
  },

  listSummaryItem: {
    flex: 1,
    alignItems: 'center',
  },

  listSummaryNumber: {
    fontSize: 28,
    fontWeight: 'bold',
  },

  listSummaryLabel: {
    fontSize: 12,
    marginTop: 4,
  },

  listSummaryDivider: {
    width: 1,
    marginHorizontal: 12,
  },

  listDiaSection: {
    marginBottom: 20,
  },

  listDiaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
  },

  listDiaTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },

  listDiaSubtitle: {
    fontSize: 14,
  },

  listHorarioSection: {
    marginBottom: 12,
  },

  listHorarioHeader: {
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },

  listHorarioTime: {
    fontSize: 14,
    fontWeight: '600',
  },

  listAlunoWrapper: {
    paddingLeft: 12,
  },

  // Empty State
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },

  emptyIcon: {
    fontSize: 60,
    marginBottom: 16,
  },

  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
  },

  emptySubtitle: {
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 32,
  },

  // Modais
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
    marginBottom: 20,
  },

  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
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

  modalButton: {
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },

  modalButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  // Modal Instrutora
  instrutoraModalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 14,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },

  instrutoraModalAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },

  instrutoraModalAvatarPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },

  instrutoraModalIniciais: {
    fontSize: 20,
    color: '#fff',
    fontWeight: 'bold',
  },

  instrutoraModalInfo: {
    flex: 1,
    marginLeft: 12,
  },

  instrutoraModalNome: {
    fontSize: 16,
    fontWeight: '600',
  },

  instrutoraModalEmail: {
    fontSize: 12,
    marginTop: 2,
  },

  instrutoraModalStats: {
    fontSize: 12,
    marginTop: 4,
    fontWeight: '500',
  },

  instrutoraSelectBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginLeft: 10,
  },

  instrutoraSelectBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },

  checkMark: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  checkMarkText: {
    color: '#fff',
    fontSize: 14,
  },

  // Modal Aluno
  alunoModalContent: {
    alignItems: 'center',
    paddingVertical: 20,
  },

  alunoModalAvatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    marginBottom: 16,
  },

  alunoModalAvatarPlaceholder: {
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },

  alunoModalIniciais: {
    fontSize: 36,
    color: '#fff',
    fontWeight: 'bold',
  },

  alunoModalNome: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  alunoModalEmail: {
    fontSize: 14,
    marginBottom: 20,
  },

  alunoModalInfoCards: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },

  alunoInfoCard: {
    flex: 1,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },

  alunoInfoCardLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },

  alunoInfoCardValue: {
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'center',
  },

  // Modal Aluno Scroll
  alunoModalScroll: {
    maxHeight: 450,
  },

  // Card info da Instrutora
  instrutoraInfoCard: {
    width: '100%',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },

  instrutoraInfoLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },

  instrutoraInfoValue: {
    fontSize: 16,
    fontWeight: 'bold',
  },

  // Status Section
  statusSection: {
    width: '100%',
    marginTop: 20,
  },

  statusSectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 4,
  },

  statusSectionSubtitle: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 16,
  },

  statusButtonsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },

  statusButton: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    minWidth: 90,
  },

  statusButtonSigla: {
    fontSize: 20,
    fontWeight: 'bold',
  },

  statusButtonLabel: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
  },

  statusLegenda: {
    marginTop: 16,
    padding: 12,
    borderRadius: 12,
  },

  statusLegendaTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 8,
  },

  statusLegendaItem: {
    fontSize: 10,
    marginBottom: 4,
  },

  // Salvando Overlay
  salvandoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
  },

  salvandoText: {
    marginTop: 12,
    fontSize: 16,
    fontWeight: '600',
  },

  // Status Loading e Disabled
  statusLoadingContainer: {
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },

  statusLoadingText: {
    marginTop: 12,
    fontSize: 14,
  },

  statusButtonLarge: {
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 16,
    alignItems: 'center',
    minWidth: 140,
    marginBottom: 12,
  },

  statusButtonDisabled: {
    opacity: 0.5,
  },

  statusAvisoContainer: {
    padding: 12,
    borderRadius: 12,
    marginTop: 16,
    alignItems: 'center',
  },

  statusAvisoText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});
