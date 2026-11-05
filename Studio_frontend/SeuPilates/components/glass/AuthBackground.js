import React from 'react';
import { View, StyleSheet } from 'react-native';
import AuroraLayer from './AuroraLayer';

/**
 * Fundo "aurora glass" para telas de auth. Renderiza a AuroraLayer (gradiente
 * + orbs radiais, sem BlurView — não interfere no foco de inputs no Android)
 * e o conteúdo nítido por cima.
 */
export default function AuthBackground({ children }) {
  return (
    <View style={styles.root}>
      <AuroraLayer />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
