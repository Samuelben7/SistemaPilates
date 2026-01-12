import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Dimensions,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  Image,
  Platform,
  Share,
  Animated,
  Easing,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import BottomTabBar from '../components/BottomTabBar';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { fetchList, createResource, updateResource, patchResource, apiPost } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// ==========================================
// CORES DOS STATUS (igual AgendaInstrutoras)
// ==========================================
const STATUS_COLORS = {
  finalizada: '#34c759',       // Verde - Finalizadas
  nao_compareceu: '#ff3b30',   // Vermelho - Faltas
  ausencia_justificada: '#007aff', // Azul - Justificadas
  ausencia_profissional: '#af52de', // Roxo - Aus. Instrutora
  aguardando: '#ff9500',       // Laranja - Aguardando
};

// ==========================================
// COMPONENTE GRAFICO DONUT COM ANIMACAO
// ==========================================
const DonutChart = ({ data, size = 180, centerText, centerValue, theme }) => {
  const animatedValues = useRef(data.map(() => new Animated.Value(0))).current;
  const [animProgress, setAnimProgress] = useState(0);
  const progressAnim = useRef(new Animated.Value(0)).current;

  const total = data.reduce((sum, item) => sum + item.valor, 0);

  const segments = data.map((item) => ({
    ...item,
    percentage: total > 0 ? (item.valor / total) * 100 : 0,
  }));

  useEffect(() => {
    // Reset e animar quando os dados mudarem
    progressAnim.setValue(0);

    Animated.timing(progressAnim, {
      toValue: 1,
      duration: 1500,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();

    // Listener para atualizar o progresso
    const listener = progressAnim.addListener(({ value }) => {
      setAnimProgress(value);
    });

    return () => {
      progressAnim.removeListener(listener);
    };
  }, [data, total]);

  // Calcular as bordas para simular um grafico de rosca
  const circleSize = size;
  const strokeWidth = 25;
  const radius = (circleSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <View style={styles.donutContainer}>
      {/* Grafico de Rosca Simplificado com circulos concentricos */}
      <View style={[styles.donutVisual, { width: size, height: size }]}>
        <View style={[styles.donutOuterAnimated, { width: size, height: size }]}>
          {/* Fundo cinza circular */}
          <View style={[styles.donutRingBackground, {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: strokeWidth,
            borderColor: theme.border,
          }]} />

          {/* Segmentos coloridos como arcos */}
          {segments.map((segment, index) => {
            // Calcular offset para cada segmento
            const previousPercentage = segments
              .slice(0, index)
              .reduce((sum, s) => sum + s.percentage, 0);

            const animatedPercentage = segment.percentage * animProgress;
            const dashLength = (animatedPercentage / 100) * circumference;
            const dashOffset = ((100 - previousPercentage * animProgress) / 100) * circumference;

            return (
              <View
                key={index}
                style={[
                  styles.donutRingSegment,
                  {
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    borderWidth: strokeWidth,
                    borderColor: 'transparent',
                    borderTopColor: segment.cor,
                    borderRightColor: animatedPercentage > 25 ? segment.cor : 'transparent',
                    borderBottomColor: animatedPercentage > 50 ? segment.cor : 'transparent',
                    borderLeftColor: animatedPercentage > 75 ? segment.cor : 'transparent',
                    transform: [{ rotate: `${previousPercentage * 3.6 - 90}deg` }],
                    opacity: animatedPercentage > 0 ? 1 : 0,
                  },
                ]}
              />
            );
          })}

          {/* Centro branco */}
          <View style={[styles.donutInnerAnimated, {
            backgroundColor: theme.card,
            width: size - (strokeWidth * 2) - 4,
            height: size - (strokeWidth * 2) - 4,
            borderRadius: (size - (strokeWidth * 2) - 4) / 2,
          }]}>
            <Text style={[styles.donutCenterLabel, { color: theme.textSecondary }]}>
              {centerText}
            </Text>
            <Text style={[styles.donutCenterValue, { color: theme.text }]}>
              {centerValue}
            </Text>
          </View>
        </View>
      </View>

      {/* Barras de progresso com animacao */}
      <View style={styles.donutBars}>
        {segments.map((segment, index) => {
          const animatedWidth = segment.percentage * animProgress;
          const animatedValue = segment.valor * animProgress;

          return (
            <View key={index} style={styles.donutBarItem}>
              <View style={styles.donutBarHeader}>
                <View style={[styles.legendColor, { backgroundColor: segment.cor }]} />
                <Text style={[styles.donutBarLabel, { color: theme.text }]}>
                  {segment.label}
                </Text>
                <Text style={[styles.donutBarPercent, { color: segment.cor }]}>
                  R$ {animatedValue.toFixed(2)}
                </Text>
              </View>
              <View style={[styles.donutBarBg, { backgroundColor: theme.border }]}>
                <View
                  style={[
                    styles.donutBarFill,
                    {
                      backgroundColor: segment.cor,
                      width: `${animatedWidth}%`,
                    },
                  ]}
                />
              </View>
              <Text style={[styles.donutBarPercentSmall, { color: theme.textSecondary }]}>
                {animatedWidth.toFixed(1)}% do total
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
};

// ==========================================
// COMPONENTE GRAFICO DE BARRAS (EVOLUCAO MENSAL)
// ==========================================
const BarChart = ({ data, height = 180, theme }) => {
  if (!data || data.length === 0) {
    return (
      <View style={[styles.emptyChart, { height }]}>
        <Text style={[styles.emptyChartText, { color: theme.textSecondary }]}>
          Sem dados para exibir
        </Text>
      </View>
    );
  }

  // Cores do grafico
  const COR_LUCRO = '#34c759';  // Verde - Lucro Estudio
  const COR_INSTRUTORAS = '#af52de'; // Roxo - Pagamento Instrutoras

  // Encontrar valor maximo para escala (considerando ambas as barras)
  const maxValue = Math.max(...data.map(d =>
    Math.max(d.lucro || 0, d.valor_instrutora || 0)
  ));

  const barWidth = 24;
  const groupWidth = 70; // Largura de cada grupo (mes)
  const chartHeight = height - 60; // Espaco para legenda

  // Formatar valor para exibicao
  const formatValue = (value) => {
    if (value >= 1000) {
      return `${(value / 1000).toFixed(1)}k`;
    }
    return Math.round(value);
  };

  return (
    <View style={{ height }}>
      {/* Legenda no topo */}
      <View style={styles.barChartLegend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: COR_LUCRO }]} />
          <Text style={[styles.legendText, { color: theme.textSecondary }]}>Lucro Estudio</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: COR_INSTRUTORAS }]} />
          <Text style={[styles.legendText, { color: theme.textSecondary }]}>Instrutoras</Text>
        </View>
      </View>

      {/* Grafico com scroll horizontal */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={true}
        contentContainerStyle={styles.barChartScrollContent}
      >
        <View style={[styles.barChartContainer, { height: chartHeight }]}>
          <View style={styles.barChartBars}>
            {data.map((item, index) => {
              const valorLucro = item.lucro || 0;
              const valorInstrutoras = item.valor_instrutora || 0;

              const barHeightLucro = maxValue > 0 ? (valorLucro / maxValue) * (chartHeight - 60) : 0;
              const barHeightInstrutoras = maxValue > 0 ? (valorInstrutoras / maxValue) * (chartHeight - 60) : 0;

              return (
                <View key={index} style={[styles.barGroupItem, { width: groupWidth }]}>
                  {/* Barras lado a lado */}
                  <View style={styles.barPairContainer}>
                    {/* Barra Lucro (Verde) */}
                    <View style={styles.barWithValue}>
                      <Text style={[styles.barValueTop, { color: COR_LUCRO }]}>
                        {formatValue(valorLucro)}
                      </Text>
                      <View
                        style={[
                          styles.bar,
                          {
                            height: Math.max(barHeightLucro, 4),
                            width: barWidth,
                            backgroundColor: COR_LUCRO,
                            borderTopLeftRadius: 4,
                            borderTopRightRadius: 4,
                          },
                        ]}
                      />
                    </View>
                    {/* Barra Instrutoras (Roxo) */}
                    <View style={[styles.barWithValue, { marginLeft: 4 }]}>
                      <Text style={[styles.barValueTop, { color: COR_INSTRUTORAS }]}>
                        {formatValue(valorInstrutoras)}
                      </Text>
                      <View
                        style={[
                          styles.bar,
                          {
                            height: Math.max(barHeightInstrutoras, 4),
                            width: barWidth,
                            backgroundColor: COR_INSTRUTORAS,
                            borderTopLeftRadius: 4,
                            borderTopRightRadius: 4,
                          },
                        ]}
                      />
                    </View>
                  </View>

                  {/* Label do mes */}
                  <Text style={[styles.barLabel, { color: theme.text }]}>
                    {item.mes_nome || item.dia}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

// ==========================================
// COMPONENTE PRINCIPAL
// ==========================================
export default function FinanceiroScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();

  // Extender tema para incluir cores adicionais
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    info: isDarkMode ? '#0a84ff' : '#007aff',
    warning: '#ff9500',
    teal: isDarkMode ? '#30d158' : '#34c759',
  };

  // Estados de dados
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Estados de filtros
  const [mesSelecionado, setMesSelecionado] = useState(new Date().getMonth() + 1);
  const [anoSelecionado, setAnoSelecionado] = useState(new Date().getFullYear());
  const [instrutoraSelecionada, setInstrutoraSelecionada] = useState(null);
  const [tipoPeriodo, setTipoPeriodo] = useState('mensal'); // 'mensal' ou 'anual'

  // Estados de modal
  const [showFiltroModal, setShowFiltroModal] = useState(false);
  const [showInstrutoraModal, setShowInstrutoraModal] = useState(false);
  const [selectedInstrutoraDetail, setSelectedInstrutoraDetail] = useState(null);
  const [showPercentualModal, setShowPercentualModal] = useState(false);
  const [novoPercentual, setNovoPercentual] = useState('');
  const [salvandoPercentual, setSalvandoPercentual] = useState(false);

  // Estados de relatorio
  const [showRelatorioModal, setShowRelatorioModal] = useState(false);
  const [relatorioData, setRelatorioData] = useState(null);
  const [loadingRelatorio, setLoadingRelatorio] = useState(false);

  // Estado do usuario
  const [userTipo, setUserTipo] = useState('estudio');

  // ==========================================
  // MESES PARA FILTRO
  // ==========================================
  const meses = [
    { value: 1, label: 'Janeiro' },
    { value: 2, label: 'Fevereiro' },
    { value: 3, label: 'Marco' },
    { value: 4, label: 'Abril' },
    { value: 5, label: 'Maio' },
    { value: 6, label: 'Junho' },
    { value: 7, label: 'Julho' },
    { value: 8, label: 'Agosto' },
    { value: 9, label: 'Setembro' },
    { value: 10, label: 'Outubro' },
    { value: 11, label: 'Novembro' },
    { value: 12, label: 'Dezembro' },
  ];

  // ==========================================
  // CARREGAR DADOS
  // ==========================================
  const loadDashboard = useCallback(async () => {
    try {
      const userData = await AsyncStorage.getItem('@userData');

      if (userData) {
        const user = JSON.parse(userData);
        setUserTipo(user.tipo);
      }

      const params = {
        mes: mesSelecionado,
        ano: anoSelecionado,
      };

      if (instrutoraSelecionada) {
        params.instrutora_id = instrutoraSelecionada;
      }

      const result = await fetchList(API_ENDPOINTS.FINANCEIRO.DASHBOARD, params);

      if (result.success) {
        setDashboardData(result.data);
      } else {
        console.error('Erro ao carregar dashboard:', result.error);
      }
    } catch (error) {
      console.error('Erro:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [mesSelecionado, anoSelecionado, instrutoraSelecionada]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadDashboard();
  }, [loadDashboard]);

  // ==========================================
  // ATUALIZAR PERCENTUAL
  // ==========================================
  const atualizarPercentual = async () => {
    if (!selectedInstrutoraDetail || !novoPercentual) {
      Alert.alert('Erro', 'Informe o percentual');
      return;
    }

    const percentual = parseFloat(novoPercentual.replace(',', '.'));
    if (isNaN(percentual) || percentual < 0 || percentual > 100) {
      Alert.alert('Erro', 'Percentual deve estar entre 0 e 100');
      return;
    }

    setSalvandoPercentual(true);

    try {
      if (selectedInstrutoraDetail.contrato_id) {
        // Atualizar contrato existente
        const endpoint = API_ENDPOINTS.CONTRATOS.DETAIL(selectedInstrutoraDetail.contrato_id);
        const result = await patchResource(endpoint, {
          percentual_pagamento: percentual,
        });

        if (result.success) {
          Alert.alert('Sucesso', 'Percentual atualizado com sucesso');
          setShowPercentualModal(false);
          setNovoPercentual('');
          loadDashboard();
        } else {
          Alert.alert('Erro', result.error || 'Falha ao atualizar percentual');
        }
      } else {
        // Criar novo contrato
        const hoje = new Date().toISOString().split('T')[0];
        const result = await createResource(API_ENDPOINTS.CONTRATOS.BASE, {
          instrutora: selectedInstrutoraDetail.id,
          percentual_pagamento: percentual,
          data_inicio: hoje,
          ativo: true,
        });

        if (result.success) {
          Alert.alert('Sucesso', 'Contrato criado com sucesso');
          setShowPercentualModal(false);
          setNovoPercentual('');
          loadDashboard();
        } else {
          Alert.alert('Erro', result.error || 'Falha ao criar contrato');
        }
      }
    } catch (error) {
      console.error('Erro:', error);
      Alert.alert('Erro', 'Falha na comunicacao');
    } finally {
      setSalvandoPercentual(false);
    }
  };

  // ==========================================
  // GERAR RELATORIO MENSAL
  // ==========================================
  const gerarRelatorio = async (instrutora) => {
    setLoadingRelatorio(true);
    setShowRelatorioModal(true);

    try {
      const params = {
        instrutora_id: instrutora.id,
        mes: mesSelecionado,
        ano: anoSelecionado,
      };

      const result = await fetchList(`${API_ENDPOINTS.AULAS.BASE}relatorio_instrutora/`, params);

      if (result.success) {
        setRelatorioData(result.data);
      } else {
        Alert.alert('Erro', result.error || 'Falha ao gerar relatorio');
        setShowRelatorioModal(false);
      }
    } catch (error) {
      console.error('Erro:', error);
      Alert.alert('Erro', 'Falha ao gerar relatorio');
      setShowRelatorioModal(false);
    } finally {
      setLoadingRelatorio(false);
    }
  };

  // ==========================================
  // RECALCULAR VALORES DAS AULAS
  // ==========================================
  const recalcularValores = async () => {
    try {
      const result = await apiPost(`${API_ENDPOINTS.AULAS.BASE}recalcular_valores/`, {});

      if (result.success) {
        Alert.alert('Sucesso', result.data.message || 'Valores recalculados com sucesso');
        loadDashboard(); // Recarregar dados
      } else {
        Alert.alert('Erro', result.error || 'Falha ao recalcular valores');
      }
    } catch (error) {
      console.error('Erro:', error);
      Alert.alert('Erro', 'Falha ao recalcular valores');
    }
  };

  // ==========================================
  // GERAR HTML DO RELATORIO PDF
  // ==========================================
  const gerarHtmlRelatorio = () => {
    if (!relatorioData) return '';

    const { estudio, instrutora, periodo, aulas, resumo } = relatorioData;
    const logoHtml = estudio.logo_url
      ? `<img src="${estudio.logo_url}" style="width: 50px; height: 50px; object-fit: contain;" />`
      : `<div style="width: 50px; height: 50px; background: #8B5CF6; border-radius: 25px; display: flex; align-items: center; justify-content: center; color: white; font-size: 18px; font-weight: bold;">${estudio.nome?.charAt(0) || 'S'}</div>`;

    const aulasRows = aulas.map((aula, index) => `
      <tr style="background: ${index % 2 === 0 ? '#f9f9f9' : '#ffffff'};">
        <td style="padding: 4px 6px; border: 1px solid #ddd; text-align: center; font-size: 10px;">${aula.data}</td>
        <td style="padding: 4px 6px; border: 1px solid #ddd; text-align: center; font-size: 10px;">${aula.horario}</td>
        <td style="padding: 4px 6px; border: 1px solid #ddd; font-size: 10px;">${aula.aluno}</td>
        <td style="padding: 4px 6px; border: 1px solid #ddd; font-size: 10px;">${aula.plano}</td>
        <td style="padding: 4px 6px; border: 1px solid #ddd; text-align: right; font-size: 10px;">R$ ${aula.valor_aula.toFixed(2)}</td>
        <td style="padding: 4px 6px; border: 1px solid #ddd; text-align: center; font-size: 10px;">${aula.percentual}%</td>
        <td style="padding: 4px 6px; border: 1px solid #ddd; text-align: right; font-weight: bold; color: #8B5CF6; font-size: 10px;">R$ ${aula.valor_instrutora.toFixed(2)}</td>
      </tr>
    `).join('');

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body {
            font-family: Arial, sans-serif;
            padding: 15px;
            color: #333;
            font-size: 11px;
          }
          .header {
            text-align: center;
            margin-bottom: 15px;
            border-bottom: 2px solid #8B5CF6;
            padding-bottom: 10px;
          }
          .logo {
            margin-bottom: 5px;
          }
          .estudio-nome {
            font-size: 16px;
            font-weight: bold;
            color: #8B5CF6;
            margin-bottom: 3px;
          }
          .info-section {
            display: flex;
            justify-content: space-between;
            margin-bottom: 15px;
            padding: 10px;
            background: #f5f3ff;
            border-radius: 6px;
          }
          .info-box {
            text-align: center;
          }
          .info-label {
            font-size: 9px;
            color: #666;
          }
          .info-value {
            font-size: 12px;
            font-weight: bold;
            color: #333;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 15px;
            font-size: 10px;
          }
          th {
            background: #8B5CF6;
            color: white;
            padding: 6px 4px;
            text-align: center;
            border: 1px solid #7c3aed;
            font-size: 9px;
          }
          .total-row {
            background: #8B5CF6 !important;
            color: white;
            font-weight: bold;
          }
          .total-row td {
            padding: 8px 6px;
            border: 1px solid #7c3aed;
            font-size: 11px;
          }
          .footer {
            margin-top: 15px;
            text-align: center;
            font-size: 9px;
            color: #999;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="logo">
            ${logoHtml}
          </div>
          <div class="estudio-nome">${estudio.nome || 'Estudio'}</div>
          ${estudio.endereco ? `<div style="font-size: 12px; color: #666;">${estudio.endereco}</div>` : ''}
        </div>

        <h3 style="text-align: center; color: #333; margin: 10px 0; font-size: 14px;">Relatorio de Aulas - ${periodo.mes_nome} ${periodo.ano}</h3>

        <div class="info-section">
          <div class="info-box">
            <div class="info-label">Instrutora</div>
            <div class="info-value">${instrutora.nome}</div>
          </div>
          <div class="info-box">
            <div class="info-label">Percentual</div>
            <div class="info-value">${instrutora.percentual}%</div>
          </div>
          <div class="info-box">
            <div class="info-label">Total Aulas</div>
            <div class="info-value">${resumo.total_aulas}</div>
          </div>
          <div class="info-box">
            <div class="info-label">Total a Receber</div>
            <div class="info-value" style="color: #8B5CF6;">R$ ${resumo.total_valor.toFixed(2)}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 10%;">Data</th>
              <th style="width: 12%;">Horario</th>
              <th style="width: 28%;">Aluno</th>
              <th style="width: 20%;">Plano</th>
              <th style="width: 10%;">Aula</th>
              <th style="width: 6%;">%</th>
              <th style="width: 14%;">Valor</th>
            </tr>
          </thead>
          <tbody>
            ${aulasRows}
            <tr class="total-row">
              <td colspan="6" style="text-align: right;">TOTAL A RECEBER:</td>
              <td style="text-align: right;">R$ ${resumo.total_valor.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        <div class="footer">
          Relatorio gerado em ${new Date().toLocaleDateString('pt-BR')} as ${new Date().toLocaleTimeString('pt-BR')}
        </div>
      </body>
      </html>
    `;
  };

  // ==========================================
  // GERAR E COMPARTILHAR PDF
  // ==========================================
  const compartilharRelatorio = async () => {
    if (!relatorioData) return;

    try {
      const html = gerarHtmlRelatorio();

      // Gerar PDF
      const { uri } = await Print.printToFileAsync({
        html,
        base64: false,
      });

      // Verificar se pode compartilhar
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: `Relatorio ${relatorioData.instrutora?.nome || 'Instrutora'}`,
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('PDF Gerado', `Arquivo salvo em: ${uri}`);
      }
    } catch (error) {
      console.error('Erro ao gerar PDF:', error);
      Alert.alert('Erro', 'Falha ao gerar PDF');
    }
  };

  // ==========================================
  // COMPARTILHAR COMO TEXTO (alternativa)
  // ==========================================
  const compartilharTexto = async () => {
    if (!relatorioData) return;

    const { estudio, instrutora, periodo, aulas, resumo } = relatorioData;

    let texto = `${estudio.nome || 'Estudio'}\n`;
    texto += `================================\n`;
    texto += `Relatorio: ${periodo.mes_nome} ${periodo.ano}\n`;
    texto += `Instrutora: ${instrutora.nome}\n`;
    texto += `Percentual: ${instrutora.percentual}%\n\n`;
    texto += `=== AULAS ===\n`;

    aulas.forEach((aula) => {
      texto += `${aula.data} | ${aula.horario}\n`;
      texto += `  Aluno: ${aula.aluno}\n`;
      texto += `  Valor: R$ ${aula.valor_instrutora.toFixed(2)}\n\n`;
    });

    texto += `================================\n`;
    texto += `Total Aulas: ${resumo.total_aulas}\n`;
    texto += `TOTAL A RECEBER: R$ ${resumo.total_valor.toFixed(2)}\n`;

    try {
      await Share.share({
        message: texto,
        title: `Relatorio ${instrutora.nome}`,
      });
    } catch (error) {
      Alert.alert('Erro', 'Falha ao compartilhar');
    }
  };

  // ==========================================
  // FORMATAR VALORES
  // ==========================================
  const formatMoney = (value) => {
    return `R$ ${(value || 0).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  // ==========================================
  // RENDER HEADER (IGUAL LISTARPLANOSSCREEN)
  // ==========================================
  const renderHeader = () => (
    <View style={[styles.header, { backgroundColor: theme.card }]}>
      <TouchableOpacity
        style={styles.backButton}
        onPress={() => navigation.goBack()}
      >
        <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: theme.text }]}>Financeiro</Text>
      <TouchableOpacity
        style={styles.themeButton}
        onPress={toggleTheme}
      >
        <Text style={{ fontSize: 20 }}>
          {isDarkMode ? '☀️' : '🌙'}
        </Text>
      </TouchableOpacity>
    </View>
  );

  // ==========================================
  // RENDER FILTROS DE PERIODO
  // ==========================================
  const renderFiltrosPeriodo = () => (
    <View style={[styles.filtrosContainer, { backgroundColor: theme.card }]}>
      {/* Toggle Mensal/Anual */}
      <View style={styles.tipoPeriodoContainer}>
        <TouchableOpacity
          style={[
            styles.tipoPeriodoBtn,
            tipoPeriodo === 'mensal' && { backgroundColor: theme.primary },
            tipoPeriodo !== 'mensal' && { backgroundColor: theme.background },
          ]}
          onPress={() => setTipoPeriodo('mensal')}
        >
          <Text style={[
            styles.tipoPeriogoText,
            { color: tipoPeriodo === 'mensal' ? '#fff' : theme.text }
          ]}>
            Mensal
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.tipoPeriodoBtn,
            tipoPeriodo === 'anual' && { backgroundColor: theme.primary },
            tipoPeriodo !== 'anual' && { backgroundColor: theme.background },
          ]}
          onPress={() => setTipoPeriodo('anual')}
        >
          <Text style={[
            styles.tipoPeriogoText,
            { color: tipoPeriodo === 'anual' ? '#fff' : theme.text }
          ]}>
            Anual
          </Text>
        </TouchableOpacity>
      </View>

      {/* Periodo selecionado e botao de filtro */}
      <View style={styles.periodoRow}>
        <Text style={[styles.periodoText, { color: theme.textSecondary }]}>
          {tipoPeriodo === 'mensal'
            ? `${meses.find((m) => m.value === mesSelecionado)?.label} de ${anoSelecionado}`
            : `Ano ${anoSelecionado}`
          }
        </Text>
        <TouchableOpacity
          style={[styles.filterButton, { backgroundColor: theme.primary + '20' }]}
          onPress={() => setShowFiltroModal(true)}
        >
          <Text style={[styles.filterButtonText, { color: theme.primary }]}>Filtros</Text>
        </TouchableOpacity>
      </View>

      {/* Limpar filtro de instrutora */}
      {instrutoraSelecionada && (
        <TouchableOpacity
          style={[styles.clearFilter, { backgroundColor: theme.danger + '20' }]}
          onPress={() => setInstrutoraSelecionada(null)}
        >
          <Text style={[styles.clearFilterText, { color: theme.danger }]}>
            Limpar filtro de instrutora
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );

  // ==========================================
  // RENDER RESUMO CARDS
  // ==========================================
  const renderResumoCards = () => {
    if (!dashboardData) return null;

    // Usar dados do mes ou ano dependendo do filtro
    const resumo = tipoPeriodo === 'anual' ? dashboardData.resumo_ano : dashboardData.resumo_mes;
    const totalAulas = resumo.total_aulas || 0;
    const valorAulasDadas = resumo.valor_aulas_dadas || resumo.valor_entradas || 0;

    // Calcular media por aula
    const mediaValorAula = totalAulas > 0 ? valorAulasDadas / totalAulas : 0;

    return (
      <View style={styles.cardsContainer}>
        {/* Card Total Entradas (Matriculas do mes) */}
        <View style={[styles.resumoCard, { backgroundColor: STATUS_COLORS.finalizada + '15' }]}>
          <Text style={[styles.cardLabel, { color: STATUS_COLORS.finalizada }]}>
            {tipoPeriodo === 'anual' ? 'Entradas do Ano' : 'Entradas do Mes'}
          </Text>
          <Text style={[styles.cardValue, { color: theme.text }]}>
            {formatMoney(resumo.valor_entradas)}
          </Text>
          <Text style={[styles.cardSubtext, { color: theme.textSecondary }]}>
            {tipoPeriodo === 'mensal' ? `${dashboardData.resumo_mes.total_matriculas || 0} matriculas` : `${totalAulas} aulas`}
          </Text>
        </View>

        {/* Card Pagamento Instrutoras */}
        <View style={[styles.resumoCard, { backgroundColor: STATUS_COLORS.ausencia_profissional + '15' }]}>
          <Text style={[styles.cardLabel, { color: STATUS_COLORS.ausencia_profissional }]}>
            Pagar Instrutoras
          </Text>
          <Text style={[styles.cardValue, { color: theme.text }]}>
            {formatMoney(resumo.valor_instrutoras)}
          </Text>
          <Text style={[styles.cardSubtext, { color: theme.textSecondary }]}>
            {totalAulas} aulas dadas
          </Text>
        </View>

        {/* Card Lucro */}
        <View style={[styles.resumoCard, { backgroundColor: theme.teal + '15' }]}>
          <Text style={[styles.cardLabel, { color: theme.teal }]}>
            Lucro Estudio
          </Text>
          <Text style={[styles.cardValue, { color: theme.text }]}>
            {formatMoney(resumo.lucro_estudio)}
          </Text>
          <Text style={[styles.cardSubtext, { color: theme.textSecondary }]}>
            Entradas - Instrutoras
          </Text>
        </View>

        {/* Card Media Valor por Aula */}
        <View style={[styles.resumoCard, { backgroundColor: STATUS_COLORS.ausencia_justificada + '15' }]}>
          <Text style={[styles.cardLabel, { color: STATUS_COLORS.ausencia_justificada }]}>
            Media por Aula
          </Text>
          <Text style={[styles.cardValue, { color: theme.text }]}>
            {formatMoney(mediaValorAula)}
          </Text>
          <Text style={[styles.cardSubtext, { color: theme.textSecondary }]}>
            {totalAulas} aulas no periodo
          </Text>
        </View>
      </View>
    );
  };

  // ==========================================
  // RENDER STATUS AULAS (NOVO DESIGN HORIZONTAL)
  // ==========================================
  const renderStatusAulas = () => {
    if (!dashboardData?.status_aulas) return null;

    const { status_aulas } = dashboardData;

    const statusItems = [
      {
        key: 'finalizadas',
        sigla: 'F',
        label: 'Finalizadas',
        cor: STATUS_COLORS.finalizada,
        qtd: status_aulas.finalizadas?.quantidade || 0,
      },
      {
        key: 'nao_compareceu',
        sigla: 'N',
        label: 'Faltas',
        cor: STATUS_COLORS.nao_compareceu,
        qtd: status_aulas.nao_compareceu?.quantidade || 0,
      },
      {
        key: 'ausencia_justificada',
        sigla: 'AJ',
        label: 'Justificadas',
        cor: STATUS_COLORS.ausencia_justificada,
        qtd: status_aulas.ausencia_justificada?.quantidade || 0,
      },
      {
        key: 'ausencia_profissional',
        sigla: 'AP',
        label: 'Aus. Prof.',
        cor: STATUS_COLORS.ausencia_profissional,
        qtd: status_aulas.ausencia_profissional?.quantidade || 0,
      },
      {
        key: 'aguardando',
        sigla: 'A',
        label: 'Aguardando',
        cor: STATUS_COLORS.aguardando,
        qtd: status_aulas.aguardando?.quantidade || 0,
      },
    ];

    return (
      <View style={[styles.section, { backgroundColor: theme.card }]}>
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Status das Aulas
        </Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.statusScrollContent}
        >
          {statusItems.map((item) => (
            <View
              key={item.key}
              style={[styles.statusCard, { backgroundColor: item.cor + '15' }]}
            >
              <View style={[styles.statusIconCircle, { backgroundColor: item.cor }]}>
                <Text style={styles.statusSigla}>{item.sigla}</Text>
              </View>
              <Text style={[styles.statusQtd, { color: theme.text }]}>
                {item.qtd}
              </Text>
              <Text style={[styles.statusLabel, { color: item.cor }]}>
                {item.label}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>
    );
  };

  // ==========================================
  // RENDER GRAFICO DONUT
  // ==========================================
  const renderDonutSection = () => {
    if (!dashboardData?.graficos?.pizza) return null;

    const total =
      (dashboardData.resumo_mes.lucro_estudio || 0) +
      (dashboardData.resumo_mes.valor_instrutoras || 0);

    return (
      <View style={[styles.section, { backgroundColor: theme.card }]}>
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Distribuicao de Receita
        </Text>

        <DonutChart
          data={dashboardData.graficos.pizza}
          size={180}
          centerText="Total"
          centerValue={formatMoney(total)}
          theme={theme}
        />
      </View>
    );
  };

  // ==========================================
  // RENDER GRAFICO MENSAL
  // ==========================================
  const renderGraficoMensal = () => {
    if (!dashboardData?.graficos?.mensal) return null;

    return (
      <View style={[styles.section, { backgroundColor: theme.card }]}>
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Evolucao Mensal
        </Text>
        <BarChart data={dashboardData.graficos.mensal} height={220} theme={theme} />
      </View>
    );
  };

  // ==========================================
  // RENDER INSTRUTORAS
  // ==========================================
  const renderInstrutoras = () => {
    if (!dashboardData?.instrutoras || dashboardData.instrutoras.length === 0) {
      return null;
    }

    return (
      <View style={[styles.section, { backgroundColor: theme.card }]}>
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Pagamento por Instrutora
          </Text>
          <TouchableOpacity
            style={[styles.recalcularBtn, { backgroundColor: theme.primary + '20' }]}
            onPress={() => {
              Alert.alert(
                'Recalcular Valores',
                'Deseja recalcular os valores de todas as aulas dadas? Isso atualizara os valores com base nos contratos atuais.',
                [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Recalcular', onPress: recalcularValores },
                ]
              );
            }}
          >
            <Text style={[styles.recalcularBtnText, { color: theme.primary }]}>Recalcular</Text>
          </TouchableOpacity>
        </View>

        {dashboardData.instrutoras.map((inst, index) => (
          <TouchableOpacity
            key={inst.id}
            style={[
              styles.instrutoraItem,
              { borderBottomColor: theme.border },
              index === dashboardData.instrutoras.length - 1 && { borderBottomWidth: 0 },
            ]}
            onPress={() => {
              setSelectedInstrutoraDetail(inst);
              setNovoPercentual(inst.percentual?.toString() || '');
              setShowInstrutoraModal(true);
            }}
          >
            <View style={styles.instrutoraInfo}>
              {inst.foto_url ? (
                <Image source={{ uri: inst.foto_url }} style={styles.instrutoraFoto} />
              ) : (
                <View style={[styles.instrutoraFotoPlaceholder, { backgroundColor: theme.primary }]}>
                  <Text style={styles.instrutoraIniciais}>
                    {inst.nome?.[0] || 'I'}
                  </Text>
                </View>
              )}
              <View style={styles.instrutoraTexts}>
                <Text style={[styles.instrutoraNome, { color: theme.text }]}>
                  {inst.nome}
                </Text>
                <Text style={[styles.instrutoraAulas, { color: theme.textSecondary }]}>
                  {inst.total_aulas} aulas | {inst.percentual || 0}%
                </Text>
              </View>
            </View>
            <View style={styles.instrutoraValor}>
              <Text style={[styles.instrutoraValorText, { color: STATUS_COLORS.finalizada }]}>
                {formatMoney(inst.valor_a_receber)}
              </Text>
              <View style={styles.instrutoraActions}>
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: theme.primary + '20' }]}
                  onPress={() => {
                    setSelectedInstrutoraDetail(inst);
                    setNovoPercentual(inst.percentual?.toString() || '');
                    setShowPercentualModal(true);
                  }}
                >
                  <Text style={[styles.actionBtnText, { color: theme.primary }]}>
                    Editar %
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: STATUS_COLORS.ausencia_justificada + '20' }]}
                  onPress={() => gerarRelatorio(inst)}
                >
                  <Text style={[styles.actionBtnText, { color: STATUS_COLORS.ausencia_justificada }]}>
                    Relatorio
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  // ==========================================
  // RENDER RESUMO ANUAL
  // ==========================================
  const renderResumoAnual = () => {
    if (!dashboardData?.resumo_ano) return null;

    const { resumo_ano } = dashboardData;

    return (
      <View style={[styles.section, { backgroundColor: theme.card }]}>
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Resumo Anual ({anoSelecionado})
        </Text>

        <View style={styles.resumoAnualGrid}>
          <View style={styles.resumoAnualItem}>
            <Text style={[styles.resumoAnualLabel, { color: theme.textSecondary }]}>
              Total Aulas
            </Text>
            <Text style={[styles.resumoAnualValue, { color: theme.text }]}>
              {resumo_ano.total_aulas}
            </Text>
          </View>

          <View style={styles.resumoAnualItem}>
            <Text style={[styles.resumoAnualLabel, { color: theme.textSecondary }]}>
              Entradas
            </Text>
            <Text style={[styles.resumoAnualValue, { color: STATUS_COLORS.finalizada }]}>
              {formatMoney(resumo_ano.valor_entradas)}
            </Text>
          </View>

          <View style={styles.resumoAnualItem}>
            <Text style={[styles.resumoAnualLabel, { color: theme.textSecondary }]}>
              Instrutoras
            </Text>
            <Text style={[styles.resumoAnualValue, { color: STATUS_COLORS.ausencia_profissional }]}>
              {formatMoney(resumo_ano.valor_instrutoras)}
            </Text>
          </View>

          <View style={styles.resumoAnualItem}>
            <Text style={[styles.resumoAnualLabel, { color: theme.textSecondary }]}>
              Lucro
            </Text>
            <Text style={[styles.resumoAnualValue, { color: theme.teal }]}>
              {formatMoney(resumo_ano.lucro_estudio)}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  // ==========================================
  // MODAL FILTROS
  // ==========================================
  const renderFiltroModal = () => (
    <Modal
      visible={showFiltroModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowFiltroModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Filtrar Periodo
            </Text>
            <TouchableOpacity onPress={() => setShowFiltroModal(false)}>
              <Text style={[styles.modalClose, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.modalLabel, { color: theme.text }]}>Mes</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.mesesScroll}
          >
            {meses.map((mes) => (
              <TouchableOpacity
                key={mes.value}
                style={[
                  styles.mesButton,
                  {
                    backgroundColor:
                      mesSelecionado === mes.value ? theme.primary : theme.background,
                  },
                ]}
                onPress={() => setMesSelecionado(mes.value)}
              >
                <Text
                  style={[
                    styles.mesButtonText,
                    {
                      color: mesSelecionado === mes.value ? '#fff' : theme.text,
                    },
                  ]}
                >
                  {mes.label.substring(0, 3)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={[styles.modalLabel, { color: theme.text, marginTop: 16 }]}>
            Ano
          </Text>
          <View style={styles.anosContainer}>
            {[2024, 2025, 2026].map((ano) => (
              <TouchableOpacity
                key={ano}
                style={[
                  styles.anoButton,
                  {
                    backgroundColor:
                      anoSelecionado === ano ? theme.primary : theme.background,
                  },
                ]}
                onPress={() => setAnoSelecionado(ano)}
              >
                <Text
                  style={[
                    styles.anoButtonText,
                    { color: anoSelecionado === ano ? '#fff' : theme.text },
                  ]}
                >
                  {ano}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.modalButton, { backgroundColor: theme.primary }]}
            onPress={() => {
              setShowFiltroModal(false);
              loadDashboard();
            }}
          >
            <Text style={styles.modalButtonText}>Aplicar Filtros</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  // ==========================================
  // MODAL PERCENTUAL
  // ==========================================
  const renderPercentualModal = () => (
    <Modal
      visible={showPercentualModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowPercentualModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Definir Percentual
            </Text>
            <TouchableOpacity onPress={() => setShowPercentualModal(false)}>
              <Text style={[styles.modalClose, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          {selectedInstrutoraDetail && (
            <>
              <Text style={[styles.instrutoraModalNome, { color: theme.text }]}>
                {selectedInstrutoraDetail.nome}
              </Text>

              <Text style={[styles.modalLabel, { color: theme.textSecondary }]}>
                Percentual de pagamento por aula (%)
              </Text>

              <TextInput
                style={[
                  styles.percentualInput,
                  { backgroundColor: theme.background, color: theme.text, borderColor: theme.border },
                ]}
                value={novoPercentual}
                onChangeText={setNovoPercentual}
                keyboardType="decimal-pad"
                placeholder="Ex: 40"
                placeholderTextColor={theme.textSecondary}
              />

              <Text style={[styles.percentualInfo, { color: theme.textSecondary }]}>
                Valor base = Valor do plano / Quantidade de aulas do plano.{'\n'}
                A instrutora recebe {novoPercentual || '0'}% desse valor base por cada aula dada.
              </Text>

              <TouchableOpacity
                style={[
                  styles.modalButton,
                  { backgroundColor: theme.primary, opacity: salvandoPercentual ? 0.6 : 1 },
                ]}
                onPress={atualizarPercentual}
                disabled={salvandoPercentual}
              >
                {salvandoPercentual ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.modalButtonText}>Salvar Percentual</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </Modal>
  );

  // ==========================================
  // MODAL INSTRUTORA DETALHES
  // ==========================================
  const renderInstrutoraModal = () => (
    <Modal
      visible={showInstrutoraModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowInstrutoraModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Detalhes da Instrutora
            </Text>
            <TouchableOpacity onPress={() => setShowInstrutoraModal(false)}>
              <Text style={[styles.modalClose, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          {selectedInstrutoraDetail && (
            <View style={styles.instrutoraModalContent}>
              {selectedInstrutoraDetail.foto_url ? (
                <Image
                  source={{ uri: selectedInstrutoraDetail.foto_url }}
                  style={styles.instrutoraModalFoto}
                />
              ) : (
                <View
                  style={[
                    styles.instrutoraModalFotoPlaceholder,
                    { backgroundColor: theme.primary },
                  ]}
                >
                  <Text style={styles.instrutoraModalIniciais}>
                    {selectedInstrutoraDetail.nome?.[0] || 'I'}
                  </Text>
                </View>
              )}

              <Text style={[styles.instrutoraModalNome, { color: theme.text }]}>
                {selectedInstrutoraDetail.nome}
              </Text>

              <View style={styles.instrutoraModalStats}>
                <View style={[styles.statCard, { backgroundColor: STATUS_COLORS.finalizada + '15' }]}>
                  <Text style={[styles.statValue, { color: STATUS_COLORS.finalizada }]}>
                    {selectedInstrutoraDetail.total_aulas}
                  </Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                    Aulas no Mes
                  </Text>
                </View>

                <View style={[styles.statCard, { backgroundColor: STATUS_COLORS.ausencia_profissional + '15' }]}>
                  <Text style={[styles.statValue, { color: STATUS_COLORS.ausencia_profissional }]}>
                    {selectedInstrutoraDetail.percentual || 0}%
                  </Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                    Percentual
                  </Text>
                </View>

                <View style={[styles.statCard, { backgroundColor: theme.teal + '15' }]}>
                  <Text style={[styles.statValue, { color: theme.teal }]}>
                    {formatMoney(selectedInstrutoraDetail.valor_a_receber)}
                  </Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                    A Receber
                  </Text>
                </View>
              </View>

              <View style={styles.modalButtonsRow}>
                <TouchableOpacity
                  style={[styles.modalButtonHalf, { backgroundColor: theme.primary }]}
                  onPress={() => {
                    setShowInstrutoraModal(false);
                    setShowPercentualModal(true);
                  }}
                >
                  <Text style={styles.modalButtonText}>Editar %</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalButtonHalf, { backgroundColor: STATUS_COLORS.ausencia_justificada }]}
                  onPress={() => {
                    setShowInstrutoraModal(false);
                    gerarRelatorio(selectedInstrutoraDetail);
                  }}
                >
                  <Text style={styles.modalButtonText}>Gerar Relatorio</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );

  // ==========================================
  // MODAL RELATORIO (NOVO COM PDF)
  // ==========================================
  const renderRelatorioModal = () => (
    <Modal
      visible={showRelatorioModal}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setShowRelatorioModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContentFull, { backgroundColor: theme.card }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Relatorio Mensal
            </Text>
            <TouchableOpacity onPress={() => setShowRelatorioModal(false)}>
              <Text style={[styles.modalClose, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          {loadingRelatorio ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={theme.primary} />
              <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
                Gerando relatorio...
              </Text>
            </View>
          ) : relatorioData ? (
            <ScrollView style={styles.relatorioScroll}>
              {/* Cabecalho com Logo do Estudio */}
              <View style={[styles.relatorioHeader, { backgroundColor: theme.primary + '15' }]}>
                {relatorioData.estudio?.logo_url ? (
                  <Image
                    source={{ uri: relatorioData.estudio.logo_url }}
                    style={styles.relatorioLogo}
                  />
                ) : (
                  <View style={[styles.relatorioLogoPlaceholder, { backgroundColor: theme.primary }]}>
                    <Text style={styles.relatorioLogoText}>
                      {relatorioData.estudio?.nome?.charAt(0) || 'S'}
                    </Text>
                  </View>
                )}
                <Text style={[styles.relatorioTitulo, { color: theme.primary }]}>
                  {relatorioData.estudio?.nome || 'Estudio'}
                </Text>
                <Text style={[styles.relatorioSubtitulo, { color: theme.textSecondary }]}>
                  {relatorioData.periodo?.mes_nome} {relatorioData.periodo?.ano}
                </Text>
              </View>

              {/* Info da Instrutora */}
              <View style={[styles.relatorioSection, { backgroundColor: theme.background }]}>
                <Text style={[styles.relatorioSectionTitle, { color: theme.text }]}>
                  Instrutora
                </Text>
                <Text style={[styles.relatorioText, { color: theme.text }]}>
                  {relatorioData.instrutora?.nome}
                </Text>
                <Text style={[styles.relatorioText, { color: theme.textSecondary }]}>
                  {relatorioData.instrutora?.email}
                </Text>
                <Text style={[styles.relatorioText, { color: STATUS_COLORS.ausencia_profissional }]}>
                  Percentual: {relatorioData.instrutora?.percentual || 0}%
                </Text>
              </View>

              {/* Resumo */}
              <View style={[styles.relatorioSection, { backgroundColor: theme.background }]}>
                <Text style={[styles.relatorioSectionTitle, { color: theme.text }]}>
                  Resumo
                </Text>
                <View style={styles.relatorioResumoRow}>
                  <Text style={[styles.relatorioLabel, { color: theme.textSecondary }]}>
                    Total de aulas:
                  </Text>
                  <Text style={[styles.relatorioValue, { color: theme.text }]}>
                    {relatorioData.resumo?.total_aulas || 0}
                  </Text>
                </View>
                <View style={[styles.relatorioResumoRow, styles.relatorioTotalRow]}>
                  <Text style={[styles.relatorioLabelBold, { color: STATUS_COLORS.finalizada }]}>
                    TOTAL A RECEBER:
                  </Text>
                  <Text style={[styles.relatorioValueBold, { color: STATUS_COLORS.finalizada }]}>
                    {formatMoney(relatorioData.resumo?.total_valor || 0)}
                  </Text>
                </View>
              </View>

              {/* Tabela de Aulas (estilo planilha) */}
              <View style={[styles.relatorioSection, { backgroundColor: theme.background }]}>
                <Text style={[styles.relatorioSectionTitle, { color: theme.text }]}>
                  Detalhamento das Aulas
                </Text>

                {/* Header da tabela */}
                <View style={[styles.tabelaHeader, { backgroundColor: theme.primary }]}>
                  <Text style={[styles.tabelaHeaderText, { flex: 1.5 }]}>Data</Text>
                  <Text style={[styles.tabelaHeaderText, { flex: 2 }]}>Horario</Text>
                  <Text style={[styles.tabelaHeaderText, { flex: 3 }]}>Aluno</Text>
                  <Text style={[styles.tabelaHeaderText, { flex: 1.5 }]}>Valor</Text>
                </View>

                {/* Linhas da tabela */}
                {relatorioData.aulas?.map((aula, index) => (
                  <View
                    key={index}
                    style={[
                      styles.tabelaRow,
                      {
                        backgroundColor: index % 2 === 0 ? theme.card : theme.background,
                        borderBottomColor: theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.tabelaCell, { flex: 1.5, color: theme.text }]}>
                      {aula.data}
                    </Text>
                    <Text style={[styles.tabelaCell, { flex: 2, color: theme.textSecondary }]}>
                      {aula.horario}
                    </Text>
                    <Text style={[styles.tabelaCell, { flex: 3, color: theme.text }]} numberOfLines={1}>
                      {aula.aluno}
                    </Text>
                    <Text style={[styles.tabelaCell, { flex: 1.5, color: STATUS_COLORS.finalizada, fontWeight: 'bold' }]}>
                      R$ {aula.valor_instrutora?.toFixed(2)}
                    </Text>
                  </View>
                ))}

                {/* Total */}
                <View style={[styles.tabelaTotal, { backgroundColor: theme.primary }]}>
                  <Text style={[styles.tabelaTotalLabel, { flex: 6.5 }]}>TOTAL:</Text>
                  <Text style={[styles.tabelaTotalValue, { flex: 1.5 }]}>
                    R$ {relatorioData.resumo?.total_valor?.toFixed(2)}
                  </Text>
                </View>
              </View>

              {/* Botoes de Compartilhamento */}
              <View style={styles.compartilharButtonsContainer}>
                <TouchableOpacity
                  style={[styles.compartilharButtonHalf, { backgroundColor: STATUS_COLORS.ausencia_justificada }]}
                  onPress={compartilharRelatorio}
                >
                  <Text style={styles.compartilharButtonText}>Enviar PDF</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.compartilharButtonHalf, { backgroundColor: theme.primary }]}
                  onPress={compartilharTexto}
                >
                  <Text style={styles.compartilharButtonText}>Enviar Texto</Text>
                </TouchableOpacity>
              </View>

              <View style={{ height: 40 }} />
            </ScrollView>
          ) : (
            <View style={styles.loadingContainer}>
              <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
                Nenhum dado encontrado
              </Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );

  // ==========================================
  // LOADING
  // ==========================================
  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={theme.primary} />
        <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
          Carregando dados financeiros...
        </Text>
      </View>
    );
  }

  // ==========================================
  // RENDER PRINCIPAL
  // ==========================================
  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {renderHeader()}

      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.primary]}
            tintColor={theme.primary}
          />
        }
      >
        {renderFiltrosPeriodo()}
        {renderResumoCards()}
        {renderStatusAulas()}
        {renderDonutSection()}
        {renderGraficoMensal()}
        {userTipo === 'estudio' && renderInstrutoras()}
        {tipoPeriodo === 'anual' && renderResumoAnual()}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Footer Navigation */}
      <BottomTabBar activeTab="financeiro" />

      {renderFiltroModal()}
      {renderPercentualModal()}
      {renderInstrutoraModal()}
      {renderRelatorioModal()}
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

  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },

  loadingText: {
    marginTop: 16,
    fontSize: 14,
  },

  // Header (igual ListarPlanosScreen)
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

  // Filtros de Periodo
  filtrosContainer: {
    margin: 16,
    padding: 16,
    borderRadius: 16,
  },

  tipoPeriodoContainer: {
    flexDirection: 'row',
    marginBottom: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },

  tipoPeriodoBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
  },

  tipoPeriogoText: {
    fontSize: 14,
    fontWeight: '600',
  },

  periodoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  filterButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },

  filterButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },

  periodoText: {
    fontSize: 16,
    fontWeight: '500',
  },

  clearFilter: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    alignItems: 'center',
  },

  clearFilterText: {
    fontSize: 12,
    fontWeight: '600',
  },

  scrollView: {
    flex: 1,
  },

  // Cards de Resumo
  cardsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingTop: 20,
    gap: 12,
  },

  resumoCard: {
    width: (SCREEN_WIDTH - 44) / 2,
    padding: 16,
    borderRadius: 16,
  },

  cardLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },

  cardValue: {
    fontSize: 18,
    fontWeight: 'bold',
  },

  cardSubtext: {
    fontSize: 12,
    marginTop: 4,
  },

  // Secoes
  section: {
    margin: 16,
    marginBottom: 0,
    padding: 20,
    borderRadius: 20,
  },

  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 16,
  },

  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },

  recalcularBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },

  recalcularBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },

  // Status Aulas - Novo Design Horizontal
  statusScrollContent: {
    paddingRight: 8,
    gap: 12,
  },

  statusCard: {
    width: 80,
    paddingVertical: 16,
    paddingHorizontal: 8,
    borderRadius: 16,
    alignItems: 'center',
  },

  statusIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },

  statusSigla: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },

  statusQtd: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  statusLabel: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },

  // Donut Chart com Animacao
  donutContainer: {
    alignItems: 'center',
  },

  donutVisual: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },

  donutOuterAnimated: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },

  donutRingBackground: {
    position: 'absolute',
    backgroundColor: 'transparent',
  },

  donutRingSegment: {
    position: 'absolute',
    backgroundColor: 'transparent',
  },

  donutInnerAnimated: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },

  donutCenterLabel: {
    fontSize: 12,
  },

  donutCenterValue: {
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'center',
  },

  donutBars: {
    width: '100%',
    gap: 16,
  },

  donutBarItem: {
    width: '100%',
  },

  donutBarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },

  donutBarLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: 8,
  },

  donutBarPercent: {
    fontSize: 14,
    fontWeight: 'bold',
  },

  donutBarPercentSmall: {
    fontSize: 11,
    marginTop: 4,
    textAlign: 'right',
  },

  donutBarBg: {
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
  },

  donutBarFill: {
    height: '100%',
    borderRadius: 5,
  },

  legendColor: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },

  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 6,
  },

  legendText: {
    fontSize: 12,
  },

  // Bar Chart
  barChartContainer: {
    width: '100%',
  },

  barChartScrollContent: {
    paddingHorizontal: 8,
  },

  barChartLegend: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: 20,
    gap: 20,
  },

  barChartBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    height: '100%',
    paddingBottom: 20,
  },

  barGroupItem: {
    alignItems: 'center',
    marginHorizontal: 4,
  },

  barValuesRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: 4,
    gap: 8,
  },

  barValueSmall: {
    fontSize: 9,
    fontWeight: '600',
  },

  barPairContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },

  barWithValue: {
    alignItems: 'center',
    justifyContent: 'flex-end',
  },

  barValueTop: {
    fontSize: 8,
    fontWeight: '600',
    marginBottom: 2,
  },

  barItem: {
    alignItems: 'center',
  },

  barValue: {
    fontSize: 10,
    fontWeight: '600',
    marginBottom: 4,
  },

  bar: {
    borderRadius: 4,
  },

  barLabel: {
    fontSize: 11,
    marginTop: 6,
    fontWeight: '600',
  },

  emptyChart: {
    justifyContent: 'center',
    alignItems: 'center',
  },

  emptyChartText: {
    fontSize: 14,
  },

  // Instrutoras
  instrutoraItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
  },

  instrutoraInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },

  instrutoraFoto: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },

  instrutoraFotoPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },

  instrutoraIniciais: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },

  instrutoraTexts: {
    marginLeft: 12,
    flex: 1,
  },

  instrutoraNome: {
    fontSize: 14,
    fontWeight: '600',
  },

  instrutoraAulas: {
    fontSize: 12,
    marginTop: 2,
  },

  instrutoraValor: {
    alignItems: 'flex-end',
  },

  instrutoraValorText: {
    fontSize: 16,
    fontWeight: 'bold',
  },

  instrutoraActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },

  actionBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },

  actionBtnText: {
    fontSize: 10,
    fontWeight: '600',
  },

  // Resumo Anual
  resumoAnualGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },

  resumoAnualItem: {
    alignItems: 'center',
    width: '23%',
    minWidth: 70,
  },

  resumoAnualLabel: {
    fontSize: 11,
    marginBottom: 4,
    textAlign: 'center',
  },

  resumoAnualValue: {
    fontSize: 13,
    fontWeight: 'bold',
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

  modalContentFull: {
    flex: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginTop: Platform.OS === 'ios' ? 60 : 40,
  },

  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 24,
    paddingTop: 24,
  },

  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },

  modalClose: {
    fontSize: 20,
    fontWeight: 'bold',
    padding: 4,
  },

  modalLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 12,
  },

  mesesScroll: {
    maxHeight: 50,
  },

  mesButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    marginRight: 8,
  },

  mesButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },

  anosContainer: {
    flexDirection: 'row',
    gap: 12,
  },

  anoButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },

  anoButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },

  modalButton: {
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 24,
  },

  modalButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },

  modalButtonsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
    width: '100%',
  },

  modalButtonHalf: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },

  // Modal Percentual
  percentualInput: {
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1,
  },

  percentualInfo: {
    fontSize: 12,
    marginTop: 12,
    textAlign: 'center',
    lineHeight: 18,
  },

  // Modal Instrutora
  instrutoraModalContent: {
    alignItems: 'center',
  },

  instrutoraModalFoto: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },

  instrutoraModalFotoPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },

  instrutoraModalIniciais: {
    color: '#fff',
    fontSize: 28,
    fontWeight: 'bold',
  },

  instrutoraModalNome: {
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 12,
    marginBottom: 16,
    textAlign: 'center',
  },

  instrutoraModalStats: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },

  statCard: {
    flex: 1,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },

  statValue: {
    fontSize: 18,
    fontWeight: 'bold',
  },

  statLabel: {
    fontSize: 10,
    marginTop: 4,
    textAlign: 'center',
  },

  // Relatorio
  relatorioScroll: {
    flex: 1,
  },

  relatorioHeader: {
    padding: 20,
    alignItems: 'center',
  },

  relatorioTitulo: {
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
  },

  relatorioSubtitulo: {
    fontSize: 12,
    marginTop: 4,
  },

  relatorioSection: {
    margin: 16,
    marginBottom: 0,
    padding: 16,
    borderRadius: 12,
  },

  relatorioSectionTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 12,
  },

  relatorioText: {
    fontSize: 14,
    marginBottom: 4,
  },

  relatorioResumoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },

  relatorioTotalRow: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#ccc',
  },

  relatorioLabel: {
    fontSize: 14,
  },

  relatorioValue: {
    fontSize: 14,
    fontWeight: '600',
  },

  relatorioLabelBold: {
    fontSize: 14,
    fontWeight: 'bold',
  },

  relatorioValueBold: {
    fontSize: 16,
    fontWeight: 'bold',
  },

  relatorioDia: {
    margin: 16,
    marginBottom: 8,
    padding: 16,
    borderRadius: 12,
  },

  relatorioDiaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },

  relatorioDiaData: {
    fontSize: 14,
    fontWeight: 'bold',
  },

  relatorioDiaSemana: {
    fontSize: 12,
    marginLeft: 8,
  },

  relatorioAula: {
    paddingVertical: 8,
    borderBottomWidth: 1,
  },

  relatorioAulaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },

  relatorioAulaHorario: {
    fontSize: 12,
    fontWeight: '600',
  },

  relatorioAulaAluno: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
    textAlign: 'right',
    marginLeft: 8,
  },

  relatorioAulaPlano: {
    fontSize: 11,
  },

  relatorioAulaValor: {
    fontSize: 12,
    fontWeight: 'bold',
  },

  relatorioDiaTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 8,
  },

  relatorioDiaTotalLabel: {
    fontSize: 12,
    fontWeight: '600',
  },

  relatorioDiaTotalValor: {
    fontSize: 14,
    fontWeight: 'bold',
  },

  compartilharButton: {
    marginHorizontal: 16,
    marginTop: 16,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },

  compartilharButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },

  // Novos estilos para relatorio com tabela
  relatorioLogo: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginBottom: 10,
  },

  relatorioLogoPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },

  relatorioLogoText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#fff',
  },

  // Estilos de tabela (estilo planilha)
  tabelaHeader: {
    flexDirection: 'row',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginBottom: 4,
  },

  tabelaHeaderText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: 'bold',
    textAlign: 'center',
  },

  tabelaRow: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
  },

  tabelaCell: {
    fontSize: 11,
    textAlign: 'center',
  },

  tabelaTotal: {
    flexDirection: 'row',
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginTop: 4,
  },

  tabelaTotalLabel: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'right',
    paddingRight: 10,
  },

  tabelaTotalValue: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'center',
  },

  // Botoes de compartilhamento
  compartilharButtonsContainer: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 16,
    gap: 12,
  },

  compartilharButtonHalf: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
});
