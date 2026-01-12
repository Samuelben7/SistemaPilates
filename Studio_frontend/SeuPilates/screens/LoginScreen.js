import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  ActivityIndicator,
  Image,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import { login } from '../services/apiService';

export default function LoginScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [focusedInput, setFocusedInput] = useState(null);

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

        // Salvar TODOS os dados no AsyncStorage
        const dataToSave = [
          ['@accessToken', data.access || ''],
          ['@refreshToken', data.refresh || ''],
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

        ];

        // Dados do estúdio (se existir)
        if (data.estudio) {
          dataToSave.push(
            ['@estudioId', (data.estudio.id || '').toString()],
            ['@estudioNome', data.estudio.nome || ''],
            ['@estudioLogo', data.estudio.logo_url || ''],
            ['@estudioEndereco', data.estudio.endereco || ''],
            ['@estudioCnpj', data.estudio.cnpj || '']
          );
        }

        await AsyncStorage.multiSet(dataToSave);

        // Se for instrutora com múltiplos estúdios
        if (data.estudios && data.estudios.length > 0) {
          await AsyncStorage.setItem('@estudios', JSON.stringify(data.estudios));
        }

        console.log('✅ Login bem-sucedido! Dados salvos.');
        console.log('👤 Tipo de usuário:', data.user.tipo);

        // Navegar para a tela correta
        navigation.replace('HomeScreen'); // ou 'SetupScreen' se preferir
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
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: theme.text }]}>
            Olá novamente 👋
          </Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Faça login para continuar
          </Text>
        </View>

        {/* Formulário */}
        <View style={styles.formSpacing}>
          {/* Email */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Email
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'email' ? theme.primary : theme.border,
                },
              ]}
              placeholder="seu@email.com"
              placeholderTextColor={theme.textSecondary}
              value={email}
              onChangeText={setEmail}
              onFocus={() => setFocusedInput('email')}
              onBlur={() => setFocusedInput(null)}
              autoCapitalize="none"
              keyboardType="email-address"
            />
          </View>

          {/* Senha */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Senha
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'password' ? theme.primary : theme.border,
                },
              ]}
              placeholder="Digite sua senha"
              placeholderTextColor={theme.textSecondary}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              onFocus={() => setFocusedInput('password')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* Esqueceu senha */}
          <TouchableOpacity style={styles.forgotPassword}>
            <Text style={{ color: theme.primary, fontWeight: '600' }}>
              Esqueceu a senha?
            </Text>
          </TouchableOpacity>

          {/* Botão */}
          <TouchableOpacity
            style={[styles.button, { backgroundColor: theme.primary }]}
            onPress={handleLogin}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Entrar</Text>
            )}
          </TouchableOpacity>

          {/* Cadastro */}
          <TouchableOpacity
            style={styles.linkContainer}
            onPress={() => navigation.navigate('Register')}
          >
            <Text style={{ color: theme.textSecondary }}>
              Ainda não tem conta?{' '}
              <Text style={{ color: theme.primary, fontWeight: '600' }}>
                Cadastre-se
              </Text>
            </Text>
          </TouchableOpacity>
        </View>

        {/* Logo */}
        <View style={styles.footer}>
          <Image
            source={require('../assets/logo.png')}
            style={styles.logo}
            resizeMode="contain"
          />
        </View>

        {/* Dark mode */}
        <TouchableOpacity
          style={styles.themeToggle}
          onPress={toggleTheme}
        >
          <Text style={{ color: theme.text }}>
            {isDarkMode ? '☀️ Modo Claro' : '🌙 Modo Escuro'}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

  scrollContent: {
    padding: 24,
    paddingTop: 60,
  },

  header: {
    alignItems: 'center',
    marginBottom: 20,
  },

  title: {
    fontSize: 32,
    fontWeight: 'bold',
  },

  subtitle: {
    fontSize: 16,
    marginTop: 6,
  },

  formSpacing: {
    marginTop: 70,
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

  forgotPassword: {
    alignItems: 'flex-end',
    marginBottom: 24,
  },

  button: {
    height: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  linkContainer: {
    marginTop: 24,
    alignItems: 'center',
  },

  footer: {
    marginTop: 40,
    alignItems: 'center',
  },

  logo: {
    width: 60,
    height: 60,
  },

  themeToggle: {
    marginTop: 24,
    alignItems: 'center',
  },
});