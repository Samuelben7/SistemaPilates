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
import { useTheme } from '../contexts/ThemeContext';

export default function RegisterScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [focusedInput, setFocusedInput] = useState(null);

  const handleRegister = async () => {
    if (!email || !password || !confirmPassword) {
      Alert.alert('Erro', 'Preencha todos os campos');
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert('Erro', 'As senhas não coincidem');
      return;
    }

    if (password.length < 6) {
      Alert.alert('Erro', 'Senha mínima de 6 caracteres');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('http://192.168.1.114:8000/api/register/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.toLowerCase().trim(),
          password,
          tipo: 'estudio',
        }),
      });

      if (response.status === 200) {
        Alert.alert('Sucesso', 'Verifique seu email', [
          { text: 'OK', onPress: () => navigation.navigate('Login') },
        ]);
      } else {
        Alert.alert('Erro', 'Erro ao cadastrar');
      }
    } catch {
      Alert.alert('Erro', 'Falha de conexão');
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
            Bem-vindo! 🧘‍♀️
          </Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Cadastre seu estúdio de Pilates
          </Text>
        </View>

        {/* 🔽 ESPAÇAMENTO EXTRA DOS INPUTS */}
        <View style={styles.formSpacing}>
          {/* Email */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Email</Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'email'
                      ? theme.primary
                      : theme.border,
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
            <Text style={[styles.label, { color: theme.textSecondary }]}>Senha</Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'password'
                      ? theme.primary
                      : theme.border,
                },
              ]}
              placeholder="Mínimo 6 caracteres"
              placeholderTextColor={theme.textSecondary}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              onFocus={() => setFocusedInput('password')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* Confirmar senha */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Confirmar senha
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'confirm'
                      ? theme.primary
                      : theme.border,
                },
              ]}
              placeholder="Digite novamente"
              placeholderTextColor={theme.textSecondary}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              onFocus={() => setFocusedInput('confirm')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* Botão */}
          <TouchableOpacity
            style={[styles.button, { backgroundColor: theme.primary }]}
            onPress={handleRegister}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Cadastrar Estúdio</Text>
            )}
          </TouchableOpacity>

          {/* Login */}
          <TouchableOpacity
            style={styles.linkContainer}
            onPress={() => navigation.navigate('Login')}
          >
            <Text style={{ color: theme.textSecondary }}>
              Já tem conta?{' '}
              <Text style={{ color: theme.primary, fontWeight: '600' }}>
                Entrar
              </Text>
            </Text>
          </TouchableOpacity>
        </View>

        {/* 🔽 LOGO NO FOOTER */}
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

  /** 🔽 AQUI DESCEMOS OS INPUTS */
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

  button: {
    height: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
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
