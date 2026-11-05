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
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import GlassInput from '../components/GlassInput';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import DateTimePicker from '@react-native-community/datetimepicker';
import { fetchList, createResource, resolveFotoUrl } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

export default function MatricularAlunoScreen({ navigation, route }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();

  // Estados principais
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  // Dados do backend
  const [alunos, setAlunos] = useState([]);
  const [planos, setPlanos] = useState([]);
  const [instrutoras, setInstrutoras] = useState([]);
  const [atribuicoes, setAtribuicoes] = useState([]);
  const [horariosDisponiveis, setHorariosDisponiveis] = useState([]);
  const [diasDisponiveis, setDiasDisponiveis] = useState([]);
  const [estudioData, setEstudioData] = useState(null);

  // Selecoes do formulario
  const [selectedAluno, setSelectedAluno] = useState(null);
  const [selectedPlano, setSelectedPlano] = useState(null);
  const [selectedAtribuicoes, setSelectedAtribuicoes] = useState([]);
  const [dataInicio, setDataInicio] = useState(new Date());
  const [valorPago, setValorPago] = useState('');
  const [observacoes, setObservacoes] = useState('');

  // Modais
  const [showAlunoModal, setShowAlunoModal] = useState(false);
  const [showPlanoModal, setShowPlanoModal] = useState(false);
  const [showInstrutoraModal, setShowInstrutoraModal] = useState(false);
  const [showContratoModal, setShowContratoModal] = useState(false);
  const [matriculaCreated, setMatriculaCreated] = useState(null);
  const [showDatePicker, setShowDatePicker] = useState(false);

  // Filtro de busca
  const [searchAluno, setSearchAluno] = useState('');

  // Tema estendido
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    warning: isDarkMode ? '#ff9f0a' : '#ff9500',
    success: isDarkMode ? '#30d158' : '#34c759',
    info: isDarkMode ? '#0a84ff' : '#007aff',
    purple: isDarkMode ? '#bf5af2' : '#af52de',
  };

  // Modais precisam de fundo OPACO no dark (o theme.card global é translúcido
  // e deixaria o conteúdo da tela vazar através da cortina).
  const modalBg = isDarkMode ? '#1a0e2e' : theme.card;

  useEffect(() => {
    loadInitialData();
  }, []);

  // Se vier um aluno pre-selecionado da rota
  useEffect(() => {
    if (route.params?.alunoId && alunos.length > 0) {
      const aluno = alunos.find(a => a.id === route.params.alunoId);
      if (aluno) setSelectedAluno(aluno);
    }
  }, [route.params, alunos]);

  // Atualizar valor pago quando selecionar plano
  useEffect(() => {
    if (selectedPlano) {
      setValorPago(selectedPlano.valor_total?.toString() || '');
    }
  }, [selectedPlano]);

  // ==========================================
  // CARREGAMENTO DE DADOS
  // ==========================================

  const loadInitialData = async () => {
    try {
      const estudioStr = await AsyncStorage.getItem('@estudioData');

      if (estudioStr) {
        setEstudioData(JSON.parse(estudioStr));
      }

      // Tenancy: escopa todas as listas ao estúdio atual (estudio_id + alias estudio).
      const eid = await AsyncStorage.getItem('@estudioId');
      const p = eid ? { estudio_id: eid, estudio: eid } : null;

      // Carregar todos os dados em paralelo
      const [alunosResult, planosResult, instrutorasResult, estudioResult, atribuicoesResult, horariosResult, diasResult] = await Promise.all([
        fetchList(API_ENDPOINTS.ALUNOS.BASE, p),
        fetchList(API_ENDPOINTS.PLANOS.BASE, p),
        fetchList(API_ENDPOINTS.INSTRUTORAS.BASE, p),
        fetchList(API_ENDPOINTS.ESTUDIOS.BASE),
        fetchList(API_ENDPOINTS.ATRIBUICOES.BASE, p),
        fetchList(`${API_ENDPOINTS.HORARIOS.BASE}disponiveis/`, p),
        fetchList(`${API_ENDPOINTS.DIAS.BASE}disponiveis/`, p),
      ]);

      if (alunosResult.success) {
        setAlunos(alunosResult.data);
      }

      if (planosResult.success) {
        setPlanos(planosResult.data.filter(p => p.ativo));
      }

      if (instrutorasResult.success) {
        setInstrutoras(instrutorasResult.data);
      }

      if (estudioResult.success && estudioResult.data.length > 0) {
        // Pega o estúdio LOGADO (por @estudioId), não o primeiro da lista —
        // senão o contrato saía com o nome/logo de outro estúdio (ex.: Samuel).
        const meuEstudio =
          estudioResult.data.find((e) => String(e.id) === String(eid)) || estudioResult.data[0];
        setEstudioData(meuEstudio);
      }

      if (atribuicoesResult.success) {
        setAtribuicoes(atribuicoesResult.data);
      }

      if (horariosResult.success) {
        setHorariosDisponiveis(horariosResult.data);
      }

      if (diasResult.success) {
        setDiasDisponiveis(diasResult.data);
      }

    } catch (error) {
      console.error('Erro ao carregar dados:', error);
      Alert.alert('Erro', 'Falha ao carregar dados');
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // FUNCOES AUXILIARES
  // ==========================================

  const formatCurrency = (value) => {
    const num = parseFloat(value);
    if (isNaN(num)) return 'R$ 0,00';
    return `R$ ${num.toFixed(2).replace('.', ',')}`;
  };

  const formatDate = (date) => {
    if (!date) return '';
    const d = new Date(date);
    return `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
  };

  const formatCPF = (cpf) => {
    if (!cpf) return '';
    const cleaned = cpf.replace(/\D/g, '');
    if (cleaned.length === 11) {
      return `${cleaned.slice(0, 3)}.${cleaned.slice(3, 6)}.${cleaned.slice(6, 9)}-${cleaned.slice(9)}`;
    }
    return cpf;
  };

  const formatCNPJ = (cnpj) => {
    if (!cnpj) return '';
    const cleaned = cnpj.replace(/\D/g, '');
    if (cleaned.length === 14) {
      return `${cleaned.slice(0, 2)}.${cleaned.slice(2, 5)}.${cleaned.slice(5, 8)}/${cleaned.slice(8, 12)}-${cleaned.slice(12)}`;
    }
    return cnpj;
  };

  const getPeriodicidadeLabel = (periodicidade) => {
    const labels = {
      'diario': 'Diario',
      'semanal': 'Semanal',
      'mensal': 'Mensal',
      'trimestral': 'Trimestral',
      'semestral': 'Semestral',
      'anual': 'Anual',
    };
    return labels[periodicidade] || periodicidade;
  };

  const calcularDataFim = (dataInicio, plano) => {
    if (!plano) return null;
    const d = new Date(dataInicio);

    switch (plano.periodicidade) {
      case 'diario':
        d.setDate(d.getDate() + 1);
        break;
      case 'semanal':
        d.setDate(d.getDate() + 7);
        break;
      case 'mensal':
        d.setMonth(d.getMonth() + 1);
        break;
      case 'trimestral':
        d.setMonth(d.getMonth() + 3);
        break;
      case 'semestral':
        d.setMonth(d.getMonth() + 6);
        break;
      case 'anual':
        d.setFullYear(d.getFullYear() + 1);
        break;
    }
    return d;
  };

  const filteredAlunos = alunos.filter(aluno => {
    const nome = `${aluno.first_name || ''} ${aluno.last_name || ''}`.toLowerCase();
    const email = (aluno.email || '').toLowerCase();
    const search = searchAluno.toLowerCase();
    return nome.includes(search) || email.includes(search);
  });

  // ==========================================
  // CRIAR MATRICULA
  // ==========================================

  const handleCriarMatricula = async () => {
    // Validacoes
    if (!selectedAluno) {
      Alert.alert('Atencao', 'Selecione um aluno');
      return;
    }
    if (!selectedPlano) {
      Alert.alert('Atencao', 'Selecione um plano');
      return;
    }
    if (selectedAtribuicoes.length === 0) {
      Alert.alert('Atencao', 'Selecione pelo menos um horario/instrutora');
      return;
    }
    if (!valorPago || parseFloat(valorPago) <= 0) {
      Alert.alert('Atencao', 'Informe o valor pago');
      return;
    }

    setSaving(true);

    try {
      const dataFim = calcularDataFim(dataInicio, selectedPlano);

      // 1. Criar MatriculaPlano
      const matriculaPlanoResult = await createResource(API_ENDPOINTS.MATRICULAS_PLANO.BASE, {
        aluno: selectedAluno.id,
        plano: selectedPlano.id,
        data_inicio: dataInicio.toISOString().split('T')[0],
        data_fim: dataFim.toISOString().split('T')[0],
        valor_pago: parseFloat(valorPago),
        status: 'ativo',
        observacoes: observacoes,
      });

      if (!matriculaPlanoResult.success) {
        throw new Error(matriculaPlanoResult.error || 'Erro ao criar matricula');
      }

      const matriculaPlano = matriculaPlanoResult.data;

      // 2. Criar Matriculas (vinculo com instrutoras/horarios) - de forma sequencial
      for (const atribuicao of selectedAtribuicoes) {
        const result = await createResource(API_ENDPOINTS.MATRICULAS.BASE, {
          aluno: selectedAluno.id,
          atribuicao: atribuicao.id,
          matricula_plano: matriculaPlano.id,
        });

        if (!result.success) {
          // Se uma das criações de horário falhar, interrompe o processo e avisa o usuário
          console.error('Falha ao criar matrícula de horário:', result.error);
          throw new Error(`Não foi possível criar o horário para ${atribuicao.dia_nome} - ${atribuicao.horario_str}.`);
        }
      }

      // Marcar flags para sincronizar (dados estruturais mudaram)
      await AsyncStorage.setItem('@alunos_needs_sync', 'true');
      await AsyncStorage.setItem('@instrutoras_needs_sync', 'true');
      await AsyncStorage.setItem('@agenda_instrutoras_needs_sync', 'true');
      console.log('🚩 Flags de sincronização marcadas (matrícula criada)');

      // Sucesso!
      setMatriculaCreated({
        ...matriculaPlano,
        aluno: selectedAluno,
        plano: selectedPlano,
        atribuicoes: selectedAtribuicoes,
        dataFim: dataFim,
      });

      setShowContratoModal(true);

    } catch (error) {
      console.error('Erro ao criar matricula:', error);
      Alert.alert('Erro', error.message || 'Falha ao criar matricula');
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // GERAR PDF DO CONTRATO
  // ==========================================

  const generateContratoPDF = async () => {
    if (!matriculaCreated) return;

    setGeneratingPdf(true);

    try {
      const dataFim = calcularDataFim(dataInicio, selectedPlano);
      // Resolve o logo (caminho relativo /media/... → URL absoluta) e aceita
      // tanto `logo_url` quanto `logo` (nome do campo varia por endpoint).
      const logoUrl = resolveFotoUrl(estudioData?.logo_url || estudioData?.logo || '');

      // Gerar lista de horarios
      const horariosHtml = selectedAtribuicoes.map(atrib => {
        const instrutora = `${atrib.instrutora_nome || 'Instrutora'}`;
        return `<li>${atrib.dia_nome || 'Dia'} - ${atrib.horario_str || 'Horario'} (${instrutora})</li>`;
      }).join('');

      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Contrato de Matricula</title>
          <style>
            @page { size: A4; margin: 15mm; }
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body {
              font-family: 'Helvetica Neue', Arial, sans-serif;
              font-size: 10px;
              line-height: 1.4;
              color: #333;
              padding: 10px;
              max-height: 100vh;
            }
            .header {
              display: flex;
              align-items: center;
              border-bottom: 3px solid #007AFF;
              padding-bottom: 10px;
              margin-bottom: 12px;
            }
            .header-logo { width: 70px; margin-right: 15px; }
            .logo { max-width: 70px; max-height: 50px; }
            .header-info { flex: 1; }
            .studio-name { font-size: 18px; font-weight: bold; color: #007AFF; }
            .studio-cnpj { font-size: 12px; font-weight: 600; color: #5856D6; margin: 2px 0; }
            .studio-address { font-size: 9px; color: #666; }
            .title {
              font-size: 14px;
              font-weight: bold;
              text-align: center;
              margin: 10px 0;
              color: #007AFF;
              text-transform: uppercase;
              letter-spacing: 1px;
              padding: 6px;
              background: linear-gradient(135deg, #007AFF10 0%, #5856D610 100%);
              border-radius: 6px;
            }
            .content-grid { display: flex; gap: 10px; margin-bottom: 10px; }
            .content-col { flex: 1; }
            .section {
              padding: 10px;
              background: #f8f9fa;
              border-radius: 6px;
              border-left: 3px solid #007AFF;
              margin-bottom: 8px;
            }
            .section-title {
              font-size: 10px;
              font-weight: bold;
              color: #007AFF;
              margin-bottom: 6px;
              text-transform: uppercase;
            }
            .info-row { display: flex; margin-bottom: 3px; font-size: 9px; }
            .info-label { font-weight: 600; width: 90px; color: #555; }
            .info-value { flex: 1; color: #333; }
            .badges { display: flex; gap: 5px; margin: 5px 0; }
            .badge {
              display: inline-block;
              padding: 2px 8px;
              border-radius: 10px;
              font-size: 8px;
              font-weight: bold;
            }
            .badge-tipo { background: #FF9500; color: white; }
            .badge-period { background: #5856D6; color: white; }
            .valor-box {
              background: linear-gradient(135deg, #007AFF 0%, #5856D6 100%);
              color: white;
              padding: 10px;
              border-radius: 6px;
              text-align: center;
              margin-bottom: 8px;
            }
            .valor-box .valor { font-size: 20px; font-weight: bold; }
            .valor-box .valor-aula { font-size: 9px; opacity: 0.9; }
            .horarios-grid { display: flex; flex-wrap: wrap; gap: 4px; }
            .horario-item {
              padding: 4px 8px;
              background: white;
              border-radius: 4px;
              border-left: 2px solid #34C759;
              font-size: 8px;
              flex: 1;
              min-width: 45%;
            }
            .clausulas {
              font-size: 7px;
              color: #666;
              padding: 8px;
              background: #f8f9fa;
              border-radius: 6px;
              margin-bottom: 8px;
              columns: 2;
              column-gap: 15px;
            }
            .clausulas-title { font-size: 9px; font-weight: bold; color: #333; margin-bottom: 4px; column-span: all; }
            .clausulas p { margin-bottom: 3px; text-align: justify; break-inside: avoid; }
            .signatures {
              display: flex;
              justify-content: space-between;
              margin-top: 15px;
              padding-top: 10px;
            }
            .signature-box { width: 45%; text-align: center; }
            .signature-line {
              border-top: 1px solid #333;
              padding-top: 5px;
              margin-top: 25px;
            }
            .signature-name { font-weight: bold; font-size: 9px; }
            .signature-doc { font-size: 8px; color: #666; }
            .footer {
              margin-top: 10px;
              text-align: center;
              font-size: 7px;
              color: #999;
              border-top: 1px solid #eee;
              padding-top: 5px;
            }
          </style>
        </head>
        <body>
          <!-- Cabecalho Compacto -->
          <div class="header">
            ${logoUrl ? `<div class="header-logo"><img src="${logoUrl}" class="logo" alt="Logo"></div>` : ''}
            <div class="header-info">
              <div class="studio-name">${estudioData?.nome || 'Studio de Pilates'}</div>
              ${estudioData?.cnpj ? `<div class="studio-cnpj">CNPJ: ${formatCNPJ(estudioData.cnpj)}</div>` : ''}
              ${estudioData?.endereco ? `<div class="studio-address">${estudioData.endereco}</div>` : ''}
            </div>
          </div>

          <div class="title">Contrato de Matricula</div>

          <!-- Grid de Conteudo -->
          <div class="content-grid">
            <!-- Coluna Esquerda -->
            <div class="content-col">
              <!-- Dados do Aluno -->
              <div class="section">
                <div class="section-title">Dados do Aluno</div>
                <div class="info-row">
                  <span class="info-label">Nome:</span>
                  <span class="info-value"><strong>${selectedAluno.first_name || ''} ${selectedAluno.last_name || ''}</strong></span>
                </div>
                <div class="info-row">
                  <span class="info-label">E-mail:</span>
                  <span class="info-value">${selectedAluno.email || ''}</span>
                </div>
                <div class="info-row">
                  <span class="info-label">CPF:</span>
                  <span class="info-value">${formatCPF(selectedAluno.cpf_cnpj) || 'Nao informado'}</span>
                </div>
                ${selectedAluno.data_nascimento ? `
                <div class="info-row">
                  <span class="info-label">Nascimento:</span>
                  <span class="info-value">${formatDate(selectedAluno.data_nascimento)}</span>
                </div>
                ` : ''}
              </div>

              <!-- Vigencia -->
              <div class="section">
                <div class="section-title">Vigencia</div>
                <div class="info-row">
                  <span class="info-label">Inicio:</span>
                  <span class="info-value"><strong>${formatDate(dataInicio)}</strong></span>
                </div>
                <div class="info-row">
                  <span class="info-label">Termino:</span>
                  <span class="info-value"><strong>${formatDate(dataFim)}</strong></span>
                </div>
              </div>
            </div>

            <!-- Coluna Direita -->
            <div class="content-col">
              <!-- Dados do Plano -->
              <div class="section">
                <div class="section-title">Plano Contratado</div>
                <div class="info-row">
                  <span class="info-label">Plano:</span>
                  <span class="info-value"><strong>${selectedPlano.nome}</strong></span>
                </div>
                <div class="badges">
                  <span class="badge badge-tipo">${selectedPlano.tipo === 'fixo' ? 'Fixo' : 'Rotativo'}</span>
                  <span class="badge badge-period">${getPeriodicidadeLabel(selectedPlano.periodicidade)}</span>
                </div>
                <div class="info-row">
                  <span class="info-label">Aula:</span>
                  <span class="info-value">${selectedPlano.duracao_aula_minutos || 60} min</span>
                </div>
                <div class="info-row">
                  <span class="info-label">${selectedPlano.tipo === 'fixo' ? 'Frequencia:' : 'Aulas:'}</span>
                  <span class="info-value">${selectedPlano.tipo === 'fixo' ? `${selectedPlano.vezes_por_semana}x/semana` : `${selectedPlano.quantidade_aulas} aulas`}</span>
                </div>
              </div>

              <!-- Valor -->
              <div class="valor-box">
                <div class="valor">${formatCurrency(valorPago)}</div>
                <div class="valor-aula">Valor por aula: ${formatCurrency(selectedPlano.valor_por_aula)}</div>
              </div>
            </div>
          </div>

          <!-- Horarios -->
          <div class="section">
            <div class="section-title">Horarios e Instrutoras</div>
            <div class="horarios-grid">
              ${selectedAtribuicoes.map(atrib => `
                <div class="horario-item">
                  <strong>${atrib.dia_nome || 'Dia'}</strong> - ${atrib.horario_str || 'Horario'} (${atrib.instrutora_nome || 'Instrutora'})
                </div>
              `).join('')}
            </div>
          </div>

          ${observacoes ? `
          <div class="section">
            <div class="section-title">Observacoes</div>
            <p style="font-size: 8px;">${observacoes}</p>
          </div>
          ` : ''}

          <!-- Clausulas em 2 colunas -->
          <div class="clausulas">
            <div class="clausulas-title">Termos e Condicoes</div>
            <p><strong>1.</strong> O(A) CONTRATANTE declara estar ciente de todas as condicoes do plano, incluindo valores, horarios e regras do estabelecimento.</p>
            <p><strong>2.</strong> Faltas sem aviso previo de 24h serao consideradas como aula realizada.</p>
            <p><strong>3.</strong> O contrato pode ser renovado mediante acordo entre as partes.</p>
            <p><strong>4.</strong> Em caso de desistencia, comunicar com 30 dias de antecedencia.</p>
            <p><strong>5.</strong> O CONTRATANTE declara estar em condicoes de saude para exercicios fisicos.</p>
          </div>

          <!-- Assinaturas -->
          <div class="signatures">
            <div class="signature-box">
              <div class="signature-line">
                <div class="signature-name">${estudioData?.nome || 'Studio'}</div>
                <div class="signature-doc">CONTRATADA</div>
              </div>
            </div>
            <div class="signature-box">
              <div class="signature-line">
                <div class="signature-name">${selectedAluno.first_name || ''} ${selectedAluno.last_name || ''}</div>
                <div class="signature-doc">CONTRATANTE</div>
              </div>
            </div>
          </div>

          <div class="footer">
            Documento gerado em ${formatDate(new Date())} | Mova | Valido apos assinatura das partes
          </div>
        </body>
        </html>
      `;

      // Gerar PDF
      const { uri } = await Print.printToFileAsync({
        html,
        base64: false,
      });

      // Compartilhar
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: 'Contrato de Matricula',
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('Sucesso', `PDF salvo em: ${uri}`);
      }

    } catch (error) {
      console.error('Erro ao gerar PDF:', error);
      Alert.alert('Erro', 'Falha ao gerar PDF do contrato');
    } finally {
      setGeneratingPdf(false);
    }
  };

  // ==========================================
  // COMPONENTES DE RENDERIZACAO
  // ==========================================

  // Card de selecao
  const renderSelectionCard = (title, value, placeholder, onPress, icon) => (
    <TouchableOpacity
      style={styles.selectionCard}
      onPress={onPress}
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
            borderRadius: 14,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: isDarkMode ? 'rgba(168,85,247,0.40)' : 'rgba(168,85,247,0.20)',
          },
        ]}
        pointerEvents="none"
      />
      <View style={styles.selectionCardContent}>
        <Text style={styles.selectionIcon}>{icon}</Text>
        <View style={styles.selectionInfo}>
          <Text style={[styles.selectionLabel, { color: theme.textSecondary }]}>
            {title}
          </Text>
          <Text
            style={[
              styles.selectionValue,
              { color: value ? theme.text : theme.textSecondary },
            ]}
            numberOfLines={1}
          >
            {value || placeholder}
          </Text>
        </View>
      </View>
      {/* Botão "Selecionar" — mesmo look vidro da cortina. */}
      <TouchableOpacity
        style={[
          styles.selectionSelectBtn,
          {
            backgroundColor: isDarkMode
              ? 'rgba(168,85,247,0.20)'
              : 'rgba(139,61,255,0.10)',
            borderColor: theme.primary,
          },
        ]}
        onPress={onPress}
        activeOpacity={0.6}
      >
        <Text style={[styles.selectionSelectBtnText, { color: theme.primary }]}>
          Selecionar
        </Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );

  // Modal de selecao de aluno
  const renderAlunoModal = () => (
    <Modal
      visible={showAlunoModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowAlunoModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: modalBg }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Selecionar Aluno
            </Text>
            <TouchableOpacity
              onPress={() => setShowAlunoModal(false)}
              style={styles.modalCloseButton}
            >
              <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          {/* Busca */}
          <View style={[styles.searchContainer, { backgroundColor: theme.background }]}>
            <Text style={styles.searchIcon}>🔍</Text>
            <TextInput
              style={[styles.searchInput, { color: theme.text }]}
              placeholder="Buscar aluno..."
              placeholderTextColor={theme.textSecondary}
              value={searchAluno}
              onChangeText={setSearchAluno}
            />
          </View>

          <ScrollView style={styles.modalScroll}>
            {filteredAlunos.map((aluno) => {
              const nome = `${aluno.first_name || ''} ${aluno.last_name || ''}`.trim() || aluno.email;
              const isSelected = selectedAluno?.id === aluno.id;

              return (
                <TouchableOpacity
                  key={aluno.id}
                  style={[
                    styles.modalItem,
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
                    setSelectedAluno(aluno);
                    setShowAlunoModal(false);
                  }}
                >
                  {aluno.foto_perfil_url ? (
                    <Image source={{ uri: resolveFotoUrl(aluno.foto_perfil_url) }} style={styles.modalItemAvatar} />
                  ) : (
                    <View style={[styles.modalItemAvatarPlaceholder, { backgroundColor: theme.primary }]}>
                      <Text style={styles.modalItemIniciais}>
                        {nome[0]?.toUpperCase() || '?'}
                      </Text>
                    </View>
                  )}
                  <View style={styles.modalItemInfo}>
                    <Text style={[styles.modalItemName, { color: theme.text }]}>{nome}</Text>
                    <Text style={[styles.modalItemDetail, { color: theme.textSecondary }]}>
                      {aluno.email}
                    </Text>
                  </View>
                  {/* Botão "Selecionar" com look vidro (mesma convenção da
                      cortina de instrutoras). */}
                  <TouchableOpacity
                    style={[
                      styles.alunoSelectBtn,
                      {
                        backgroundColor: isSelected
                          ? (isDarkMode ? 'rgba(48,209,88,0.18)' : 'rgba(48,209,88,0.15)')
                          : (isDarkMode ? 'rgba(168,85,247,0.20)' : 'rgba(139,61,255,0.10)'),
                        borderColor: isSelected ? theme.success : theme.primary,
                      },
                    ]}
                    onPress={() => {
                      setSelectedAluno(aluno);
                      setShowAlunoModal(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.alunoSelectBtnText,
                        { color: isSelected ? theme.success : theme.primary },
                      ]}
                    >
                      {isSelected ? '✓ Selecionada' : 'Selecionar'}
                    </Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}

            {filteredAlunos.length === 0 && (
              <View style={styles.emptyList}>
                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                  Nenhum aluno encontrado
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  // Modal de selecao de plano
  const renderPlanoModal = () => (
    <Modal
      visible={showPlanoModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowPlanoModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: modalBg }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Selecionar Plano
            </Text>
            <TouchableOpacity
              onPress={() => setShowPlanoModal(false)}
              style={styles.modalCloseButton}
            >
              <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalScroll}>
            {planos.map((plano) => {
              const isSelected = selectedPlano?.id === plano.id;

              return (
                <TouchableOpacity
                  key={plano.id}
                  style={[
                    styles.planoCard,
                    isSelected && { borderColor: theme.primary },
                  ]}
                  onPress={() => {
                    setSelectedPlano(plano);
                    setShowPlanoModal(false);
                  }}
                >
                  {/* Fundo "vidro fosco" roxo com leve reflexo. */}
                  <LinearGradient
                    colors={[
                      isSelected
                        ? (isDarkMode ? 'rgba(168,85,247,0.28)' : 'rgba(139,61,255,0.14)')
                        : (isDarkMode ? 'rgba(168,85,247,0.10)' : 'rgba(255,255,255,0.7)'),
                      isDarkMode ? 'rgba(139,61,255,0.06)' : 'rgba(168,85,247,0.04)',
                    ]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFill}
                    pointerEvents="none"
                  />
                  {/* Borda hairline (frame do vidro). */}
                  <View
                    style={[
                      StyleSheet.absoluteFill,
                      {
                        borderRadius: 14,
                        borderWidth: isSelected ? 1.5 : StyleSheet.hairlineWidth,
                        borderColor: isSelected
                          ? theme.primary
                          : (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(0,0,0,0.08)'),
                      },
                    ]}
                    pointerEvents="none"
                  />

                  <View style={styles.planoHeader}>
                    <Text style={[styles.planoNome, { color: theme.text }]}>{plano.nome}</Text>
                    <View style={[styles.planoBadge, { backgroundColor: theme.purple + '20' }]}>
                      <Text style={[styles.planoBadgeText, { color: theme.purple }]}>
                        {plano.tipo === 'fixo' ? 'Fixo' : 'Rotativo'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.planoDetails}>
                    <View style={styles.planoDetailItem}>
                      <Text style={[styles.planoDetailLabel, { color: theme.textSecondary }]}>
                        Periodicidade
                      </Text>
                      <Text style={[styles.planoDetailValue, { color: theme.text }]}>
                        {getPeriodicidadeLabel(plano.periodicidade)}
                      </Text>
                    </View>

                    <View style={styles.planoDetailItem}>
                      <Text style={[styles.planoDetailLabel, { color: theme.textSecondary }]}>
                        {plano.tipo === 'fixo' ? 'Frequencia' : 'Aulas'}
                      </Text>
                      <Text style={[styles.planoDetailValue, { color: theme.text }]}>
                        {plano.tipo === 'fixo' ? `${plano.vezes_por_semana}x/semana` : `${plano.quantidade_aulas} aulas`}
                      </Text>
                    </View>

                    <View style={styles.planoDetailItem}>
                      <Text style={[styles.planoDetailLabel, { color: theme.textSecondary }]}>
                        Duracao
                      </Text>
                      <Text style={[styles.planoDetailValue, { color: theme.text }]}>
                        {plano.duracao_aula_minutos || 60} min
                      </Text>
                    </View>
                  </View>

                  <View style={styles.planoValorContainer}>
                    {/* Fundo vidro verde (vidro fosco translúcido). */}
                    <LinearGradient
                      colors={[
                        isDarkMode ? 'rgba(48,209,88,0.20)' : 'rgba(48,209,88,0.18)',
                        isDarkMode ? 'rgba(48,209,88,0.10)' : 'rgba(48,209,88,0.10)',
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
                          borderRadius: 10,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: isDarkMode
                            ? 'rgba(48,209,88,0.40)'
                            : 'rgba(48,209,88,0.20)',
                        },
                      ]}
                      pointerEvents="none"
                    />
                    <Text style={[styles.planoValor, { color: theme.success }]}>
                      {formatCurrency(plano.valor_total)}
                    </Text>
                    <Text style={[styles.planoValorAula, { color: theme.textSecondary }]}>
                      {formatCurrency(plano.valor_por_aula)}/aula
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            {planos.length === 0 && (
              <View style={styles.emptyList}>
                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                  Nenhum plano disponivel
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  // Funcao auxiliar para obter horarios de uma instrutora
  const getHorariosInstrutora = (instrutoraId) => {
    // Filtrar atribuicoes desta instrutora - agora usa os dados direto da API
    const atribuicoesInstrutora = atribuicoes.filter(a => a.instrutora === instrutoraId);

    // Para cada atribuicao, montar os dados completos usando os dados da API
    return atribuicoesInstrutora.map(atrib => {
      // Agora os dados vem direto da API com os campos calculados
      return {
        atribuicaoId: atrib.id,
        horarioId: atrib.horario,
        diaNome: atrib.dia_nome,
        horarioStr: atrib.horario_str,
        vagasDisponiveis: atrib.vagas_disponiveis,
        capacidade: atrib.capacidade,
        totalMatriculas: atrib.total_matriculas,
      };
    });
  };

  // Modal de selecao de instrutoras/horarios
  const renderInstrutoraModal = () => (
    <Modal
      visible={showInstrutoraModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowInstrutoraModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: modalBg }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Selecionar Horarios
            </Text>
            <TouchableOpacity
              onPress={() => setShowInstrutoraModal(false)}
              style={styles.modalCloseButton}
            >
              <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
            Selecione os horarios e instrutoras para o aluno
          </Text>

          <ScrollView style={styles.modalScroll}>
            {instrutoras.map((instrutora) => {
              const nome = `${instrutora.first_name || ''} ${instrutora.last_name || ''}`.trim() || instrutora.email;
              const horariosInstrutora = getHorariosInstrutora(instrutora.id);

              return (
                <View key={instrutora.id} style={styles.instrutoraSection}>
                  {/* Cabecalho da instrutora */}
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
                        {horariosInstrutora.length} horario(s) disponiveis
                      </Text>
                    </View>
                  </View>

                  {/* Horarios da instrutora */}
                  {horariosInstrutora.length > 0 ? (
                    horariosInstrutora.map((horarioData) => {
                      const isSelected = selectedAtribuicoes.some(a => a.id === horarioData.atribuicaoId);
                      const isFull = horarioData.vagasDisponiveis <= 0;

                      return (
                        <TouchableOpacity
                          key={horarioData.atribuicaoId}
                          style={[
                            styles.horarioItem,
                            isSelected && { borderColor: theme.success },
                            isFull && !isSelected && { opacity: 0.5 },
                          ]}
                          onPress={() => {
                            if (isFull && !isSelected) {
                              Alert.alert('Horario Lotado', 'Este horario nao tem mais vagas disponiveis');
                              return;
                            }

                            // Validar limite de horarios baseado no plano
                            let limiteHorarios = null;
                            let tipoLimite = 'aulas';
                            if (selectedPlano?.tipo === 'fixo') {
                              limiteHorarios = selectedPlano.vezes_por_semana;
                              tipoLimite = 'aula(s) por semana';
                            } else if (selectedPlano?.tipo === 'rotativo') {
                              limiteHorarios = selectedPlano.quantidade_aulas;
                              tipoLimite = 'aula(s) no total';
                            }

                            const atribuicaoData = {
                              id: horarioData.atribuicaoId,
                              instrutora_id: instrutora.id,
                              instrutora_nome: nome,
                              dia_nome: horarioData.diaNome,
                              horario_str: horarioData.horarioStr,
                            };

                            if (isSelected) {
                              setSelectedAtribuicoes(prev => prev.filter(a => a.id !== horarioData.atribuicaoId));
                            } else {
                              // Verificar se ja atingiu o limite
                              if (limiteHorarios !== null && selectedAtribuicoes.length >= limiteHorarios) {
                                Alert.alert(
                                  'Limite de Horários Atingido',
                                  `O plano "${selectedPlano.nome}" permite um máximo de ${limiteHorarios} ${tipoLimite}. Remova um horário antes de adicionar outro.`
                                );
                                return;
                              }
                              setSelectedAtribuicoes(prev => [...prev, atribuicaoData]);
                            }
                          }}
                        >
                          {/* Fundo "vidro fosco" — roxo neutro normal, verde
                              translúcido quando selecionado. */}
                          <LinearGradient
                            colors={
                              isSelected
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
                            end={{ x: 1, y: 1 }}
                            style={StyleSheet.absoluteFill}
                            pointerEvents="none"
                          />
                          <View
                            style={[
                              StyleSheet.absoluteFill,
                              {
                                borderRadius: 8,
                                borderWidth: isSelected ? 1.5 : StyleSheet.hairlineWidth,
                                borderColor: isSelected
                                  ? theme.success
                                  : (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(0,0,0,0.08)'),
                              },
                            ]}
                            pointerEvents="none"
                          />
                          <View style={styles.horarioInfo}>
                            <Text style={[styles.horarioDia, { color: theme.text }]}>
                              {horarioData.diaNome}
                            </Text>
                            <Text style={[styles.horarioTime, { color: theme.primary }]}>
                              {horarioData.horarioStr}
                            </Text>
                            <Text style={[styles.horarioVagas, { color: isFull ? theme.danger : theme.success }]}>
                              {isFull ? 'Lotado' : `${horarioData.vagasDisponiveis} de ${horarioData.capacidade} vagas`}
                            </Text>
                          </View>

                          <View
                            style={[
                              styles.horarioCheck,
                              { backgroundColor: isSelected ? theme.success : theme.border },
                            ]}
                          >
                            {isSelected && <Text style={styles.horarioCheckText}>ok</Text>}
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  ) : (
                    <Text style={[styles.noHorarios, { color: theme.textSecondary }]}>
                      Nenhum horario atribuido a esta instrutora
                    </Text>
                  )}
                </View>
              );
            })}

            {instrutoras.length === 0 && (
              <View style={styles.emptyList}>
                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                  Nenhuma instrutora cadastrada
                </Text>
              </View>
            )}
          </ScrollView>

          {/* Resumo de selecao com limite */}
          {selectedPlano && (() => {
            const limite = selectedPlano.tipo === 'fixo' ? selectedPlano.vezes_por_semana : selectedPlano.quantidade_aulas;
            if (!limite) return null;

            const atingiuLimite = selectedAtribuicoes.length >= limite;
            const corBase = atingiuLimite ? theme.success : theme.warning;
            const corTexto = selectedAtribuicoes.length > 0 ? corBase : theme.textSecondary;
            const corFundo = selectedAtribuicoes.length > 0 ? `${corBase}15` : theme.background;

            return (
              <View style={[styles.selectionSummary, { backgroundColor: corFundo }]}>
                <Text style={[styles.selectionSummaryText, { color: corTexto }]}>
                  {selectedAtribuicoes.length} de {limite} horário(s) selecionado(s)
                  {selectedAtribuicoes.length < limite && ` (faltam ${limite - selectedAtribuicoes.length})`}
                </Text>
              </View>
            );
          })()}

          <TouchableOpacity
            style={[styles.modalButton, { backgroundColor: theme.primary }]}
            onPress={() => setShowInstrutoraModal(false)}
          >
            <Text style={styles.modalButtonText}>Confirmar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  // Modal de contrato gerado
  const renderContratoModal = () => (
    <Modal
      visible={showContratoModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => {
        setShowContratoModal(false);
        navigation.goBack();
      }}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: modalBg }]}>
          <View style={styles.successContainer}>
            <View style={[styles.successIcon, { backgroundColor: theme.success + '20' }]}>
              <Text style={styles.successIconText}>ok</Text>
            </View>

            <Text style={[styles.successTitle, { color: theme.text }]}>
              Matricula Realizada!
            </Text>

            <Text style={[styles.successSubtitle, { color: theme.textSecondary }]}>
              O aluno foi matriculado com sucesso no plano selecionado.
            </Text>

            {/* Resumo */}
            <View style={[styles.summaryCard, { backgroundColor: theme.background }]}>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>Aluno:</Text>
                <Text style={[styles.summaryValue, { color: theme.text }]}>
                  {selectedAluno?.first_name} {selectedAluno?.last_name}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>Plano:</Text>
                <Text style={[styles.summaryValue, { color: theme.text }]}>
                  {selectedPlano?.nome}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>Valor:</Text>
                <Text style={[styles.summaryValue, { color: theme.success }]}>
                  {formatCurrency(valorPago)}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>Horarios:</Text>
                <Text style={[styles.summaryValue, { color: theme.text }]}>
                  {selectedAtribuicoes.length} selecionado(s)
                </Text>
              </View>
            </View>

            {/* Botao Gerar PDF */}
            <TouchableOpacity
              style={[styles.pdfButton, { backgroundColor: theme.info }]}
              onPress={generateContratoPDF}
              disabled={generatingPdf}
            >
              {generatingPdf ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.pdfButtonIcon}>📄</Text>
                  <Text style={styles.pdfButtonText}>Gerar Contrato PDF</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.closeButton, { backgroundColor: theme.primary }]}
              onPress={() => {
                setShowContratoModal(false);
                navigation.goBack();
              }}
            >
              <Text style={styles.closeButtonText}>Concluir</Text>
            </TouchableOpacity>
          </View>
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
            Carregando...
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
          Nova Matricula
        </Text>

        <TouchableOpacity style={styles.themeButton} onPress={toggleTheme}>
          <Text style={{ fontSize: 20 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Secao: Aluno */}
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          1. Selecione o Aluno
        </Text>
        {renderSelectionCard(
          'Aluno',
          selectedAluno ? `${selectedAluno.first_name || ''} ${selectedAluno.last_name || ''}`.trim() || selectedAluno.email : null,
          'Toque para selecionar',
          () => setShowAlunoModal(true),
          '👤'
        )}

        {/* Secao: Plano */}
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          2. Selecione o Plano
        </Text>
        {renderSelectionCard(
          'Plano',
          selectedPlano ? `${selectedPlano.nome} - ${formatCurrency(selectedPlano.valor_total)}` : null,
          'Toque para selecionar',
          () => setShowPlanoModal(true),
          '💳'
        )}

        {/* Detalhes do plano selecionado */}
        {selectedPlano && (
          <View style={[styles.planoPreview, { backgroundColor: theme.card }]}>
            <View style={styles.planoPreviewRow}>
              <Text style={[styles.planoPreviewLabel, { color: theme.textSecondary }]}>
                Tipo:
              </Text>
              <Text style={[styles.planoPreviewValue, { color: theme.text }]}>
                {selectedPlano.tipo === 'fixo' ? 'Fixo' : 'Rotativo'} - {getPeriodicidadeLabel(selectedPlano.periodicidade)}
              </Text>
            </View>
            <View style={styles.planoPreviewRow}>
              <Text style={[styles.planoPreviewLabel, { color: theme.textSecondary }]}>
                Frequencia:
              </Text>
              <Text style={[styles.planoPreviewValue, { color: theme.text }]}>
                {selectedPlano.tipo === 'fixo'
                  ? `${selectedPlano.vezes_por_semana}x por semana`
                  : `${selectedPlano.quantidade_aulas} aulas no pacote`
                }
              </Text>
            </View>
            <View style={styles.planoPreviewRow}>
              <Text style={[styles.planoPreviewLabel, { color: theme.textSecondary }]}>
                Duracao da aula:
              </Text>
              <Text style={[styles.planoPreviewValue, { color: theme.text }]}>
                {selectedPlano.duracao_aula_minutos || 60} minutos
              </Text>
            </View>
            <View style={styles.planoPreviewRow}>
              <Text style={[styles.planoPreviewLabel, { color: theme.textSecondary }]}>
                Valor por aula:
              </Text>
              <Text style={[styles.planoPreviewValue, { color: theme.success }]}>
                {formatCurrency(selectedPlano.valor_por_aula)}
              </Text>
            </View>
          </View>
        )}

        {/* Secao: Horarios/Instrutoras */}
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          3. Selecione os Horarios
        </Text>
        {renderSelectionCard(
          'Horarios e Instrutoras',
          selectedAtribuicoes.length > 0 ? `${selectedAtribuicoes.length} horario(s) selecionado(s)` : null,
          'Toque para selecionar',
          () => setShowInstrutoraModal(true),
          '📅'
        )}

        {/* Preview dos horarios selecionados */}
        {selectedAtribuicoes.length > 0 && (
          <View style={[styles.horariosPreview, { backgroundColor: theme.card }]}>
            {selectedAtribuicoes.map((atrib, index) => (
              <View
                key={atrib.id}
                style={[
                  styles.horarioPreviewItem,
                  { borderBottomColor: theme.border },
                  index === selectedAtribuicoes.length - 1 && { borderBottomWidth: 0 },
                ]}
              >
                <View style={[styles.horarioPreviewIcon, { backgroundColor: theme.success + '20' }]}>
                  <Text>ok</Text>
                </View>
                <View style={styles.horarioPreviewInfo}>
                  <Text style={[styles.horarioPreviewDia, { color: theme.text }]}>
                    {atrib.dia_nome} - {atrib.horario_str}
                  </Text>
                  <Text style={[styles.horarioPreviewInstrutora, { color: theme.textSecondary }]}>
                    {atrib.instrutora_nome}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.removeButton, { backgroundColor: theme.danger + '20' }]}
                  onPress={() => setSelectedAtribuicoes(prev => prev.filter(a => a.id !== atrib.id))}
                >
                  <Text style={{ fontSize: 16 }}>🗑️</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {/* Secao: Valor e Data */}
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          4. Valor e Vigencia
        </Text>

        <View style={[styles.formCard, { backgroundColor: theme.card }]}>
          {/* Valor */}
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              Valor Pago (R$)
            </Text>
            <GlassInput
              value={valorPago}
              onChangeText={setValorPago}
              placeholder="0.00"
              placeholderTextColor={theme.textSecondary}
              keyboardType="decimal-pad"
            />
          </View>

          {/* Data de inicio */}
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              Data de Inicio
            </Text>
            <TouchableOpacity
              style={styles.dateInput}
              onPress={() => setShowDatePicker(true)}
              activeOpacity={0.7}
            >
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
                    borderRadius: 12,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(0,0,0,0.08)',
                  },
                ]}
                pointerEvents="none"
              />
              <Text style={{ color: theme.text }}>{formatDate(dataInicio)}</Text>
              <Text style={{ fontSize: 20 }}>📅</Text>
            </TouchableOpacity>

            {showDatePicker && (
              <DateTimePicker
                value={dataInicio}
                mode="date"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                // Força o picker a ficar CLARO independente do tema do app
                // (no iOS, sem isso o spinner herda o tema e fica preto
                // em dark mode, ilegível).
                themeVariant="light"
                minimumDate={new Date()}
                onChange={(event, selectedDate) => {
                  // iOS spinner: NÃO precisa clicar OK — basta parar
                  // no dia/ano que o onChange dispara com o selectedDate.
                  // Fechamos o picker e já gravamos a data.
                  setShowDatePicker(false);
                  if (selectedDate) {
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);
                    if (selectedDate >= today) {
                      setDataInicio(selectedDate);
                    } else {
                      Alert.alert('Data Invalida', 'A data de inicio nao pode ser anterior a hoje.');
                    }
                  }
                }}
              />
            )}
          </View>

          {/* Data fim (calculada) */}
          {selectedPlano && (
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                Data de Termino (calculada)
              </Text>
              <View style={[styles.dateInput, { opacity: 0.7 }]}>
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
                      borderRadius: 12,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(0,0,0,0.08)',
                    },
                  ]}
                  pointerEvents="none"
                />
                <Text style={{ color: theme.text }}>
                  {formatDate(calcularDataFim(dataInicio, selectedPlano))}
                </Text>
              </View>
            </View>
          )}

          {/* Observacoes */}
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              Observacoes (opcional)
            </Text>
            <GlassInput
              value={observacoes}
              onChangeText={setObservacoes}
              placeholder="Alguma observacao sobre a matricula..."
              placeholderTextColor={theme.textSecondary}
              multiline
              numberOfLines={3}
            />
          </View>
        </View>

        {/* Botao de salvar — gradiente roxo + ícone ✅ + label top. */}
        <TouchableOpacity
          style={styles.saveButton}
          onPress={handleCriarMatricula}
          disabled={saving}
          activeOpacity={0.85}
        >
          <LinearGradient
            colors={[
              isDarkMode ? 'rgba(168,85,247,1.0)' : '#8b3dff',
              isDarkMode ? 'rgba(139,61,255,1.0)' : '#6b2cd0',
            ]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <View style={styles.saveButtonContent}>
              <Text style={styles.saveButtonIcon}>✅</Text>
              <Text style={styles.saveButtonText}>Finalizar Matrícula</Text>
            </View>
          )}
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Modais */}
      {renderAlunoModal()}
      {renderPlanoModal()}
      {renderInstrutoraModal()}
      {renderContratoModal()}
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

  // Scroll
  scrollView: {
    flex: 1,
  },

  scrollContent: {
    padding: 20,
  },

  // Secoes
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginTop: 20,
    marginBottom: 12,
  },

  // Card de selecao
  selectionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 0,
  },

  selectionCardContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },

  selectionIcon: {
    fontSize: 28,
    marginRight: 12,
  },

  selectionInfo: {
    flex: 1,
  },

  selectionLabel: {
    fontSize: 12,
    marginBottom: 4,
  },

  selectionValue: {
    fontSize: 16,
    fontWeight: '600',
  },

  selectionArrow: {
    fontSize: 24,
  },

  selectionSelectBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginLeft: 10,
    borderWidth: 1,
  },

  selectionSelectBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },

  // Preview do plano
  planoPreview: {
    padding: 16,
    borderRadius: 12,
    marginTop: 12,
  },

  planoPreviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },

  planoPreviewLabel: {
    fontSize: 14,
  },

  planoPreviewValue: {
    fontSize: 14,
    fontWeight: '600',
  },

  // Preview dos horarios
  horariosPreview: {
    borderRadius: 12,
    marginTop: 12,
    overflow: 'hidden',
  },

  horarioPreviewItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: 1,
  },

  horarioPreviewIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  horarioPreviewInfo: {
    flex: 1,
  },

  horarioPreviewDia: {
    fontSize: 14,
    fontWeight: '600',
  },

  horarioPreviewInstrutora: {
    fontSize: 12,
  },

  removeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Form
  formCard: {
    padding: 16,
    borderRadius: 12,
  },

  inputGroup: {
    marginBottom: 16,
  },

  inputLabel: {
    fontSize: 14,
    marginBottom: 8,
  },

  input: {
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
  },

  // Wrapper que abriga o gradiente de vidro + a borda hairline (overlay)
  // + o TextInput real por cima (background transparente).
  inputGlassWrap: {
    borderRadius: 12,
    overflow: 'hidden',
  },

  dateInput: {
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    overflow: 'hidden',
  },

  textArea: {
    minHeight: 100,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 16,
    textAlignVertical: 'top',
  },

  // Botao salvar
  saveButton: {
    borderRadius: 14,
    marginTop: 28,
    overflow: 'hidden',
    shadowColor: '#8b3dff',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 0,
  },

  saveButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    paddingHorizontal: 16,
  },

  saveButtonIcon: {
    fontSize: 20,
    marginRight: 8,
    color: '#fff',
  },

  saveButtonText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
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
    maxHeight: '85%',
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

  // Busca
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
  },

  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },

  searchInput: {
    flex: 1,
    fontSize: 16,
  },

  // Item do modal
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },

  alunoSelectBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginLeft: 10,
  },

  alunoSelectBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },

  modalItemAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },

  modalItemAvatarPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalItemIniciais: {
    fontSize: 18,
    color: '#fff',
    fontWeight: 'bold',
  },

  modalItemInfo: {
    flex: 1,
    marginLeft: 12,
  },

  modalItemName: {
    fontSize: 16,
    fontWeight: '600',
  },

  modalItemDetail: {
    fontSize: 12,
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
    fontSize: 12,
    fontWeight: 'bold',
  },

  emptyList: {
    padding: 40,
    alignItems: 'center',
  },

  emptyText: {
    fontSize: 14,
  },

  // Plano card
  planoCard: {
    padding: 16,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    overflow: 'hidden',
  },

  planoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },

  planoNome: {
    fontSize: 16,
    fontWeight: 'bold',
    flex: 1,
  },

  planoBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },

  planoBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },

  planoDetails: {
    flexDirection: 'row',
    marginBottom: 12,
  },

  planoDetailItem: {
    flex: 1,
  },

  planoDetailLabel: {
    fontSize: 10,
    marginBottom: 2,
  },

  planoDetailValue: {
    fontSize: 13,
    fontWeight: '600',
  },

  planoValorContainer: {
    padding: 12,
    borderRadius: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    overflow: 'hidden',
  },

  planoValor: {
    fontSize: 20,
    fontWeight: 'bold',
  },

  planoValorAula: {
    fontSize: 12,
  },

  // Instrutora section
  instrutoraSection: {
    marginBottom: 20,
  },

  instrutoraHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
  },

  instrutoraAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginRight: 12,
  },

  instrutoraAvatarPlaceholder: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  instrutoraIniciais: {
    fontSize: 14,
    color: '#fff',
    fontWeight: 'bold',
  },

  instrutoraNome: {
    fontSize: 16,
    fontWeight: '600',
  },

  instrutoraInfoHeader: {
    flex: 1,
  },

  instrutoraHorariosCount: {
    fontSize: 12,
    marginTop: 2,
  },

  // Horario item
  horarioItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    marginLeft: 20,
    borderWidth: 1,
    borderColor: 'transparent',
    overflow: 'hidden',
  },

  horarioInfo: {
    flex: 1,
  },

  horarioDia: {
    fontSize: 14,
    fontWeight: '600',
  },

  horarioTime: {
    fontSize: 12,
    marginTop: 2,
  },

  horarioVagas: {
    fontSize: 11,
    marginTop: 2,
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
    fontSize: 12,
    fontWeight: 'bold',
  },

  noHorarios: {
    fontSize: 12,
    marginLeft: 20,
    fontStyle: 'italic',
  },

  selectionSummary: {
    padding: 12,
    borderRadius: 8,
    marginTop: 12,
  },

  selectionSummaryText: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },

  // Success modal
  successContainer: {
    alignItems: 'center',
    padding: 20,
  },

  successIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },

  successIconText: {
    fontSize: 36,
  },

  successTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 8,
  },

  successSubtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 20,
  },

  summaryCard: {
    width: '100%',
    padding: 16,
    borderRadius: 12,
    marginBottom: 20,
  },

  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },

  summaryLabel: {
    fontSize: 14,
  },

  summaryValue: {
    fontSize: 14,
    fontWeight: '600',
  },

  pdfButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    width: '100%',
    marginBottom: 12,
  },

  pdfButtonIcon: {
    fontSize: 20,
    marginRight: 8,
  },

  pdfButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  closeButton: {
    padding: 16,
    borderRadius: 12,
    width: '100%',
    alignItems: 'center',
  },

  closeButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
});
