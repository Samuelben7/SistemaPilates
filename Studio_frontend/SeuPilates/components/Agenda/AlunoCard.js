import React, { memo } from 'react';
import { resolveFotoUrl } from '../../services/apiService';
import { Image } from 'expo-image';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';

/**
 * Card de aluno otimizado com memo para evitar re-renders desnecessarios
 */
const AlunoCard = memo(({
  aluno,
  planoNome,
  compact = false,
  theme,
  onPress,
}) => {
  const nome = aluno.first_name || aluno.email?.split('@')[0] || 'Aluno';
  const inicial = nome[0]?.toUpperCase() || '?';

  if (compact) {
    // Versao compacta para view semanal
    return (
      <TouchableOpacity style={styles.compactContainer} onPress={onPress}>
        {aluno.foto_perfil_url ? (
          <Image source={{ uri: resolveFotoUrl(aluno.foto_perfil_url) }} style={styles.compactFoto} />
        ) : (
          <View style={[styles.compactFotoPlaceholder, { backgroundColor: theme.purple }]}>
            <Text style={styles.compactIniciais}>{inicial}</Text>
          </View>
        )}
        <View style={styles.compactInfo}>
          <Text style={[styles.compactNome, { color: theme.text }]} numberOfLines={1}>
            {nome}
          </Text>
          <Text style={[styles.compactPlano, { color: theme.purple }]} numberOfLines={1}>
            {planoNome}
          </Text>
        </View>
      </TouchableOpacity>
    );
  }

  // Versao normal para view diaria/lista
  return (
    <TouchableOpacity
      style={[styles.container, { backgroundColor: theme.card }]}
      onPress={onPress}
    >
      <View style={styles.alunoRow}>
        {aluno.foto_perfil_url ? (
          <Image source={{ uri: resolveFotoUrl(aluno.foto_perfil_url) }} style={styles.foto} />
        ) : (
          <View style={[styles.fotoPlaceholder, { backgroundColor: theme.purple }]}>
            <Text style={styles.iniciais}>{inicial}</Text>
          </View>
        )}

        <View style={styles.info}>
          <Text style={[styles.nome, { color: theme.text }]}>{nome}</Text>
          <Text style={[styles.plano, { color: theme.purple }]}>{planoNome}</Text>
        </View>

        <View style={[styles.arrow, { backgroundColor: theme.primary + '20' }]}>
          <Text style={[styles.arrowText, { color: theme.primary }]}>›</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}, (prevProps, nextProps) => {
  // Custom comparison para evitar re-renders
  return (
    prevProps.aluno.id === nextProps.aluno.id &&
    prevProps.planoNome === nextProps.planoNome &&
    prevProps.compact === nextProps.compact
  );
});

const styles = StyleSheet.create({
  // Versao normal
  container: {
    marginHorizontal: 16,
    marginVertical: 6,
    borderRadius: 12,
    padding: 12,
  },
  alunoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  foto: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },
  fotoPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iniciais: {
    color: '#fff',
    fontSize: 20,
    fontWeight: 'bold',
  },
  info: {
    flex: 1,
    marginLeft: 12,
  },
  nome: {
    fontSize: 16,
    fontWeight: '600',
  },
  plano: {
    fontSize: 13,
    marginTop: 2,
  },
  arrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  arrowText: {
    fontSize: 20,
    fontWeight: 'bold',
  },

  // Versao compacta
  compactContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  compactFoto: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  compactFotoPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  compactIniciais: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },
  compactInfo: {
    flex: 1,
    marginLeft: 8,
  },
  compactNome: {
    fontSize: 13,
    fontWeight: '500',
  },
  compactPlano: {
    fontSize: 11,
  },
});

export default AlunoCard;
