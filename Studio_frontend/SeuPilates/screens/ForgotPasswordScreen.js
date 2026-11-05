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
import AuthBackground from '../components/glass/AuthBackground';
import GlassCard from '../components/glass/GlassCard';
import GlassInput from '../components/glass/GlassInput';
import GlowButton from '../components/glass/GlowButton';
import { BRAND } from '../components/glass/palette';
import { forgotPassword } from '../services/apiService';

export default function ForgotPasswordScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const textColor = isDarkMode ? '#ffffff' : theme.text;
  const subColor = isDarkMode ? 'rgba(255,255,255,0.7)' : theme.textSecondary;

  const handleSubmit = async () => {
    if (!email.trim()) {
      Alert.alert('Erro', 'Informe seu email');
      return;
    }

    setLoading(true);
    try {
      const result = await forgotPassword(email.trim().toLowerCase());
      if (!result.success) {
        Alert.alert('Erro', result.error || 'Não foi possível solicitar a redefinição.');
        return;
      }
      setSent(true);
      Alert.alert(
        'Código enviado',
        'Enviamos um código de 6 caracteres para seu email. Use-o na próxima tela.',
        [{ text: 'Continuar', onPress: () => navigation.navigate('ResetPassword', { resetEmail: email.trim().toLowerCase() }) }]
      );
    } catch (error) {
      Alert.alert('Erro', 'Não foi possível enviar o email de recuperação');
      console.error('Erro ao solicitar reset de senha:', error);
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
              Recuperar senha 🔑
            </Text>
            <Text style={[styles.subtitle, { color: subColor }]}>
              {sent
                ? 'Enviamos as instruções para o seu email'
                : 'Informe seu email para receber o link de redefinição'}
            </Text>
          </View>

          {/* Card de vidro */}
          <GlassCard>
            {sent ? (
              <View style={styles.successBox}>
                <Text style={styles.successIcon}>📬</Text>
                <Text style={[styles.successText, { color: textColor }]}>
                  Se existir uma conta com{'\n'}
                  <Text style={{ fontWeight: '700', color: BRAND.glow }}>
                    {email.trim().toLowerCase()}
                  </Text>
                  {'\n'}você receberá um email em instantes.
                </Text>
                <GlowButton
                  title="Voltar ao login"
                  onPress={() => navigation.navigate('Login')}
                  style={styles.button}
                />
              </View>
            ) : (
              <>
                <GlassInput
                  label="Email"
                  icon="📧"
                  placeholder="seu@email.com"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                />

                <GlowButton
                  title="Enviar link"
                  onPress={handleSubmit}
                  loading={loading}
                  style={styles.button}
                />

                <TouchableOpacity
                  style={styles.linkContainer}
                  onPress={() => navigation.navigate('Login')}
                >
                  <Text style={{ color: subColor }}>
                    Lembrou a senha?{' '}
                    <Text style={{ color: BRAND.glow, fontWeight: '700' }}>
                      Entrar
                    </Text>
                  </Text>
                </TouchableOpacity>
              </>
            )}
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
    textAlign: 'center',
    paddingHorizontal: 10,
  },

  button: {
    marginTop: 6,
  },

  linkContainer: {
    marginTop: 22,
    alignItems: 'center',
  },

  successBox: {
    alignItems: 'center',
  },

  successIcon: {
    fontSize: 48,
    marginBottom: 12,
  },

  successText: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },

  themeToggle: {
    marginTop: 28,
    alignItems: 'center',
  },
});
