import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import { fetchDetail } from '../services/apiService';

// Footer do time (dona/instrutora).
const STAFF_TABS = [
  { id: 'home', label: 'Home', icon: '🏠', screen: 'HomeScreen' },
  { id: 'agenda', label: 'Agenda', icon: '📅', screen: 'AgendaInstrutoras' },
  { id: 'clientes', label: 'Clientes', icon: '👥', screen: 'ListarAlunosScreen' },
  { id: 'financeiro', label: 'Financeiro', icon: '💰', screen: 'FinanceiroScreen' },
];

export default function BottomTabBar({ activeTab = 'home' }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { isDarkMode, theme, colors } = useTheme();

  const [tipo, setTipo] = useState(null);
  const [alunoId, setAlunoId] = useState(null);
  const [temReposicao, setTemReposicao] = useState(false);

  // Lê o papel do usuário.
  useEffect(() => {
    (async () => {
      const kv = Object.fromEntries(await AsyncStorage.multiGet(['@userTipo', '@userId']));
      setTipo(kv['@userTipo'] || '');
      setAlunoId(kv['@userId'] || null);
    })();
  }, []);

  // Aluno: mostra a aba Reposição só se ele tiver crédito no mês (marcou ausência
  // dentro do limite). Recarrega ao focar a tela pra ficar dinâmico.
  useFocusEffect(
    React.useCallback(() => {
      let vivo = true;
      if (tipo === 'aluno' && alunoId) {
        fetchDetail(`/alunos/${alunoId}/reposicoes/`)
          .then((res) => {
            if (vivo) setTemReposicao(res.success && Array.isArray(res.data) && res.data.length > 0);
          })
          .catch(() => {});
      }
      return () => { vivo = false; };
    }, [tipo, alunoId])
  );

  const tabs =
    tipo === 'aluno'
      ? [
          { id: 'painel', label: 'Meu Painel', icon: '🏠', screen: 'AlunoPainelScreen' },
          ...(temReposicao
            ? [{ id: 'reposicao', label: 'Reposição', icon: '🔁', screen: 'AlunoPainelScreen' }]
            : []),
          { id: 'perfil', label: 'Meu Perfil', icon: '👤', screen: 'EditProfileScreen' },
        ]
      : STAFF_TABS.filter((tab) => tipo === 'estudio' || tab.id !== 'financeiro');

  // Padding inferior considerando safe area
  const paddingBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 10 : 0);

  const handlePress = (tab) => {
    if (tab.id === activeTab) {
      // Já está na tela, não faz nada
      return;
    }

    // Navega para a tela
    navigation.navigate(tab.screen);
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: isDarkMode ? colors.light.card : colors.dark.background,
          paddingBottom: paddingBottom,
        }
      ]}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        const textColor = isActive
          ? theme.primary
          : (isDarkMode ? colors.light.text : colors.dark.text);

        return (
          <TouchableOpacity
            key={tab.id}
            style={styles.tabButton}
            activeOpacity={0.7}
            onPress={() => handlePress(tab)}
          >
            <Text style={[styles.tabIcon, { color: textColor }]}>
              {tab.icon}
            </Text>
            <Text style={[styles.tabLabel, { color: textColor }]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(128,128,128,0.2)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 0,
  },

  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingVertical: 6,
  },

  tabIcon: {
    fontSize: 22,
    marginBottom: 4,
  },

  tabLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
});
