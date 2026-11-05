import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';

/**
 * Card do Aluno para exibição na agenda
 */
export default function AgendaAlunoCard({
  aluno,
  horario,
  planoNome,
  theme,
  showHorario = true,
  onPress,
}) {
  const iniciais = aluno.first_name && aluno.last_name
    ? `${aluno.first_name[0]}${aluno.last_name[0]}`.toUpperCase()
    : aluno.email[0].toUpperCase();

  const formatTime = (inicio, fim) => {
    if (!inicio || !fim) return '';
    return `${inicio.substring(0, 5)} - ${fim.substring(0, 5)}`;
  };

  return (
    <TouchableOpacity
      key={`${aluno.id}-${horario?.id || 'list'}`}
      style={[styles.alunoCard, { backgroundColor: theme.card }]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      {/* Foto do aluno */}
      {aluno.foto_perfil_url ? (
        <Image
          source={{ uri: aluno.foto_perfil_url }}
          style={styles.alunoFoto}
        />
      ) : (
        <View style={[styles.alunoFotoPlaceholder, { backgroundColor: theme.primary }]}>
          <Text style={styles.alunoIniciais}>{iniciais}</Text>
        </View>
      )}

      {/* Info do aluno */}
      <View style={styles.alunoInfo}>
        <Text style={[styles.alunoNome, { color: theme.text }]} numberOfLines={1}>
          {aluno.first_name} {aluno.last_name}
        </Text>

        {/* Plano */}
        <View style={[styles.planoBadge, { backgroundColor: theme.purple + '20' }]}>
          <Text style={[styles.planoText, { color: theme.purple }]} numberOfLines={1}>
            {planoNome}
          </Text>
        </View>

        {/* Horario */}
        {showHorario && horario && (
          <Text style={[styles.alunoHorario, { color: theme.textSecondary }]}>
            {formatTime(horario.inicio, horario.fim)}
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  alunoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 0,
  },
  alunoFoto: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginRight: 12,
  },
  alunoFotoPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alunoIniciais: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  alunoInfo: {
    flex: 1,
  },
  alunoNome: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  planoBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 4,
  },
  planoText: {
    fontSize: 12,
    fontWeight: '600',
  },
  alunoHorario: {
    fontSize: 13,
  },
});
