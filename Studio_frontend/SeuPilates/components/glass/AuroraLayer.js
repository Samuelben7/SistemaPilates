import React from 'react';
import { View, StyleSheet, Dimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';
import { useTheme } from '../../contexts/ThemeContext';
import { BRAND } from './palette';

const { width, height } = Dimensions.get('window');

/**
 * Camada de fundo "aurora glass" (gradiente + orbs radiais), como
 * `StyleSheet.absoluteFill` e `pointerEvents="none"` — nunca intercepta toque.
 *
 * Uso: inserir como PRIMEIRO filho do container raiz de uma tela, ex.:
 *   {isDarkMode && <AuroraLayer />}
 * O conteúdo (irmãos seguintes) fica nítido por cima.
 */
export default function AuroraLayer() {
  const { isDarkMode } = useTheme();

  const gradientColors = isDarkMode ? BRAND.bgDark : BRAND.bgLight;
  const orbOpacity = isDarkMode ? 0.6 : 0.38;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={gradientColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Svg style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="al_violet" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={BRAND.orbs.violet} stopOpacity={orbOpacity} />
            <Stop offset="1" stopColor={BRAND.orbs.violet} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="al_magenta" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={BRAND.orbs.magenta} stopOpacity={orbOpacity} />
            <Stop offset="1" stopColor={BRAND.orbs.magenta} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="al_deep" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={BRAND.orbs.deep} stopOpacity={orbOpacity} />
            <Stop offset="1" stopColor={BRAND.orbs.deep} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx={width * 1.12} cy={height * 0.02} r={width * 0.5} fill="url(#al_violet)" />
        <Circle cx={width * 0.05} cy={height * 0.9} r={width * 0.78} fill="url(#al_magenta)" />
        <Circle cx={width * 0.6} cy={height * 0.58} r={width * 0.42} fill="url(#al_deep)" />
      </Svg>
    </View>
  );
}
