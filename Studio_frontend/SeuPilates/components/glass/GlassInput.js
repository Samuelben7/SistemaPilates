import React, { useState, memo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { BRAND } from './palette';

/**
 * Campo de texto translúcido (glass). Ganha borda + glow na cor da marca ao
 * focar. Não usa BlurView por dentro de propósito: TextInput dentro de
 * BlurView no Android perde toque/foco. O efeito de vidro vem do fundo
 * translúcido sobre o card já desfocado atrás.
 */
function GlassInput({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  icon,
  ...props
}) {
  const { isDarkMode, theme } = useTheme();
  const [hidden, setHidden] = useState(!!secureTextEntry);

  // Borda ESTÁTICA (sem estado de foco): trocar estilo no onFocus provocava
  // re-render/relayout que derrubava o teclado no Android (piscava e fechava).
  // Um leve tom roxo já dá o look de vidro sem custo de foco.
  const borderColor = isDarkMode ? 'rgba(168,85,247,0.35)' : 'rgba(0,0,0,0.12)';

  return (
    <View style={styles.block}>
      {label ? (
        <Text
          style={[
            styles.label,
            { color: isDarkMode ? 'rgba(255,255,255,0.72)' : theme.textSecondary },
          ]}
        >
          {label}
        </Text>
      ) : null}

      <View
        style={[
          styles.field,
          {
            borderColor,
            backgroundColor: isDarkMode
              ? 'rgba(255,255,255,0.08)'
              : 'rgba(255,255,255,0.55)',
          },
        ]}
      >
        {icon ? <Text style={styles.icon}>{icon}</Text> : null}
        <TextInput
          style={[styles.input, { color: theme.text }]}
          placeholder={placeholder}
          placeholderTextColor={
            isDarkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.35)'
          }
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={hidden}
          autoCorrect={false}
          autoComplete="off"
          // iOS: suprime o "AutoFill Senha Forte" (amarelo) nos campos de senha.
          textContentType={secureTextEntry ? 'oneTimeCode' : 'none'}
          {...props}
        />
        {secureTextEntry ? (
          <TouchableOpacity
            onPress={() => setHidden((h) => !h)}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Text style={styles.eye}>{hidden ? '👁️' : '🙈'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

// Memoizado: evita re-render deste campo quando OUTRO campo da tela muda
// (ex.: digitar no email não re-renderiza o campo senha), reduzindo o risco
// de perda de foco no Android.
export default memo(GlassInput);

const styles = StyleSheet.create({
  block: { marginBottom: 18 },

  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
    marginLeft: 4,
  },

  field: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    paddingHorizontal: 16,
  },

  icon: {
    fontSize: 18,
    marginRight: 10,
  },

  input: {
    flex: 1,
    fontSize: 16,
    height: '100%',
  },

  eye: {
    fontSize: 18,
    marginLeft: 8,
  },
});
