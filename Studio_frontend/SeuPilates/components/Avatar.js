import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { resolveFotoUrl } from '../services/apiService';

/**
 * Avatar reutilizável: mostra a foto de perfil ou, na ausência/erro, as iniciais.
 *
 * Props:
 * - foto: caminho/URL vindo da API (aceita /media/... ou http...)
 * - nome: usado para as iniciais de fallback
 * - size: diâmetro (default 44)
 * - color: cor de fundo do fallback (default roxo da marca)
 */
export default function Avatar({ foto, nome = '', size = 44, color = '#8b3dff', style }) {
  const [erro, setErro] = useState(false);
  const uri = resolveFotoUrl(foto);
  const iniciais = nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase() || '?';

  const base = {
    width: size,
    height: size,
    borderRadius: size / 2,
  };

  if (uri && !erro) {
    return (
      <Image
        source={{ uri }}
        style={[base, style]}
        onError={() => setErro(true)}
        cachePolicy="disk"
        transition={150}
        contentFit="cover"
      />
    );
  }

  return (
    <View style={[base, styles.fallback, { backgroundColor: color }, style]}>
      <Text style={[styles.letras, { fontSize: size * 0.4 }]}>{iniciais}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { justifyContent: 'center', alignItems: 'center' },
  letras: { color: '#fff', fontWeight: '700' },
});
