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
  Modal,
  TextInput,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { BlurView } from 'expo-blur';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import Avatar from '../components/Avatar';
import { databaseService, syncService } from '../services/database';
import { fetchList, patchResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

export default function ListarAlunosScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme: baseTheme } = useTheme();
  const [alunos, setAlunos] = useState([]);
  const [matriculasPlano, setMatriculasPlano] = useState([]);
  const [matriculasHorarios, setMatriculasHorarios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedAluno, setSelectedAluno] = useState(null);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [editSenha, setEditSenha] = useState('');
  const [editNascimento, setEditNascimento] = useState('');
  const [editCep, setEditCep] = useState('');
  const [editEstado, setEditEstado] = useState('');
  const [editBairro, setEditBairro] = useState('');
  const [editNumero, setEditNumero] = useState('');
  const [editComplemento, setEditComplemento] = useState('');
  const [salvandoAluno, setSalvandoAluno] = useState(false);

  const CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 horas
  const CACHE_KEY = '@alunos_last_fetch';
  const SYNC_FLAG_KEY = '@alunos_needs_sync';

  // Extender cores
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    info: isDarkMode ? '#0a84ff' : '#007aff',
    purple: isDarkMode ? '#bf5af2' : '#af52de',
    success: isDarkMode ? '#32d74b' : '#34c759',
    warning: isDarkMode ? '#ff9f0a' : '#ff9500',
  };

  // Carregar ao abrir a tela
  useFocusEffect(
    useCallback(() => {
      loadAlunos();
    }, [])
  );

  // Carrega alunos + matrículas DIRETO da API (sem SQLite), escopado por estúdio.
  const loadAlunos = async () => {
    try {
      setLoading(true);
      const eid = await AsyncStorage.getItem('@estudioId');
      const tipo = await AsyncStorage.getItem('@userTipo');
      setIsOwner(tipo === 'estudio');
      const p = eid ? { estudio_id: eid, estudio: eid } : null;
      const [alunosRes, mpRes, mhRes] = await Promise.all([
        fetchList(API_ENDPOINTS.ALUNOS.BASE, p),
        fetchList(API_ENDPOINTS.MATRICULAS_PLANO.BASE, p),
        fetchList('/matriculas/', p),
      ]);
      setAlunos(alunosRes.success ? (alunosRes.data || []) : []);
      setMatriculasPlano(mpRes.success ? (mpRes.data || []) : []);
      setMatriculasHorarios(mhRes.success ? (mhRes.data || []) : []);
    } catch (error) {
      console.error('❌ Erro ao carregar alunos:', error.message);
      setAlunos([]);
    } finally {
      setLoading(false);
    }
  };

  // Pull-to-refresh
  const onRefresh = async () => {
    setRefreshing(true);
    await loadAlunos();
    setRefreshing(false);
  };

  // Formatar data
  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    return date.toLocaleDateString('pt-BR');
  };

  // Calcular idade
  const calcularIdade = (dataNascimento) => {
    if (!dataNascimento) return null;
    const hoje = new Date();
    const nascimento = new Date(dataNascimento);
    let idade = hoje.getFullYear() - nascimento.getFullYear();
    const mes = hoje.getMonth() - nascimento.getMonth();
    if (mes < 0 || (mes === 0 && hoje.getDate() < nascimento.getDate())) {
      idade--;
    }
    return idade;
  };

  // Pegar matrícula ativa do aluno
  const getMatriculaAtiva = (alunoId) => {
    return matriculasPlano.find(m =>
      m.aluno_id === alunoId && m.status === 'ativo'
    );
  };

  // Status da matrícula
  const getStatusMatricula = (matricula) => {
    if (!matricula) return null;

    const dataFim = new Date(matricula.data_fim);
    const hoje = new Date();

    if (dataFim < hoje) {
      return { label: 'V', cor: theme.danger, texto: 'Vencida' };
    } else {
      return { label: 'A', cor: theme.success, texto: 'Andamento' };
    }
  };

  // Total de horários do aluno
  const getTotalHorarios = (alunoId) => {
    return matriculasHorarios.filter(m => m.aluno_id === alunoId).length;
  };

  // Total de instrutoras do aluno
  const getTotalInstrutoras = (alunoId) => {
    const horariosAluno = matriculasHorarios.filter(m => m.aluno_id === alunoId);
    const instrutorasUnicas = [...new Set(horariosAluno.map(h => h.instrutora_id))];
    return instrutorasUnicas.filter(id => id).length;
  };

  // Abrir detalhes do aluno
  const abrirDetalhes = (aluno) => {
    setSelectedAluno(aluno);
    setEditSenha('');
    setEditNascimento(aluno.data_nascimento || '');
    setEditCep(aluno.cep || '');
    setEditEstado(aluno.estado || '');
    setEditBairro(aluno.bairro || '');
    setEditNumero(aluno.numero || '');
    setEditComplemento(aluno.complemento || '');
    setDetailModalVisible(true);
  };

  const salvarDadosAluno = async () => {
    if (!selectedAluno) return;
    if (editSenha && editSenha.length < 6) {
      Alert.alert('Senha curta', 'A senha deve ter ao menos 6 caracteres.');
      return;
    }
    const payload = {};
    if (editSenha) payload.password = editSenha;
    if (editNascimento) payload.data_nascimento = editNascimento;
    if (editCep) payload.cep = editCep.replace(/\D/g, '');
    if (editEstado) payload.estado = editEstado.toUpperCase();
    if (editBairro) payload.bairro = editBairro.trim();
    if (editNumero) payload.numero = editNumero.trim();
    if (editComplemento) payload.complemento = editComplemento.trim();

    setSalvandoAluno(true);
    const res = await patchResource(`/usuarios/${selectedAluno.id}/`, payload);
    setSalvandoAluno(false);
    if (!res.success) {
      Alert.alert('Ops', res.error || 'Não foi possível salvar os dados.');
      return;
    }
    setSelectedAluno((prev) => ({ ...prev, ...payload, password: undefined }));
    setEditSenha('');
    Alert.alert('Dados atualizados ✅', 'A senha e os dados do aluno foram salvos.');
    loadAlunos();
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        {isDarkMode && <AuroraLayer />}
        <StatusBar style={isDarkMode ? 'light' : 'dark'} />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
            Carregando alunos...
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
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>
          Alunos
        </Text>
        <TouchableOpacity style={styles.themeButton} onPress={toggleTheme}>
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
            colors={[theme.primary]}
          />
        }
      >
        {/* Contador */}
        <View style={[styles.counterCard, { backgroundColor: theme.card }]}>
          <Text style={[styles.counterNumber, { color: theme.primary }]}>
            {alunos.length}
          </Text>
          <Text style={[styles.counterLabel, { color: theme.textSecondary }]}>
            {alunos.length === 1 ? 'Aluno cadastrado' : 'Alunos cadastrados'}
          </Text>
        </View>

        {/* Dica */}
        <View style={[styles.hint, { backgroundColor: theme.card }]}>
          <Text style={[styles.hintText, { color: theme.textSecondary }]}>
            💡 Toque em um aluno para ver mais detalhes
          </Text>
        </View>

        {/* Lista de Alunos */}
        {alunos.map((aluno) => {
          const matriculaAtiva = getMatriculaAtiva(aluno.id);
          const statusMatricula = getStatusMatricula(matriculaAtiva);
          const totalHorarios = getTotalHorarios(aluno.id);
          const totalInstrutoras = getTotalInstrutoras(aluno.id);
          const idade = calcularIdade(aluno.data_nascimento);

          return (
            <TouchableOpacity
              key={aluno.id}
              style={[styles.card, { backgroundColor: theme.card }]}
              onPress={() => abrirDetalhes(aluno)}
              activeOpacity={0.7}
            >
              {/* Header do Card */}
              <View style={styles.cardHeader}>
                <View style={styles.cardHeaderLeft}>
                  <Avatar
                    foto={aluno.foto_perfil_url || aluno.foto_perfil}
                    nome={`${aluno.first_name || ''} ${aluno.last_name || ''}`.trim() || aluno.email}
                    size={50}
                    color={theme.primary}
                  />
                  <View style={styles.cardHeaderInfo}>
                    <Text style={[styles.alunoNome, { color: theme.text }]} numberOfLines={1}>
                      {aluno.first_name} {aluno.last_name}
                    </Text>
                    <Text style={[styles.alunoEmail, { color: theme.textSecondary }]} numberOfLines={1}>
                      📧 {aluno.email}
                    </Text>
                    <Text style={[styles.alunoInfo, { color: theme.textSecondary }]}>
                      🆔 ID: {aluno.id}
                    </Text>
                  </View>
                </View>

                {/* Badge de Status */}
                {statusMatricula && (
                  <View style={[styles.statusBadge, { backgroundColor: statusMatricula.cor + '20' }]}>
                    <Text style={[styles.statusBadgeText, { color: statusMatricula.cor }]}>
                      {statusMatricula.label}
                    </Text>
                  </View>
                )}
              </View>

              {/* Informações Rápidas */}
              <View style={styles.infoRow}>
                {idade && (
                  <Text style={[styles.infoText, { color: theme.textSecondary }]}>
                    🎂 {idade} anos
                  </Text>
                )}
                {aluno.data_nascimento && (
                  <Text style={[styles.infoText, { color: theme.textSecondary }]}>
                    📅 {formatDate(aluno.data_nascimento)}
                  </Text>
                )}
              </View>

              {/* Estatísticas */}
              <View style={styles.statsRow}>
                <View style={[styles.statPill, { backgroundColor: theme.purple + '20' }]}>
                  <Text style={[styles.statPillText, { color: theme.purple }]}>
                    🕐 {totalHorarios} {totalHorarios === 1 ? 'horário' : 'horários'}
                  </Text>
                </View>
                <View style={[styles.statPill, { backgroundColor: theme.success + '20' }]}>
                  <Text style={[styles.statPillText, { color: theme.success }]}>
                    👩‍🏫 {totalInstrutoras} {totalInstrutoras === 1 ? 'instrutora' : 'instrutoras'}
                  </Text>
                </View>
              </View>

              {/* Plano e Data de Matrícula */}
              {matriculaAtiva && (
                <View style={styles.matriculaInfo}>
                  <View style={styles.matriculaRow}>
                    <Text style={[styles.matriculaLabel, { color: theme.textSecondary }]}>
                      📋 Plano:
                    </Text>
                    <Text style={[styles.matriculaValue, { color: theme.text }]}>
                      {matriculaAtiva.plano_nome}
                    </Text>
                  </View>
                  <View style={styles.matriculaRow}>
                    <Text style={[styles.matriculaLabel, { color: theme.textSecondary }]}>
                      📆 Matrícula:
                    </Text>
                    <Text style={[styles.matriculaValue, { color: theme.text }]}>
                      {formatDate(matriculaAtiva.data_inicio)}
                    </Text>
                  </View>
                  <View style={styles.matriculaRow}>
                    <Text style={[styles.matriculaLabel, { color: theme.textSecondary }]}>
                      ⏰ Vencimento:
                    </Text>
                    <Text style={[styles.matriculaValue, { color: statusMatricula?.cor }]}>
                      {formatDate(matriculaAtiva.data_fim)}
                    </Text>
                  </View>
                </View>
              )}
            </TouchableOpacity>
          );
        })}

        {alunos.length === 0 && (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>👥</Text>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              Nenhum aluno cadastrado
            </Text>
            <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
              Adicione alunos para começar
            </Text>
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Modal de Detalhes */}
      <Modal
        visible={detailModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setDetailModalVisible(false)}
      >
        <BlurView
          intensity={isDarkMode ? 55 : 40}
          tint={isDarkMode ? 'dark' : 'light'}
          style={styles.modalOverlay}
        >
          <View
            style={[
              styles.modalContent,
              isDarkMode
                ? {
                    backgroundColor: 'rgba(26,14,44,0.72)',
                    borderWidth: 1,
                    borderColor: 'rgba(168,85,247,0.35)',
                  }
                : { backgroundColor: 'rgba(255,255,255,0.82)' },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                Detalhes do Aluno
              </Text>
              <TouchableOpacity onPress={() => setDetailModalVisible(false)}>
                <Text style={{ fontSize: 28, color: theme.text }}>×</Text>
              </TouchableOpacity>
            </View>

            {selectedAluno && (
              <ScrollView style={styles.modalScroll}>
                <View style={styles.modalCenter}>
                  <Avatar
                    foto={selectedAluno.foto_perfil_url || selectedAluno.foto_perfil}
                    nome={`${selectedAluno.first_name || ''} ${selectedAluno.last_name || ''}`.trim() || selectedAluno.email}
                    size={90}
                    color={theme.primary}
                  />
                  <Text style={[styles.modalNome, { color: theme.text }]}>
                    {selectedAluno.first_name} {selectedAluno.last_name}
                  </Text>
                  <Text style={[styles.modalEmail, { color: theme.textSecondary }]}>
                    {selectedAluno.email}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[styles.modalButton, styles.evolucaoButton, { backgroundColor: theme.primary }]}
                  onPress={() => {
                    const alunoId = selectedAluno.id;
                    const alunoNome = `${selectedAluno.first_name || ''} ${selectedAluno.last_name || ''}`.trim() || selectedAluno.email;
                    setDetailModalVisible(false);
                    setTimeout(() => {
                      navigation.navigate('HistoricoEvolucaoScreen', { aluno_id: alunoId, aluno_nome: alunoNome });
                    }, 200);
                  }}
                >
                  <Text style={styles.modalButtonText}>📋 Ver prontuário / histórico de evolução</Text>
                </TouchableOpacity>

                {isOwner && (
                  <View style={[styles.detailSection, { backgroundColor: theme.card }]}>
                    <Text style={[styles.detailLabel, { color: theme.text, fontWeight: '700' }]}>
                      Dados do aluno — somente a dona
                    </Text>
                    <Text style={[styles.fieldHint, { color: theme.textSecondary }]}>
                      Deixe a senha em branco para não alterar.
                    </Text>
                    <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Senha</Text>
                    <TextInput
                      style={[styles.fieldInput, { color: theme.text, borderColor: theme.border }]}
                      value={editSenha}
                      onChangeText={setEditSenha}
                      placeholder="Nova senha (mín. 6 caracteres)"
                      placeholderTextColor={theme.textSecondary}
                      secureTextEntry
                      autoCapitalize="none"
                    />
                    <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Nascimento (AAAA-MM-DD)</Text>
                    <TextInput
                      style={[styles.fieldInput, { color: theme.text, borderColor: theme.border }]}
                      value={editNascimento}
                      onChangeText={setEditNascimento}
                      placeholder="1990-01-31"
                      placeholderTextColor={theme.textSecondary}
                    />
                    <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>CEP</Text>
                    <TextInput
                      style={[styles.fieldInput, { color: theme.text, borderColor: theme.border }]}
                      value={editCep}
                      onChangeText={setEditCep}
                      placeholder="00000-000"
                      placeholderTextColor={theme.textSecondary}
                      keyboardType="numeric"
                    />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Bairro</Text>
                        <TextInput
                          style={[styles.fieldInput, { color: theme.text, borderColor: theme.border }]}
                          value={editBairro}
                          onChangeText={setEditBairro}
                          placeholder="Bairro"
                          placeholderTextColor={theme.textSecondary}
                        />
                      </View>
                      <View style={{ width: 90 }}>
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Número</Text>
                        <TextInput
                          style={[styles.fieldInput, { color: theme.text, borderColor: theme.border }]}
                          value={editNumero}
                          onChangeText={setEditNumero}
                          placeholder="123"
                          placeholderTextColor={theme.textSecondary}
                        />
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Complemento</Text>
                        <TextInput
                          style={[styles.fieldInput, { color: theme.text, borderColor: theme.border }]}
                          value={editComplemento}
                          onChangeText={setEditComplemento}
                          placeholder="Apartamento, bloco..."
                          placeholderTextColor={theme.textSecondary}
                        />
                      </View>
                      <View style={{ width: 60 }}>
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>UF</Text>
                        <TextInput
                          style={[styles.fieldInput, { color: theme.text, borderColor: theme.border }]}
                          value={editEstado}
                          onChangeText={setEditEstado}
                          placeholder="BA"
                          placeholderTextColor={theme.textSecondary}
                          maxLength={2}
                          autoCapitalize="characters"
                        />
                      </View>
                    </View>
                    <TouchableOpacity
                      style={[styles.modalButton, { backgroundColor: theme.primary, opacity: salvandoAluno ? 0.6 : 1 }]}
                      onPress={salvarDadosAluno}
                      disabled={salvandoAluno}
                    >
                      <Text style={styles.modalButtonText}>
                        {salvandoAluno ? 'Salvando...' : 'Salvar dados do aluno'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.modalButton, { backgroundColor: theme.primary }]}
                  onPress={() => setDetailModalVisible(false)}
                >
                  <Text style={styles.modalButtonText}>Fechar</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </BlurView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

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

  hint: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
  },

  hintText: {
    fontSize: 14,
    textAlign: 'center',
  },

  card: {
    borderRadius: 16,
    padding: 16,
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
    marginBottom: 12,
  },

  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },

  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    marginRight: 12,
  },

  avatarPlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 30,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarText: {
    color: '#fff',
    fontSize: 24,
    fontWeight: 'bold',
  },

  cardHeaderInfo: {
    flex: 1,
  },

  alunoNome: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  alunoEmail: {
    fontSize: 13,
    marginBottom: 2,
  },

  alunoInfo: {
    fontSize: 12,
  },

  statusBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  statusBadgeText: {
    fontSize: 16,
    fontWeight: 'bold',
  },

  infoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 12,
  },

  infoText: {
    fontSize: 13,
  },

  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },

  statPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },

  statPillText: {
    fontSize: 13,
    fontWeight: '600',
  },

  matriculaInfo: {
    marginTop: 8,
    marginBottom: 12,
  },

  matriculaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },

  matriculaLabel: {
    fontSize: 13,
  },

  matriculaValue: {
    fontSize: 13,
    fontWeight: '600',
  },

  evolutionCard: {
    borderRadius: 12,
    padding: 12,
    marginTop: 8,
  },

  evolutionLabel: {
    fontSize: 13,
    marginBottom: 4,
  },

  evolutionValue: {
    fontSize: 14,
    fontWeight: '600',
    fontStyle: 'italic',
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
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(10,4,20,0.25)',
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

  modalScroll: {
    maxHeight: 500,
  },

  modalCenter: {
    alignItems: 'center',
    marginBottom: 24,
  },

  modalAvatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    marginBottom: 16,
  },

  modalAvatarPlaceholder: {
    width: 100,
    height: 100,
    borderRadius: 50,
    marginBottom: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalAvatarText: {
    color: '#fff',
    fontSize: 40,
    fontWeight: 'bold',
  },

  modalNome: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 8,
  },

  modalEmail: {
    fontSize: 16,
  },

  detailSection: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },

  detailLabel: {
    fontSize: 14,
    marginBottom: 8,
  },

  modalButton: {
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },

  evolucaoButton: {
    marginTop: 24,
  },

  modalButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  fieldLabel: {
    fontSize: 12,
    marginTop: 10,
    marginBottom: 4,
    fontWeight: '600',
  },

  fieldHint: {
    fontSize: 12,
    marginBottom: 4,
  },

  fieldInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
});
