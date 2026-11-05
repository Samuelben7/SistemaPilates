import React from 'react';
import {
  TouchableOpacity,
  Text,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BRAND } from './palette';

/**
 * Botão primário com gradiente e glow. Suporta estado de loading.
 */
export default function GlowButton({
  title,
  onPress,
  loading,
  disabled,
  style,
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={loading || disabled}
      style={[styles.glow, (loading || disabled) && styles.disabled, style]}
    >
      <LinearGradient
        colors={BRAND.gradientButton}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.gradient}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.text}>{title}</Text>
        )}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  glow: {
    borderRadius: 16,
    ...Platform.select({
      ios: {
        shadowColor: BRAND.glow,
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.55,
        shadowRadius: 16,
      },
      android: {
        elevation: 0,
      },
    }),
  },

  disabled: { opacity: 0.6 },

  gradient: {
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  text: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
