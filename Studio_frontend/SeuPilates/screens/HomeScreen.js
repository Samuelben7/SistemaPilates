import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import DrawerMenu from '../components/DrawerMenu';
import BottomTabBar from '../components/BottomTabBar';
import AtendimentosCard from '../components/Home/AtendimentosCard';
import AniversariantesCard from '../components/Home/AniversariantesCard';
import { useTheme } from '../contexts/ThemeContext';

const { width } = Dimensions.get('window');

export default function HomeScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setRefreshTrigger(prev => prev + 1);
    // Simula um delay para o refresh control
    setTimeout(() => setRefreshing(false), 1000);
  }, []);

  const menuItems = [
    { id: 1, nome: 'Minha Agenda', icon: '📅', cor: '#007AFF', screen: 'AgendaInstrutoras' },
    { id: 2, nome: 'Gestão de Agendas', icon: '📊', cor: '#5856D6', screen: 'ListarInstrutorasScreen' },
    { id: 3, nome: 'Nova Matrícula', icon: '📝', cor: '#FF9500', screen: 'MatricularAlunoScreen' },
    { id: 4, nome: 'Matrículas', icon: '📋', cor: '#FF2D55', screen: 'MatriculasScreen' },
    { id: 5, nome: 'Novo Cliente', icon: '➕', cor: '#00C7BE', screen: 'AdicionarAlunoScreen' },
    { id: 6, nome: 'Meu Estúdio', icon: '🏢', cor: '#32ADE6', screen: 'ScheduleManagementScreen' },
    { id: 7, nome: 'Planos', icon: '💳', cor: '#FFD60A', screen: 'ListarPlanosScreen' },
    { id: 8, nome: 'Financeiro', icon: '💰', cor: '#34C759', screen: 'FinanceiroScreen' },
    { id: 9, nome: 'Adicionar Instrutora', icon: '👩‍🏫', cor: '#AF52DE', screen: 'AdicionarInstrutoraScreen' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity
          style={[
            styles.menuButton,
            { backgroundColor: isDarkMode ? theme.primary : theme.background }
          ]}
          onPress={() => setIsDrawerOpen(true)}
        >
          <Text style={{ fontSize: 20, color: isDarkMode ? '#fff' : theme.text }}>☰</Text>
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={[styles.greeting, { color: theme.textSecondary }]}>
            Olá, bem-vindo(a)!
          </Text>
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            Studio Manager 🧘‍♀️
          </Text>
        </View>

        <View style={{ width: 44 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.primary]}
            tintColor={theme.primary}
          />
        }
      >
        {/* Grid de Ícones */}
        <View style={styles.gridContainer}>
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.id}
              style={[styles.menuItem, { backgroundColor: theme.card }]}
              onPress={() => {
                // navigation.navigate(item.screen);
                navigation.navigate(item.screen);
              }}
              activeOpacity={0.7}
            >
              <View
                style={[
                  styles.iconCircle,
                  { backgroundColor: item.cor + '20' },
                ]}
              >
                <Text style={styles.iconEmoji}>{item.icon}</Text>
              </View>
              <Text
                style={[styles.menuItemText, { color: theme.text }]}
                numberOfLines={2}
              >
                {item.nome}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Card de Atendimentos - Dados reais do banco */}
        <AtendimentosCard theme={theme} onRefresh={refreshTrigger} />

        {/* Cards de Aniversariantes */}
        <AniversariantesCard theme={theme} refreshTrigger={refreshTrigger} />

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Footer Navigation */}
      <BottomTabBar activeTab="home" />

      {/* Drawer Menu */}
      <DrawerMenu
        isVisible={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 60,
    paddingBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },

  menuButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerCenter: {
    flex: 1,
    alignItems: 'center',
  },

  greeting: {
    fontSize: 14,
    marginBottom: 4,
  },

  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
  },

  scrollContent: {
    padding: 24,
  },

  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 24,
  },

  menuItem: {
    width: (width - 72) / 3,
    aspectRatio: 1,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },

  iconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },

  iconEmoji: {
    fontSize: 26,
  },

  menuItemText: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 14,
  },
});