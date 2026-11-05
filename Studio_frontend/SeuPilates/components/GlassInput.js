import React, { useState } from 'react';
import { View, TextInput, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../contexts/ThemeContext';

/**
 * Input com visual "vidro" + focus neon roxo.
 *
 * - Fundo: LinearGradient roxo translúcido (mesma paleta dos cards de
 *   atribuição / cortinas), com leve reflexo de cima à esquerda.
 * - Border: hairline roxo translúcido quando neutro; quando focado, vira
 *   border 1.5px roxo + sombra roxa (efeito neon sutil).
 * - O TextInput real fica por cima com `backgroundColor: transparent`
 *   (o gradiente/borda do wrap é que dá o look).
 */
export default function GlassInput({
  value,
  onChangeText,
  placeholder,
  placeholderTextColor,
  multiline = false,
  numberOfLines = 1,
  keyboardType,
  style,
  inputStyle,
  ...rest
}) {
  const { isDarkMode, theme } = useTheme();
  const [focused, setFocused] = useState(false);

  // Borda muda com focus (neon sutil).
  const borderColor = focused
    ? (isDarkMode ? '#a855f7' : '#8b3dff')
    : (isDarkMode ? 'rgba(168,85,247,0.30)' : 'rgba(0,0,0,0.08)');
  const borderWidth = focused ? 1.5 : StyleSheet.hairlineWidth;

  return (
    <View
      style={[
        styles.wrap,
        {
          borderColor,
          borderWidth,
          // Sombra roxa "neon" sutil no focus.
          shadowColor: '#a855f7',
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: focused ? 0.55 : 0,
          shadowRadius: focused ? 8 : 0,
          elevation: 0,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={[
          isDarkMode ? 'rgba(168,85,247,0.18)' : 'rgba(255,255,255,0.7)',
          isDarkMode ? 'rgba(139,61,255,0.08)' : 'rgba(168,85,247,0.04)',
        ]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor || theme.textSecondary}
        multiline={multiline}
        numberOfLines={numberOfLines}
        keyboardType={keyboardType}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          multiline ? styles.textarea : styles.input,
          { color: theme.text },
          inputStyle,
        ]}
        {...rest}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  input: {
    height: 48,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  textarea: {
    minHeight: 100,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 16,
    textAlignVertical: 'top',
  },
});
