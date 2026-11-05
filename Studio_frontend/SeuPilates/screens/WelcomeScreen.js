import React, { useEffect } from 'react';
import { StyleSheet, View, Text, ActivityIndicator, Image } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';

/**
 * Tela de "Bem-vindo" — mostrada por ~1.2s após o login/cadastro
 * para dar feedback visual (spinner + saudação com o nome do usuário)
 * antes de redirecionar pra tela principal correta.
 */
export default function WelcomeScreen({ navigation, route }) {
  const { isDarkMode, theme: baseTheme } = useTheme();
  const theme = {
    ...baseTheme,
    success: isDarkMode ? '#32d74b' : '#34c759',
  };
  const userName = (route?.params?.userName || '').trim();
  const target = route?.params?.target || 'HomeScreen';
  const targetParams = route?.params?.targetParams || {};

  useEffect(() => {
    const t = setTimeout(() => {
      navigation.reset({
        index: 0,
        routes: [{ name: target, params: targetParams }],
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [navigation, target]);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={styles.content}>
        {/* Logo (ou emoji de boas-vindas) */}
        <View style={styles.logoWrap}>
          <Image
            source={require('../assets/logo.png')}
            style={styles.logo}
            resizeMode="contain"
          />
        </View>

        <Text style={[styles.heading, { color: theme.text }]}>Bem-vindo!</Text>
        {userName ? (
          <Text style={[styles.subheading, { color: theme.primary }]}>{userName}</Text>
        ) : null}
        <Text style={[styles.tagline, { color: theme.textSecondary }]}>
          {target === 'AdminHomeScreen'
            ? 'Painel administrativo'
            : 'Preparando seu studio…'}
        </Text>

        <ActivityIndicator
          size="large"
          color={theme.primary}
          style={{ marginTop: 36 }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  logoWrap: {
    width: 140,
    height: 140,
    borderRadius: 32,
    backgroundColor: 'rgba(139,61,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
    shadowColor: '#8b3dff',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
  },
  logo: { width: 100, height: 100 },
  heading: {
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subheading: {
    fontSize: 22,
    fontWeight: '700',
    marginTop: 4,
  },
  tagline: {
    fontSize: 14,
    marginTop: 8,
  },
});
