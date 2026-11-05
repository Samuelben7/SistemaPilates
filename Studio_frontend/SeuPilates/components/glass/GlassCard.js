import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { BRAND } from './palette';

/**
 * Cartão de vidro translúcido com borda luminosa e glow ambiente.
 *
 * Faux-glass proposital (sem BlurView): a translucidez deixa a aurora do
 * fundo aparecer, e evitamos a surface do expo-blur que quebra o foco de
 * TextInputs no Android. Ver AuthBackground para o motivo completo.
 */
export default function GlassCard({ children, style }) {
  const { isDarkMode } = useTheme();

  return (
    <View style={[styles.glow, style]}>
      <View
        style={[
          styles.overlay,
          {
            backgroundColor: isDarkMode
              ? 'rgba(26,14,44,0.12)'
              : 'rgba(255,255,255,0.15)',
            borderColor: isDarkMode
              ? 'rgba(168,85,247,0.35)'
              : 'rgba(255,255,255,0.85)',
          },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  glow: {
    borderRadius: 28,
    ...Platform.select({
      ios: {
        shadowColor: BRAND.glow,
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.3,
        shadowRadius: 24,
      },
      android: {
        elevation: 0,
      },
    }),
  },

  overlay: {
    borderRadius: 28,
    borderWidth: 1,
    padding: 24,
  },
});
