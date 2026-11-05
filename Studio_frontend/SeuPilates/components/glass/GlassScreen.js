import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import AuthBackground from './AuthBackground';

/**
 * Wrapper de tela: no tema escuro envolve na aurora de vidro roxa;
 * no claro mantém o fundo sólido original (`theme.background`).
 * Use no lugar do `<View style={[styles.container,{backgroundColor:theme.background}]}>` raiz.
 */
export default function GlassScreen({ children, style }) {
  const { isDarkMode, theme } = useTheme();

  if (isDarkMode) {
    return <AuthBackground>{children}</AuthBackground>;
  }
  return (
    <View style={[{ flex: 1, backgroundColor: theme.background }, style]}>
      {children}
    </View>
  );
}
