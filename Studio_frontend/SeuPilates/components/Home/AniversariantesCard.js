import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Image,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { BRAND } from '../glass/palette';
import { fetchList } from '../../services/apiService';

export default function AniversariantesCard({ theme, refreshTrigger }) {
  const { isDarkMode } = useTheme();
  // Vidro roxo só no escuro; no claro mantém o card sólido original.
  const cardStyle = isDarkMode
    ? {
        backgroundColor: 'rgba(255,255,255,0.07)',
        borderWidth: 1,
        borderColor: 'rgba(168,85,247,0.28)',
      }
    : { backgroundColor: theme.card };
  const accent = isDarkMode ? BRAND.glow : theme.primary;
  const [loading, setLoading] = useState(true);
  const [aniversariantes, setAniversariantes] = useState([]);
  const [aniversariosMatricula, setAniversariosMatricula] = useState([]);

  const fetchAniversarios = useCallback(async () => {
    try {
      const result = await fetchList('/aniversarios/');

      if (result.success) {
        const data = result.data;
        setAniversariantes(data.aniversariantes || []);
        setAniversariosMatricula(data.aniversarios_matricula || []);
      } else {
        console.log('Erro ao buscar aniversarios:', result.statusCode);
      }
    } catch (error) {
      console.error('Erro ao buscar aniversarios:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAniversarios();
  }, [fetchAniversarios]);

  // Permite refresh externo
  useEffect(() => {
    if (refreshTrigger) {
      setLoading(true);
      fetchAniversarios();
    }
  }, [refreshTrigger, fetchAniversarios]);

  const renderPessoa = (pessoa, index, total, isMatricula = false) => (
    <View
      key={`${isMatricula ? 'm' : 'a'}-${pessoa.id ?? 'x'}-${index}`}
      style={[
        styles.listItem,
        {
          borderBottomColor: theme.border,
          borderBottomWidth: index < total - 1 ? 1 : 0,
        },
      ]}
    >
      {pessoa.foto_url ? (
        <Image source={{ uri: pessoa.foto_url }} style={styles.avatarImage} />
      ) : (
        <View style={[styles.avatarPlaceholder, { backgroundColor: isMatricula ? theme.accent : accent }]}>
          <Text style={styles.avatarInitial}>
            {pessoa.nome?.[0]?.toUpperCase() || '?'}
          </Text>
        </View>
      )}
      <View style={styles.listItemInfo}>
        <Text style={[styles.listItemName, { color: theme.text }]}>
          {pessoa.nome}
        </Text>
        <Text style={[styles.listItemDetail, { color: theme.textSecondary }]}>
          {isMatricula
            ? `${pessoa.anos} ${pessoa.anos === 1 ? 'ano' : 'anos'} de estudio!`
            : `Fazendo ${pessoa.idade} anos hoje!`
          }
        </Text>
      </View>
    </View>
  );

  return (
    <>
      {/* Card de Aniversariantes do Dia */}
      <View style={[styles.card, cardStyle]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>
            Aniversariantes do Dia
          </Text>
          <View style={[styles.badge, { backgroundColor: accent }]}>
            <Text style={styles.badgeText}>{aniversariantes.length}</Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator size="small" color={accent} style={{ paddingVertical: 20 }} />
        ) : aniversariantes.length > 0 ? (
          aniversariantes.map((pessoa, index) =>
            renderPessoa(pessoa, index, aniversariantes.length, false)
          )
        ) : (
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            Nenhum aniversariante hoje
          </Text>
        )}
      </View>

      {/* Card de Aniversario de Matricula */}
      <View style={[styles.card, cardStyle]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>
            Aniversario de Matricula
          </Text>
          <View style={[styles.badge, { backgroundColor: theme.accent || '#AF52DE' }]}>
            <Text style={styles.badgeText}>{aniversariosMatricula.length}</Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator size="small" color={theme.accent || '#AF52DE'} style={{ paddingVertical: 20 }} />
        ) : aniversariosMatricula.length > 0 ? (
          aniversariosMatricula.map((pessoa, index) =>
            renderPessoa(pessoa, index, aniversariosMatricula.length, true)
          )
        ) : (
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            Nenhum aniversario de matricula hoje
          </Text>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 0,
  },

  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },

  cardTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },

  badge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },

  badgeText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },

  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },

  avatarImage: {
    width: 50,
    height: 50,
    borderRadius: 25,
    marginRight: 12,
  },

  avatarPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 25,
    marginRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },

  avatarInitial: {
    color: '#fff',
    fontSize: 20,
    fontWeight: 'bold',
  },

  listItemInfo: {
    flex: 1,
  },

  listItemName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 2,
  },

  listItemDetail: {
    fontSize: 14,
  },

  emptyText: {
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 20,
  },
});
