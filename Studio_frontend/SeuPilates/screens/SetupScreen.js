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
  Image,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import Slider from '@react-native-community/slider';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { jwtDecode } from 'jwt-decode';
import { useTheme } from '../contexts/ThemeContext';
import { patchResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

export default function StudioSetupScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();
  const [nome, setNome] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [endereco, setEndereco] = useState('');
  const [logo, setLogo] = useState(null);
  const [logoUrl, setLogoUrl] = useState(''); // URL da logo existente
  const [logoPosition, setLogoPosition] = useState({ x: 50, y: 50 });
  const [logoScale, setLogoScale] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  // Identidade visual (white-label)
  const [corPrimaria, setCorPrimaria] = useState('#8b3dff');
  const [savingCor, setSavingCor] = useState(false);

  // Paleta pré-definida + seletor custom (texto livre)
  const PALETA = [
    { nome: 'Roxo mova',  cor: '#8b3dff' },
    { nome: 'Azul',       cor: '#2563eb' },
    { nome: 'Verde',      cor: '#16a34a' },
    { nome: 'Laranja',    cor: '#f97316' },
    { nome: 'Rosa',       cor: '#ec4899' },
    { nome: 'Vermelho',   cor: '#dc2626' },
    { nome: 'Ciano',      cor: '#06b6d4' },
    { nome: 'Âmbar',      cor: '#f59e0b' },
  ];
  const [focusedInput, setFocusedInput] = useState(null);
  const [userId, setUserId] = useState(null);
  const [estudioId, setEstudioId] = useState(null);

  useEffect(() => {
    loadEstudioData();
  }, []);

  const loadEstudioData = async () => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');

      if (!token) {
        Alert.alert('Erro', 'Sessão expirada. Faça login novamente.');
        navigation.navigate('Login');
        return;
      }

      const decoded = jwtDecode(token);
      setUserId(decoded.user_id);
      console.log('User ID extraído:', decoded.user_id);

      // Carregar dados do estúdio do AsyncStorage
      const stored = await AsyncStorage.multiGet([
        '@estudioId',
        '@estudioNome',
        '@estudioCnpj',
        '@estudioEndereco',
        '@estudioLogo',
      ]);

      const get = (key) => stored.find(i => i[0] === key)?.[1] || '';

      const storedEstudioId = get('@estudioId');
      const storedNome = get('@estudioNome');
      const storedCnpj = get('@estudioCnpj');
      const storedEndereco = get('@estudioEndereco');
      const storedLogo = get('@estudioLogo');
      const storedCor = get('@estudioCor');

      if (storedEstudioId) {
        setEstudioId(storedEstudioId);
      }

      if (storedNome) {
        setNome(storedNome);
      }

      if (storedCnpj) {
        // Formatar CNPJ para exibição
        setCnpj(formatCNPJDisplay(storedCnpj));
      }

      if (storedEndereco) {
        setEndereco(storedEndereco);
      }

      if (storedLogo) {
        setLogoUrl(storedLogo);
      }
      if (storedCor && /^#[0-9A-Fa-f]{6}$/.test(storedCor)) {
        setCorPrimaria(storedCor);
      }

      setLoadingData(false);
    } catch (error) {
      console.error('Erro ao carregar dados do estúdio:', error);
      Alert.alert('Erro', 'Token inválido. Faça login novamente.');
      navigation.navigate('Login');
    }
  };

  // Formatar CNPJ para exibição (00.000.000/0000-00)
  const formatCNPJDisplay = (text) => {
    const cleaned = text.replace(/\D/g, '');
    if (cleaned.length !== 14) return text;
    return `${cleaned.slice(0, 2)}.${cleaned.slice(2, 5)}.${cleaned.slice(5, 8)}/${cleaned.slice(8, 12)}-${cleaned.slice(12)}`;
  };

  const pickImage = async () => {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permissionResult.granted) {
      Alert.alert('Permissão negada', 'É necessário permitir acesso à galeria');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled) {
      setLogo(result.assets[0]);
      setLogoUrl(result.assets[0].uri);
    }
  };

  const formatCNPJ = (text) => {
    const cleaned = text.replace(/\D/g, '');
    if (cleaned.length <= 14) {
      const match = cleaned.match(/^(\d{0,2})(\d{0,3})(\d{0,3})(\d{0,4})(\d{0,2})$/);
      if (match) {
        const formatted = [match[1], match[2], match[3], match[4], match[5]]
          .filter(Boolean)
          .join('.')
          .replace(/\.(\d{4})/, '/$1')
          .replace(/(\d{4})\.(\d{2})$/, '$1-$2');
        setCnpj(formatted);
      }
    }
  };

  const handleSaveStudio = async () => {
    // Valida campos obrigatórios - logo é opcional se já existir uma
    if (!nome || !cnpj || !endereco) {
      Alert.alert('Erro', 'Preencha todos os campos');
      return;
    }

    // (Logo desativado temporariamente — não é mais obrigatório)

    // Decodifica o token JWT AQUI MESMO (não confiar no state `userId`, que
    // pode estar null se o usuário salvar antes do `loadEstudioData` terminar
    // de rodar). Fonte da verdade: o token do AsyncStorage.
    const tokenNow = await AsyncStorage.getItem('@accessToken');
    let idFromToken = null;
    if (tokenNow) {
      try {
        idFromToken = jwtDecode(tokenNow).user_id;
      } catch (_) {}
    }
    const idToUse = estudioId || idFromToken || userId;
    if (!idToUse) {
      Alert.alert('Erro', 'Usuário não identificado. Faça login novamente.');
      return;
    }

    setLoading(true);

    try {
      const formData = new FormData();
      formData.append('nome', nome);
      formData.append('cnpj', cnpj.replace(/\D/g, '')); // Corrigido: era cpf_cnpj
      formData.append('endereco', endereco);
      if (logo?.uri) {
        const nomeArquivo = logo.fileName || `logo-estudio.${(logo.uri.split('.').pop() || 'jpg').split('?')[0]}`;
        formData.append('logo', {
          uri: logo.uri,
          name: nomeArquivo,
          type: logo.mimeType || 'image/jpeg',
        });
      }

      const endpoint = API_ENDPOINTS.ESTUDIOS.DETAIL(idToUse);
      const result = await patchResource(endpoint, formData, true); // true = isFormData

      if (result.success) {
        const data = result.data;

        // Atualizar AsyncStorage com os novos dados
        await AsyncStorage.multiSet([
          ['@estudioNome', nome],
          ['@estudioCnpj', cnpj.replace(/\D/g, '')],
          ['@estudioEndereco', endereco],
          ['@estudioLogo', data.logo_url || logoUrl || ''],
        ]);

        Alert.alert('Sucesso!', 'Estúdio configurado com sucesso!', [
          {
            text: 'OK',
            onPress: () => {
              navigation.replace('HomeScreen');
            },
          },
        ]);
      } else {
        Alert.alert('Erro', result.error || 'Erro ao salvar estúdio');
      }
    } catch (error) {
      Alert.alert('Erro', 'Não foi possível conectar ao servidor');
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  // Loading state
  if (loadingData) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={theme.primary} />
        <Text style={[styles.subtitle, { color: theme.textSecondary, marginTop: 16 }]}>
          Carregando dados do estúdio...
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      {/* Botão voltar (só quando dá pra voltar — ex.: aberto pelo menu) */}
      {navigation.canGoBack() && (
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Text style={[styles.backBtnText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
      )}

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: theme.text }]}>
            Configure seu Estúdio
          </Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Personalize as informações do seu estúdio
          </Text>
        </View>

        {/* Preview do Logo - mostra se tem logo nova OU logo existente */}
        {(logo || logoUrl) && (
          <View
            style={[
              styles.logoPreviewContainer,
              { backgroundColor: theme.card },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Pré-visualização
            </Text>
            <View style={styles.previewBox}>
              <Image
                source={{ uri: logo ? logo.uri : logoUrl }}
                style={[
                  styles.logoPreview,
                  {
                    transform: [{ scale: logoScale }],
                    left: `${logoPosition.x}%`,
                    top: `${logoPosition.y}%`,
                  },
                ]}
              />
            </View>

            {/* Controles de Posição */}
            <View style={styles.controlGroup}>
              <Text style={[styles.controlLabel, { color: theme.textSecondary }]}>
                Posição Horizontal
              </Text>
              <Slider
                style={styles.slider}
                minimumValue={0}
                maximumValue={100}
                value={logoPosition.x}
                onValueChange={(val) =>
                  setLogoPosition({ ...logoPosition, x: val })
                }
                minimumTrackTintColor={theme.primary}
                maximumTrackTintColor={theme.border}
                thumbTintColor={theme.primary}
              />
            </View>

            <View style={styles.controlGroup}>
              <Text style={[styles.controlLabel, { color: theme.textSecondary }]}>
                Posição Vertical
              </Text>
              <Slider
                style={styles.slider}
                minimumValue={0}
                maximumValue={100}
                value={logoPosition.y}
                onValueChange={(val) =>
                  setLogoPosition({ ...logoPosition, y: val })
                }
                minimumTrackTintColor={theme.primary}
                maximumTrackTintColor={theme.border}
                thumbTintColor={theme.primary}
              />
            </View>

            <View style={styles.controlGroup}>
              <Text style={[styles.controlLabel, { color: theme.textSecondary }]}>
                Tamanho (Zoom: {Math.round(logoScale * 100)}%)
              </Text>
              <Slider
                style={styles.slider}
                minimumValue={0.5}
                maximumValue={2}
                value={logoScale}
                onValueChange={setLogoScale}
                minimumTrackTintColor={theme.primary}
                maximumTrackTintColor={theme.border}
                thumbTintColor={theme.primary}
              />
            </View>
          </View>
        )}

        {/* Botão Upload Logo */}
        <TouchableOpacity
          style={[styles.uploadButton, { backgroundColor: theme.card }]}
          onPress={pickImage}
        >
          <Text style={{ color: theme.primary, fontWeight: '600', fontSize: 16 }}>
            {logo || logoUrl ? 'Alterar Logo' : 'Selecionar Logo'}
          </Text>
        </TouchableOpacity>

        {/* Formulário */}
        <View style={styles.formSpacing}>
          {/* Nome do Estúdio */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Nome do Estúdio
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'nome' ? theme.primary : theme.border,
                },
              ]}
              placeholder="Pilates Studio"
              placeholderTextColor={theme.textSecondary}
              value={nome}
              onChangeText={setNome}
              onFocus={() => setFocusedInput('nome')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* CNPJ */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              CNPJ
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'cnpj' ? theme.primary : theme.border,
                },
              ]}
              placeholder="00.000.000/0000-00"
              placeholderTextColor={theme.textSecondary}
              value={cnpj}
              onChangeText={formatCNPJ}
              keyboardType="numeric"
              maxLength={18}
              onFocus={() => setFocusedInput('cnpj')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* Endereço */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Endereço
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'endereco' ? theme.primary : theme.border,
                },
              ]}
              placeholder="Rua, número, bairro, cidade"
              placeholderTextColor={theme.textSecondary}
              value={endereco}
              onChangeText={setEndereco}
              onFocus={() => setFocusedInput('endereco')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* ───── Identidade visual (white-label) ───── */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              🎨 Identidade visual
            </Text>
            <Text style={[styles.sectionHint, { color: theme.textSecondary }]}>
              A cor primária pinta o logo na splash e botões do seu estudio.
            </Text>
            <View style={styles.paletteRow}>
              {PALETA.map((p) => (
                <TouchableOpacity
                  key={p.cor}
                  onPress={() => setCorPrimaria(p.cor)}
                  style={[
                    styles.colorChip,
                    {
                      backgroundColor: p.cor,
                      borderColor:
                        corPrimaria.toLowerCase() === p.cor.toLowerCase()
                          ? '#fff'
                          : 'rgba(255,255,255,0.15)',
                      borderWidth: corPrimaria.toLowerCase() === p.cor.toLowerCase() ? 3 : 1,
                    },
                  ]}
                />
              ))}
            </View>
            <Text style={[styles.label, { color: theme.textSecondary, marginTop: 12 }]}>
              Cor personalizada (hex #RRGGBB)
            </Text>
            <View style={styles.colorInputRow}>
              <View
                style={[
                  styles.colorPreview,
                  { backgroundColor: corPrimaria, borderColor: corPrimaria },
                ]}
              />
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.background,
                    color: theme.text,
                    borderColor: theme.border,
                    flex: 1,
                    marginLeft: 8,
                  },
                ]}
                value={corPrimaria}
                onChangeText={(v) => setCorPrimaria(v)}
                placeholder="#8b3dff"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <TouchableOpacity
              style={[
                styles.button,
                {
                  backgroundColor: corPrimaria,
                  marginTop: 14,
                  opacity: savingCor ? 0.6 : 1,
                },
              ]}
              onPress={async () => {
                if (!/^#[0-9A-Fa-f]{6}$/.test(corPrimaria)) {
                  Alert.alert('Erro', 'Cor inválida. Use #RRGGBB (ex: #8b3dff).');
                  return;
                }
                setSavingCor(true);
                const res = await patchResource(
                  `/estudios/${estudioId}/identidade/`,
                  { cor_primaria: corPrimaria }
                );
                setSavingCor(false);
                if (res.success) {
                  await AsyncStorage.setItem('@estudioCor', corPrimaria);
                  Alert.alert('Cor salva ✅', 'A cor do seu estudio foi atualizada.');
                } else {
                  Alert.alert('Erro', res.error || 'Falha ao salvar.');
                }
              }}
              disabled={savingCor}
            >
              {savingCor ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.buttonText}>Salvar cor</Text>
              )}
            </TouchableOpacity>
          </View>

          {/* Botão Salvar */}
          <TouchableOpacity
            style={[styles.button, { backgroundColor: theme.primary }]}
            onPress={handleSaveStudio}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Salvar Configurações</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Dark mode */}
        <TouchableOpacity
          style={styles.themeToggle}
          onPress={toggleTheme}
        >
          <Text style={{ color: theme.text, fontSize: 15 }}>
            {isDarkMode ? '☀️ Modo Claro' : '🌙 Modo Escuro'}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

  scrollContent: {
    padding: 24,
    paddingTop: 60,
  },

  backBtn: {
    position: 'absolute',
    top: 52,
    left: 16,
    zIndex: 10,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  backBtnText: { fontSize: 16, fontWeight: '600' },
  header: {
    alignItems: 'center',
    marginBottom: 32,
  },

  title: {
    fontSize: 28,
    fontWeight: 'bold',
    textAlign: 'center',
  },

  subtitle: {
    fontSize: 15,
    marginTop: 8,
    textAlign: 'center',
  },

  logoPreviewContainer: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 24,
  },

  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 16,
  },

  previewBox: {
    height: 200,
    backgroundColor: '#f9f9f9',
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 20,
    position: 'relative',
  },

  logoPreview: {
    width: 80,
    height: 80,
    position: 'absolute',
    marginLeft: -40,
    marginTop: -40,
  },

  controlGroup: {
    marginBottom: 16,
  },

  controlLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },

  slider: {
    width: '100%',
    height: 40,
  },

  uploadButton: {
    height: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
    borderWidth: 2,
    borderColor: '#00c853',
    borderStyle: 'dashed',
  },

  formSpacing: {
    marginTop: 8,
  },

  inputBlock: {
    marginBottom: 32,
  },

  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 6,
  },

  inputLine: {
    height: 44,
    fontSize: 16,
    borderBottomWidth: 1.5,
    paddingVertical: 6,
  },

  button: {
    height: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
  },

  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  // Identidade visual (color picker)
  section: { marginTop: 24 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 4 },
  sectionHint: { fontSize: 12, marginBottom: 14 },
  paletteRow: { flexDirection: 'row', flexWrap: 'wrap' },
  colorChip: {
    width: 44,
    height: 44,
    borderRadius: 22,
    margin: 4,
  },
  colorInputRow: { flexDirection: 'row', alignItems: 'center' },
  colorPreview: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 2,
  },

  themeToggle: {
    marginTop: 24,
    alignItems: 'center',
  },
});