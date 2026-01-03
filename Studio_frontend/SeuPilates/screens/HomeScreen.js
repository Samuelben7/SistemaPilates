import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Dimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import DrawerMenu from '../components/DrawerMenu';
import { useTheme } from '../contexts/ThemeContext';

const { width } = Dimensions.get('window');

export default function HomeScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme, colors } = useTheme();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Dados mockados (depois você vai buscar da API)
  const atendimentosData = {
    hoje: 12,
    semana: 67,
    mes: 243,
  };

  const aniversariantes = [
    { nome: 'Maria Silva', foto: '👩', idade: 45 },
    { nome: 'João Santos', foto: '👨', idade: 32 },
    { nome: 'Ana Costa', foto: '👩‍🦱', idade: 28 },
  ];

  const aniversariosMatricula = [
    { nome: 'Carlos Oliveira', foto: '👨‍🦲', anos: 2 },
    { nome: 'Paula Ferreira', foto: '👩‍🦰', anos: 1 },
  ];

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

        {/* Card de Atendimentos */}
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              📈 Atendimentos
            </Text>
          </View>

          <View style={styles.statsContainer}>
            <View style={styles.statItem}>
              <Text style={[styles.statNumber, { color: theme.primary }]}>
                {atendimentosData.hoje}
              </Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                Hoje
              </Text>
            </View>

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            <View style={styles.statItem}>
              <Text style={[styles.statNumber, { color: '#007AFF' }]}>
                {atendimentosData.semana}
              </Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                Esta Semana
              </Text>
            </View>

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            <View style={styles.statItem}>
              <Text style={[styles.statNumber, { color: '#FF9500' }]}>
                {atendimentosData.mes}
              </Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                Este Mês
              </Text>
            </View>
          </View>
        </View>

        {/* Card de Aniversariantes do Dia */}
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              🎂 Aniversariantes do Dia
            </Text>
            <View style={[styles.badge, { backgroundColor: theme.primary }]}>
              <Text style={styles.badgeText}>{aniversariantes.length}</Text>
            </View>
          </View>

          {aniversariantes.length > 0 ? (
            aniversariantes.map((pessoa, index) => (
              <View
                key={index}
                style={[
                  styles.listItem,
                  {
                    borderBottomColor: theme.border,
                    borderBottomWidth: index < aniversariantes.length - 1 ? 1 : 0,
                  },
                ]}
              >
                <Text style={styles.avatarEmoji}>{pessoa.foto}</Text>
                <View style={styles.listItemInfo}>
                  <Text style={[styles.listItemName, { color: theme.text }]}>
                    {pessoa.nome}
                  </Text>
                  <Text style={[styles.listItemDetail, { color: theme.textSecondary }]}>
                    {pessoa.idade} anos 🎉
                  </Text>
                </View>
              </View>
            ))
          ) : (
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              Nenhum aniversariante hoje
            </Text>
          )}
        </View>

        {/* Card de Aniversário de Matrícula */}
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              🎓 Aniversário de Matrícula
            </Text>
            <View style={[styles.badge, { backgroundColor: theme.accent }]}>
              <Text style={styles.badgeText}>{aniversariosMatricula.length}</Text>
            </View>
          </View>

          {aniversariosMatricula.length > 0 ? (
            aniversariosMatricula.map((pessoa, index) => (
              <View
                key={index}
                style={[
                  styles.listItem,
                  {
                    borderBottomColor: theme.border,
                    borderBottomWidth: index < aniversariosMatricula.length - 1 ? 1 : 0,
                  },
                ]}
              >
                <Text style={styles.avatarEmoji}>{pessoa.foto}</Text>
                <View style={styles.listItemInfo}>
                  <Text style={[styles.listItemName, { color: theme.text }]}>
                    {pessoa.nome}
                  </Text>
                  <Text style={[styles.listItemDetail, { color: theme.textSecondary }]}>
                    {pessoa.anos} {pessoa.anos === 1 ? 'ano' : 'anos'} de estúdio 🏆
                  </Text>
                </View>
              </View>
            ))
          ) : (
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              Nenhum aniversário de matrícula hoje
            </Text>
          )}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Footer Navigation */}
      <View style={[styles.footer, { backgroundColor: isDarkMode ? colors.light.card : colors.dark.background }]}>
        <TouchableOpacity
          style={styles.footerButton}
          activeOpacity={0.7}
          onPress={() => console.log('Ir para Home')}
        >
          <Text style={[styles.footerIcon, { color: isDarkMode ? colors.light.text : colors.dark.text }]}>
            🏠
          </Text>
          <Text style={[styles.footerLabel, { color: isDarkMode ? colors.light.text : colors.dark.text }]}>
            Home
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.footerButton}
          activeOpacity={0.7}
          onPress={() => navigation.navigate('AgendaInstrutoras')}
        >
          <Text style={[styles.footerIcon, { color: isDarkMode ? colors.light.text : colors.dark.text }]}>
            📅
          </Text>
          <Text style={[styles.footerLabel, { color: isDarkMode ? colors.light.text : colors.dark.text }]}>
            Agenda
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.footerButton}
          activeOpacity={0.7}
          onPress={() => console.log('Ir para Clientes')}
        >
          <Text style={[styles.footerIcon, { color: isDarkMode ? colors.light.text : colors.dark.text }]}>
            👥
          </Text>
          <Text style={[styles.footerLabel, { color: isDarkMode ? colors.light.text : colors.dark.text }]}>
            Clientes
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.footerButton}
          activeOpacity={0.7}
          onPress={() => console.log('Ir para Aulas Dadas')}
        >
          <Text style={[styles.footerIcon, { color: isDarkMode ? colors.light.text : colors.dark.text }]}>
            ✅
          </Text>
          <Text style={[styles.footerLabel, { color: isDarkMode ? colors.light.text : colors.dark.text }]}>
            Aulas
          </Text>
        </TouchableOpacity>
      </View>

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

  card: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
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

  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
  },

  statItem: {
    alignItems: 'center',
    flex: 1,
  },

  statNumber: {
    fontSize: 32,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  statLabel: {
    fontSize: 13,
    fontWeight: '600',
  },

  divider: {
    width: 1,
    height: 40,
  },

  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },

  avatarEmoji: {
    fontSize: 40,
    marginRight: 12,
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

  floatingButton: {
    position: 'absolute',
    right: 24,
    bottom: 24,
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },

  floatingButtonText: {
    fontSize: 28,
    color: '#fff',
  },

  footer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 1,
    paddingBottom: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 8,
  },

  footerButton: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingVertical: 8,
  },

  footerIcon: {
    fontSize: 24,
    marginBottom: 12,

  },

  footerLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
});