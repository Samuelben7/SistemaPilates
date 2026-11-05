import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  Image,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import { login } from '../services/apiService';
import { databaseService, syncService } from '../services/database';
import { syncPushToken } from '../services/notifications';
import AuthBackground from '../components/glass/AuthBackground';
import GlassCard from '../components/glass/GlassCard';
import GlassInput from '../components/glass/GlassInput';
import GlowButton from '../components/glass/GlowButton';
import { BRAND } from '../components/glass/palette';

export default function LoginScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme, setEstudioCor } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [dbInitialized, setDbInitialized] = useState(false);

  const textColor = isDarkMode ? '#ffffff' : theme.text;
  const subColor = isDarkMode ? 'rgba(255,255,255,0.7)' : theme.textSecondary;

  // Inicializar banco de dados ao carregar a tela
  useEffect(() => {
    const initializeDatabase = async () => {
      try {
        await databaseService.init();
        setDbInitialized(true);
        console.log('✅ Database ready for login');
      } catch (error) {
        console.error('❌ Failed to initialize database:', error);
        Alert.alert('Erro', 'Falha ao inicializar banco de dados local');
      }
    };

    initializeDatabase();
  }, []);

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Erro', 'Preencha todos os campos');
      return;
    }

    setLoading(true);

    try {
      // ✨ Usando o novo serviço de API centralizado
      const result = await login(email.toLowerCase().trim(), password);

      console.log('📦 Resposta da API:', JSON.stringify(result, null, 2));

      if (result.success) {
        const data = result.data;

        // Verificar se a resposta tem a estrutura esperada
        if (!data.user) {
          Alert.alert('Erro', 'Resposta inválida do servidor');
          console.error('Estrutura de resposta inesperada:', data);
          return;
        }

        // Objeto de usuário normalizado (user_id sempre presente) — lido como
        // JSON por Agenda/Home/Financeiro via '@userData' e '@user'.
        const userObj = {
          ...data.user,
          user_id: data.user.user_id || data.user.id,
        };

        // Salvar TODOS os dados no AsyncStorage
        const dataToSave = [
          ['@accessToken', data.access || ''],
          ['@refreshToken', data.refresh || ''],
          ['@userData', JSON.stringify(userObj)],
          ['@user', JSON.stringify(userObj)],
          ['@userId', (data.user.user_id || data.user.id || '').toString()],
          ['@userEmail', data.user.email || ''],
          ['@userFirstName', data.user.first_name || ''],
          ['@userLastName', data.user.last_name || ''],
          ['@userName', `${data.user.first_name || ''} ${data.user.last_name || ''}`.trim() || 'Usuário'],
          ['@userTipo', data.user.tipo || ''],
          ['@userCpfCnpj', data.user.cpf_cnpj || ''],
          ['@userDataNascimento', data.user.data_nascimento || ''],

          // 📍 Endereço
          ['@userCep', data.user.cep || ''],
          ['@userEstado', data.user.estado || ''],
          ['@userBairro', data.user.bairro || ''],
          ['@userNumero', data.user.numero || ''],
          ['@userComplemento', data.user.complemento || ''],
          ['@userPhoto', data.user.foto_perfil || ''],
          ['@userFotoPerfil', data.user.foto_perfil || ''], // Duplicado para compatibilidade

          // 🔐 RBAC: permissão de matrícula (só instrutora usa; dona sempre pode)
          ['@podeMatricular', String(data.user.pode_matricular === true)],
        ];

        // Dados do estúdio (se existir)
        if (data.estudio) {
          dataToSave.push(
            ['@estudioId', (data.estudio.id || '').toString()],
            ['@estudioNome', data.estudio.nome || ''],
            ['@estudioLogo', data.estudio.logo_url || ''],
            ['@estudioEndereco', data.estudio.endereco || ''],
            ['@estudioCnpj', data.estudio.cnpj || ''],
            // Cor primária (white-label) — salva no AsyncStorage; ThemeContext
            // aplica automaticamente em todas as telas. Default #8b3dff.
            ['@estudioCor', data.estudio.cor_primaria || '#8b3dff']
          );
        }

        await AsyncStorage.multiSet(dataToSave);

        // Associa o token deste aparelho ao usuário autenticado antes de
        // navegar. Falhas de permissão/rede não bloqueiam o login.
        await syncPushToken({ force: true });

        // Se for instrutora com múltiplos estúdios
        if (data.estudios && data.estudios.length > 0) {
          await AsyncStorage.setItem('@estudios', JSON.stringify(data.estudios));
        }

        console.log('✅ Login bem-sucedido! Dados salvos no AsyncStorage.');
        console.log('👤 Tipo de usuário:', data.user.tipo);

        // Aplica a cor primária do estudio (white-label) imediatamente,
        // sem precisar esperar o loadTheme() do ThemeContext.
        if (data.estudio && data.estudio.cor_primaria) {
          setEstudioCor(data.estudio.cor_primaria);
        }

        // ==========================================
        // SINCRONIZAR DADOS PARA SQLITE
        // ==========================================
        try {
          console.log('🔄 Iniciando sincronização de dados...');
          // Tenancy: zera o cache local do estúdio anterior ANTES de sincronizar
          // (senão o novo estúdio "herda" matrículas/planos do anterior).
          await syncService.clearStudioCache();
          const eidLogin = data.estudio?.id ?? data.user?.estudio;
          if (eidLogin != null) {
            await AsyncStorage.setItem('@cachedEstudioId', String(eidLogin));
          }
          await syncService.syncAllAfterLogin(data);
          console.log('✅ Dados sincronizados no SQLite!');
        } catch (syncError) {
          console.error('⚠️ Erro na sincronização (não crítico):', syncError);
          // Não bloqueia o login, apenas loga o erro
        }

        // Se precisa trocar a senha no 1º login, força o reset antes da Home.
        if (data.user.must_change_password) {
          navigation.replace('ResetPassword', {
            userId: data.user.user_id || data.user.id,
            oldPassword: password,
          });
        } else if (data.user.tipo === 'admin') {
          // Admin: pula a tela principal do estúdio, vai direto pro painel
          // admin com Welcome (spinner + saudação).
          navigation.replace('WelcomeScreen', {
            userName: data.user.first_name || data.user.email,
            target: 'AdminHomeScreen',
          });
        } else {
          navigation.replace('HomeScreen');
        }
      } else {
        // ✨ Tratamento de erro simplificado
        Alert.alert('Erro', result.error || 'Email ou senha inválidos');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão com o servidor');
      console.error('Erro no login:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthBackground>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Logo + Header */}
          <View style={styles.header}>
            <Image
              source={require('../assets/logo.png')}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={[styles.title, { color: textColor }]}>
              Olá novamente 👋
            </Text>
            <Text style={[styles.subtitle, { color: subColor }]}>
              Faça login para continuar
            </Text>
          </View>

          {/* Card de vidro */}
          <GlassCard>
            <GlassInput
              label="Email"
              icon="📧"
              placeholder="seu@email.com"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            <GlassInput
              label="Senha"
              icon="🔒"
              placeholder="Digite sua senha"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />

            <TouchableOpacity
              style={styles.forgotPassword}
              onPress={() => navigation.navigate('ForgotPassword')}
            >
              <Text style={{ color: BRAND.glow, fontWeight: '600' }}>
                Esqueceu a senha?
              </Text>
            </TouchableOpacity>

            <GlowButton
              title="Entrar"
              onPress={handleLogin}
              loading={loading}
            />

            <TouchableOpacity
              style={styles.linkContainer}
              onPress={() => navigation.navigate('Register')}
            >
              <Text style={{ color: subColor }}>
                Ainda não tem conta?{' '}
                <Text style={{ color: BRAND.glow, fontWeight: '700' }}>
                  Cadastre-se
                </Text>
              </Text>
            </TouchableOpacity>
          </GlassCard>

          {/* Dark mode */}
          <TouchableOpacity style={styles.themeToggle} onPress={toggleTheme}>
            <Text style={{ color: subColor, fontWeight: '600' }}>
              {isDarkMode ? '☀️ Modo Claro' : '🌙 Modo Escuro'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </AuthBackground>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

  scrollContent: {
    flexGrow: 1,
    padding: 24,
    paddingTop: 96,
    paddingBottom: 48,
  },

  header: {
    alignItems: 'center',
    marginBottom: 28,
  },

  logo: {
    width: 210,
    height: 140,
    marginBottom: 4,
  },

  title: {
    fontSize: 30,
    fontWeight: 'bold',
  },

  subtitle: {
    fontSize: 15,
    marginTop: 6,
  },

  forgotPassword: {
    alignItems: 'flex-end',
    marginBottom: 20,
    marginTop: 2,
  },

  linkContainer: {
    marginTop: 22,
    alignItems: 'center',
  },

  themeToggle: {
    marginTop: 28,
    alignItems: 'center',
  },
});
