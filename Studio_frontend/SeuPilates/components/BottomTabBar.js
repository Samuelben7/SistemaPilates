import React from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';

const tabs = [
  { id: 'home', label: 'Home', icon: '🏠', screen: 'HomeScreen' },
  { id: 'agenda', label: 'Agenda', icon: '📅', screen: 'AgendaInstrutoras' },
  { id: 'clientes', label: 'Clientes', icon: '👥', screen: 'ListarAlunosScreen' },
  { id: 'financeiro', label: 'Financeiro', icon: '💰', screen: 'FinanceiroScreen' },
];

export default function BottomTabBar({ activeTab = 'home' }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { isDarkMode, theme, colors } = useTheme();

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
    elevation: 10,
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
