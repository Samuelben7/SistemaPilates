import React, { useState } from 'react';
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
import { useTheme } from '../contexts/ThemeContext';
import { register } from '../services/apiService';
import AuthBackground from '../components/glass/AuthBackground';
import GlassCard from '../components/glass/GlassCard';
import GlassInput from '../components/glass/GlassInput';
import GlowButton from '../components/glass/GlowButton';
import { BRAND } from '../components/glass/palette';

export default function RegisterScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const textColor = isDarkMode ? '#ffffff' : theme.text;
  const subColor = isDarkMode ? 'rgba(255,255,255,0.7)' : theme.textSecondary;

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
      const result = await register({
        email: email.toLowerCase().trim(),
        password,
        tipo: 'estudio',
      });

      if (result.success) {
        Alert.alert('Sucesso', 'Verifique seu email', [
          { text: 'OK', onPress: () => navigation.navigate('Login') },
        ]);
      } else {
        Alert.alert('Erro', result.error || 'Erro ao cadastrar');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão');
      console.error('Erro ao registrar:', error);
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
              Bem-vindo! 🧘‍♀️
            </Text>
            <Text style={[styles.subtitle, { color: subColor }]}>
              Cadastre seu estúdio de Pilates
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
              placeholder="Mínimo 6 caracteres"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />

            <GlassInput
              label="Confirmar senha"
              icon="🔐"
              placeholder="Digite novamente"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
            />

            <GlowButton
              title="Cadastrar Estúdio"
              onPress={handleRegister}
              loading={loading}
              style={styles.button}
            />

            <TouchableOpacity
              style={styles.linkContainer}
              onPress={() => navigation.navigate('Login')}
            >
              <Text style={{ color: subColor }}>
                Já tem conta?{' '}
                <Text style={{ color: BRAND.glow, fontWeight: '700' }}>
                  Entrar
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

  button: {
    marginTop: 6,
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
