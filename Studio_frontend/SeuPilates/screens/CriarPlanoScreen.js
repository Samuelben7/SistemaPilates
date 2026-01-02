import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';

export default function CriarPlanoScreen({ route, navigation }) {
  const planoId = route.params?.planoId; // Se existe, é edição
  const isEditing = !!planoId;
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Dados do formulário
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState('fixo'); // 'fixo' ou 'rotativo'
  const [periodicidade, setPeriodicidade] = useState('mensal');
  const [vezesPoрSemana, setVezesPoрSemana] = useState('');
  const [quantidadeAulas, setQuantidadeAulas] = useState('');
  const [valorTotal, setValorTotal] = useState('');
  const [duracaoAulaMinutos, setDuracaoAulaMinutos] = useState('60');
  const [ativo, setAtivo] = useState(true);

  // Extender tema para incluir cores adicionais
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    warning: '#ff9500',
    success: '#34c759',
    input: isDarkMode ? '#48484a' : '#f2f2f7',
    placeholder: '#8e8e93',
  };

  const API_URL = 'http://192.168.1.114:8000/api';

  useEffect(() => {
    if (isEditing) {
      loadPlano();
    }
  }, []);

  const loadPlano = async () => {
    setLoading(true);
    try {
      const token = await AsyncStorage.getItem('@accessToken');
      const response = await fetch(`${API_URL}/planos/${planoId}/`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (response.ok) {
        const data = await response.json();
        setNome(data.nome);
        setTipo(data.tipo);
        setPeriodicidade(data.periodicidade);
        setVezesPoрSemana(data.vezes_por_semana?.toString() || '');
        setQuantidadeAulas(data.quantidade_aulas?.toString() || '');
        setValorTotal(data.valor_total?.toString() || '');
        setDuracaoAulaMinutos(data.duracao_aula_minutos?.toString() || '60');
        setAtivo(data.ativo);
      } else {
        Alert.alert('Erro', 'Não foi possível carregar o plano');
        navigation.goBack();
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão');
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    // Validações
    if (!nome.trim()) {
      Alert.alert('Atenção', 'Informe o nome do plano');
      return;
    }

    if (tipo === 'fixo' && !vezesPoрSemana) {
      Alert.alert('Atenção', 'Informe quantas vezes por semana');
      return;
    }

    if (tipo === 'rotativo' && !quantidadeAulas) {
      Alert.alert('Atenção', 'Informe a quantidade de aulas');
      return;
    }

    if (!valorTotal) {
      Alert.alert('Atenção', 'Informe o valor total do plano');
      return;
    }

    setSaving(true);

    try {
      const token = await AsyncStorage.getItem('@accessToken');

      const body = {
        nome: nome.trim(),
        tipo,
        periodicidade,
        valor_total: parseFloat(valorTotal),
        duracao_aula_minutos: parseInt(duracaoAulaMinutos),
        ativo,
      };

      if (tipo === 'fixo') {
        body.vezes_por_semana = parseInt(vezesPoрSemana);
      } else {
        body.quantidade_aulas = parseInt(quantidadeAulas);
      }

      const url = isEditing
        ? `${API_URL}/planos/${planoId}/`
        : `${API_URL}/planos/`;

      const method = isEditing ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        Alert.alert(
          'Sucesso! 🎉',
          `Plano ${isEditing ? 'atualizado' : 'criado'} com sucesso`,
          [{ text: 'OK', onPress: () => navigation.goBack() }]
        );
      } else {
        const error = await response.json();
        Alert.alert('Erro', JSON.stringify(error));
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha ao salvar plano');
      console.error(error);
    } finally {
      setSaving(false);
    }
  };

  const calcularPreviewValores = () => {
    const valor = parseFloat(valorTotal) || 0;
    
    if (tipo === 'fixo') {
      const vezes = parseInt(vezesPoрSemana) || 0;
      const semanasPorPeriodo = {
        'semanal': 1,
        'mensal': 4,
        'trimestral': 12,
        'semestral': 24,
        'anual': 48,
      };
      const semanas = semanasPorPeriodo[periodicidade] || 4;
      const totalAulas = semanas * vezes;
      const valorPorAula = totalAulas > 0 ? valor / totalAulas : 0;
      
      return {
        totalAulas,
        valorPorAula: valorPorAula.toFixed(2),
      };
    } else {
      const aulas = parseInt(quantidadeAulas) || 0;
      const valorPorAula = aulas > 0 ? valor / aulas : 0;
      
      return {
        totalAulas: aulas,
        valorPorAula: valorPorAula.toFixed(2),
      };
    }
  };

  const preview = calcularPreviewValores();

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <StatusBar style={isDarkMode ? 'light' : 'dark'} />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
            Carregando plano...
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
          {isEditing ? 'Editar Plano' : 'Criar Plano'}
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

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Nome do Plano */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: theme.text }]}>
            Nome do Plano *
          </Text>
          <TextInput
            style={[
              styles.input,
              { 
                backgroundColor: theme.input,
                color: theme.text,
                borderColor: theme.border,
              }
            ]}
            placeholder="Ex: Mensal 3x Semana"
            placeholderTextColor={theme.placeholder}
            value={nome}
            onChangeText={setNome}
          />
        </View>

        {/* Tipo do Plano */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: theme.text }]}>
            Tipo do Plano *
          </Text>
          <View style={styles.toggleContainer}>
            <TouchableOpacity
              style={[
                styles.toggleButton,
                tipo === 'fixo' && { backgroundColor: theme.primary },
                { borderColor: theme.border }
              ]}
              onPress={() => setTipo('fixo')}
            >
              <Text style={[
                styles.toggleText,
                { color: tipo === 'fixo' ? '#fff' : theme.text }
              ]}>
                📅 Fixo
              </Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[
                styles.toggleButton,
                tipo === 'rotativo' && { backgroundColor: theme.primary },
                { borderColor: theme.border }
              ]}
              onPress={() => setTipo('rotativo')}
            >
              <Text style={[
                styles.toggleText,
                { color: tipo === 'rotativo' ? '#fff' : theme.text }
              ]}>
                🔄 Rotativo
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={[styles.hint, { color: theme.textSecondary }]}>
            {tipo === 'fixo' 
              ? 'Dias fixos na semana (ex: toda segunda e quarta)'
              : 'Pacote de aulas avulsas (ex: pacote com 10 aulas)'}
          </Text>
        </View>

        {/* Periodicidade (apenas para planos fixos) */}
        {tipo === 'fixo' && (
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: theme.text }]}>
              Periodicidade *
            </Text>
            <View style={styles.chipContainer}>
              {[
                { value: 'semanal', label: 'Semanal' },
                { value: 'mensal', label: 'Mensal' },
                { value: 'trimestral', label: 'Trimestral' },
                { value: 'semestral', label: 'Semestral' },
                { value: 'anual', label: 'Anual' },
              ].map((item) => (
                <TouchableOpacity
                  key={item.value}
                  style={[
                    styles.chip,
                    periodicidade === item.value && { backgroundColor: theme.primary },
                    { borderColor: theme.border }
                  ]}
                  onPress={() => setPeriodicidade(item.value)}
                >
                  <Text style={[
                    styles.chipText,
                    { color: periodicidade === item.value ? '#fff' : theme.text }
                  ]}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Vezes por Semana (apenas para fixos) */}
        {tipo === 'fixo' && (
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: theme.text }]}>
              Vezes por Semana *
            </Text>
            <View style={styles.chipContainer}>
              {['1', '2', '3', '4', '5', '6', '7'].map((num) => (
                <TouchableOpacity
                  key={num}
                  style={[
                    styles.chipSmall,
                    vezesPoрSemana === num && { backgroundColor: theme.primary },
                    { borderColor: theme.border }
                  ]}
                  onPress={() => setVezesPoрSemana(num)}
                >
                  <Text style={[
                    styles.chipText,
                    { color: vezesPoрSemana === num ? '#fff' : theme.text }
                  ]}>
                    {num}x
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Quantidade de Aulas (apenas para rotativos) */}
        {tipo === 'rotativo' && (
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: theme.text }]}>
              Quantidade de Aulas *
            </Text>
            <TextInput
              style={[
                styles.input,
                { 
                  backgroundColor: theme.input,
                  color: theme.text,
                  borderColor: theme.border,
                }
              ]}
              placeholder="Ex: 10"
              placeholderTextColor={theme.placeholder}
              keyboardType="numeric"
              value={quantidadeAulas}
              onChangeText={setQuantidadeAulas}
            />
          </View>
        )}

        {/* Valor Total */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: theme.text }]}>
            Valor Total (R$) *
          </Text>
          <TextInput
            style={[
              styles.input,
              { 
                backgroundColor: theme.input,
                color: theme.text,
                borderColor: theme.border,
              }
            ]}
            placeholder="Ex: 300.00"
            placeholderTextColor={theme.placeholder}
            keyboardType="decimal-pad"
            value={valorTotal}
            onChangeText={setValorTotal}
          />
        </View>

        {/* Duração da Aula */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: theme.text }]}>
            Duração da Aula (minutos)
          </Text>
          <View style={styles.chipContainer}>
            {['30', '45', '60', '90', '120'].map((min) => (
              <TouchableOpacity
                key={min}
                style={[
                  styles.chip,
                  duracaoAulaMinutos === min && { backgroundColor: theme.primary },
                  { borderColor: theme.border }
                ]}
                onPress={() => setDuracaoAulaMinutos(min)}
              >
                <Text style={[
                  styles.chipText,
                  { color: duracaoAulaMinutos === min ? '#fff' : theme.text }
                ]}>
                  {min}min
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Plano Ativo */}
        <View style={[styles.switchContainer, { backgroundColor: theme.card }]}>
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={[styles.switchLabel, { color: theme.text }]}>
              Plano Ativo
            </Text>
            <Text style={[styles.switchHint, { color: theme.textSecondary }]}>
              Apenas planos ativos ficam disponíveis para matrícula
            </Text>
          </View>
          <Switch
            value={ativo}
            onValueChange={setAtivo}
            trackColor={{ false: theme.border, true: theme.primary + '80' }}
            thumbColor={ativo ? theme.primary : theme.textSecondary}
          />
        </View>

        {/* Preview dos Cálculos */}
        {valorTotal && (tipo === 'fixo' ? vezesPoрSemana : quantidadeAulas) && (
          <View style={[styles.previewCard, { backgroundColor: theme.primary + '15' }]}>
            <Text style={[styles.previewTitle, { color: theme.primary }]}>
              📊 Preview dos Valores
            </Text>
            
            <View style={styles.previewRow}>
              <Text style={[styles.previewLabel, { color: theme.text }]}>
                Total de aulas:
              </Text>
              <Text style={[styles.previewValue, { color: theme.text }]}>
                {preview.totalAulas} aulas
              </Text>
            </View>
            
            <View style={styles.previewRow}>
              <Text style={[styles.previewLabel, { color: theme.text }]}>
                Valor por aula:
              </Text>
              <Text style={[styles.previewValue, { color: theme.primary }]}>
                R$ {preview.valorPorAula}
              </Text>
            </View>

            <Text style={[styles.previewNote, { color: theme.textSecondary }]}>
              💡 Este será o valor base para calcular o pagamento das instrutoras
            </Text>
          </View>
        )}

        {/* Botões */}
        <View style={styles.buttonContainer}>
          <TouchableOpacity
            style={[styles.cancelButton, { borderColor: theme.danger }]}
            onPress={() => navigation.goBack()}
          >
            <Text style={[styles.cancelButtonText, { color: theme.danger }]}>
              Cancelar
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.saveButton,
              { backgroundColor: theme.primary },
              saving && styles.buttonDisabled
            ]}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.saveButtonText}>
                {isEditing ? '💾 Salvar' : '✅ Criar Plano'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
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

  inputGroup: {
    marginBottom: 24,
  },

  label: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },

  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
  },

  hint: {
    fontSize: 13,
    marginTop: 6,
    fontStyle: 'italic',
  },

  toggleContainer: {
    flexDirection: 'row',
    gap: 12,
  },

  toggleButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
  },

  toggleText: {
    fontSize: 16,
    fontWeight: '600',
  },

  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  chip: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 2,
  },

  chipSmall: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 2,
  },

  chipText: {
    fontSize: 14,
    fontWeight: '600',
  },

  switchContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginBottom: 24,
  },

  switchLabel: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },

  switchHint: {
    fontSize: 13,
  },

  previewCard: {
    padding: 20,
    borderRadius: 16,
    marginBottom: 24,
  },

  previewTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 16,
  },

  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },

  previewLabel: {
    fontSize: 15,
  },

  previewValue: {
    fontSize: 15,
    fontWeight: '700',
  },

  previewNote: {
    fontSize: 13,
    marginTop: 12,
    fontStyle: 'italic',
  },

  buttonContainer: {
    flexDirection: 'row',
    gap: 12,
  },

  cancelButton: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
  },

  cancelButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },

  saveButton: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },

  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  buttonDisabled: {
    opacity: 0.5,
  },
});