import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  Image,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useTheme } from '../contexts/ThemeContext';
import { changePassword, resetPassword } from '../services/apiService';
import AuthBackground from '../components/glass/AuthBackground';
import GlassCard from '../components/glass/GlassCard';
import GlassInput from '../components/glass/GlassInput';
import GlowButton from '../components/glass/GlowButton';

export default function ResetPasswordScreen({ route, navigation }) {
  const { isDarkMode, theme } = useTheme();
  const userId = route.params?.userId;
  const oldPasswordParam = route.params?.oldPassword;
  const resetEmail = route.params?.resetEmail;
  const resetMode = !!resetEmail;

  const [currentPassword, setCurrentPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const textColor = isDarkMode ? '#ffffff' : theme.text;
  const subColor = isDarkMode ? 'rgba(255,255,255,0.7)' : theme.textSecondary;

  // Se veio a senha do login, não pedimos a atual de novo.
  const precisaSenhaAtual = !oldPasswordParam && !resetMode;

  const handleSubmit = async () => {
    const senhaAtual = oldPasswordParam || currentPassword;

    if (resetMode && !resetCode.trim()) {
      Alert.alert('Atenção', 'Informe o código recebido por email');
      return;
    }
    if (precisaSenhaAtual && !currentPassword) {
      Alert.alert('Atenção', 'Informe sua senha atual');
      return;
    }
    if (!newPassword || !confirmPassword) {
      Alert.alert('Atenção', 'Preencha a nova senha e a confirmação');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Atenção', 'A nova senha deve ter no mínimo 6 caracteres');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Atenção', 'As senhas não coincidem');
      return;
    }
    if (newPassword === senhaAtual) {
      Alert.alert('Atenção', 'A nova senha deve ser diferente da atual');
      return;
    }

    setLoading(true);
    try {
      const result = resetMode
        ? await resetPassword(resetEmail, resetCode.trim(), newPassword)
        : await changePassword(userId, senhaAtual, newPassword);
      if (result.success) {
        Alert.alert('Pronto! 🎉', 'Senha redefinida com sucesso', [
          { text: 'Continuar', onPress: () => navigation.replace(resetMode ? 'Login' : 'HomeScreen') },
        ]);
      } else {
        Alert.alert('Erro', result.error || 'Não foi possível redefinir a senha');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão com o servidor');
      console.error('Erro ao redefinir senha:', error);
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
          <View style={styles.header}>
            <Image
              source={require('../assets/logo.png')}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={[styles.title, { color: textColor }]}>
              Crie sua nova senha 🔐
            </Text>
            <Text style={[styles.subtitle, { color: subColor }]}>
              {resetMode ? 'Digite o código enviado e crie uma nova senha' : 'Por segurança, defina uma senha pessoal para continuar'}
            </Text>
          </View>

          <GlassCard>
            {resetMode ? (
              <GlassInput
                label="Código recebido por email"
                icon="📩"
                placeholder="Ex: A1B2C3"
                value={resetCode}
                onChangeText={setResetCode}
                autoCapitalize="characters"
              />
            ) : null}

            {precisaSenhaAtual ? (
              <GlassInput
                label="Senha atual"
                icon="🔑"
                placeholder="Senha provisória"
                value={currentPassword}
                onChangeText={setCurrentPassword}
                secureTextEntry
              />
            ) : null}

            <GlassInput
              label="Nova senha"
              icon="🔒"
              placeholder="Mínimo 6 caracteres"
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
            />

            <GlassInput
              label="Confirmar nova senha"
              icon="🔐"
              placeholder="Digite novamente"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
            />

            <GlowButton
              title="Redefinir senha"
              onPress={handleSubmit}
              loading={loading}
              style={styles.button}
            />
          </GlassCard>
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
    fontSize: 26,
    fontWeight: 'bold',
    textAlign: 'center',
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
});
