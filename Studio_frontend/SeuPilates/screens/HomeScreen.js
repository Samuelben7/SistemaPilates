import React, { useState, useCallback, useEffect } from 'react';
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import DrawerMenu from '../components/DrawerMenu';
import BottomTabBar from '../components/BottomTabBar';
import AtendimentosCard from '../components/Home/AtendimentosCard';
import AniversariantesCard from '../components/Home/AniversariantesCard';
import { useTheme } from '../contexts/ThemeContext';
import { syncService } from '../services/database';
import { syncPushToken } from '../services/notifications';
import AuthBackground from '../components/glass/AuthBackground';
import { BRAND } from '../components/glass/palette';

const { width } = Dimensions.get('window');

export default function HomeScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [userTipo, setUserTipo] = useState('');
  const [podeMatricular, setPodeMatricular] = useState(false);

  // Registra o push token (no-op no Expo Go; ativa no dev build EAS).
  useEffect(() => {
    syncPushToken();
    (async () => {
      const kv = await AsyncStorage.multiGet(['@userTipo', '@podeMatricular']);
      const map = Object.fromEntries(kv);
      setUserTipo(map['@userTipo'] || '');
      setPodeMatricular(map['@podeMatricular'] === 'true');
    })();
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      console.log('🔄 Sincronizando dados do Home...');
      const user = JSON.parse(await AsyncStorage.getItem('@user'));

      if (user?.tipo === 'estudio') {
        // Sincronizar todos os dados do estúdio
        await syncService.syncEstudioData();
        console.log('✅ Dados do estúdio sincronizados');
      } else if (user?.tipo === 'instrutora') {
        // Sincronizar dados da instrutora
        await syncService.syncInstrutoraData(user.user_id);
        console.log('✅ Dados da instrutora sincronizados');
      } else if (user?.tipo === 'aluno') {
        // Sincronizar dados do aluno
        await syncService.syncAlunoData(user.user_id);
        console.log('✅ Dados do aluno sincronizados');
      }

      // Incrementar trigger para forçar recarregamento dos componentes filhos
      setRefreshTrigger(prev => prev + 1);
    } catch (error) {
      console.error('❌ Erro ao sincronizar:', error);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const allMenuItems = [
    { id: 1, nome: 'Minha Agenda', icon: '📅', cor: '#007AFF', screen: 'AgendaInstrutoras' },
    { id: 2, nome: 'Gestão de Agendas', icon: '📊', cor: '#5856D6', screen: 'ListarInstrutorasScreen' },
    { id: 3, nome: 'Nova Matrícula', icon: '📝', cor: '#FF9500', screen: 'MatricularAlunoScreen' },
    { id: 4, nome: 'Matrículas', icon: '📋', cor: '#FF2D55', screen: 'MatriculasScreen' },
    { id: 5, nome: 'Novo Cliente', icon: '➕', cor: '#00C7BE', screen: 'AdicionarAlunoScreen' },
    { id: 6, nome: 'Meu Estúdio', icon: '🏢', cor: '#32ADE6', screen: 'ScheduleManagementScreen' },
    { id: 7, nome: 'Planos', icon: '💳', cor: '#FFD60A', screen: 'ListarPlanosScreen' },
    { id: 8, nome: 'Financeiro', icon: '💰', cor: '#34C759', screen: 'FinanceiroScreen' },
    { id: 9, nome: 'Adicionar Instrutora', icon: '👩‍🏫', cor: '#AF52DE', screen: 'AdicionarInstrutoraScreen' },
    { id: 10, nome: 'Evoluções', icon: '📋', cor: '#5AC8FA', screen: 'EvolucaoScreen' },
    { id: 11, nome: 'Reposições', icon: '🔁', cor: '#FF375F', screen: 'ReposicaoEstudioScreen' },
    { id: 12, nome: 'Substituições', icon: '🔄', cor: '#5E5CE6', screen: 'SubstituicaoScreen' },
    { id: 13, nome: 'Meus Pagamentos', icon: '💵', cor: '#34C759', screen: 'MeusPagamentosScreen', instructorOnly: true },
    { id: 14, nome: 'Salas', icon: '🚪', cor: '#32ADE6', screen: 'SalasScreen', ownerOnly: true },
    { id: 15, nome: 'Histórico', icon: '📚', cor: '#5856D6', screen: 'HistoricoAlunosScreen', ownerOnly: true },
  ];

  // RBAC: filtra ações rápidas por papel do usuário
  const isOwner = userTipo === 'estudio';
  const isInstrutora = userTipo === 'instrutora';
  const isAluno = userTipo === 'aluno';
  const ownerOnlyScreens = new Set(['FinanceiroScreen', 'AdicionarInstrutoraScreen', 'ReposicaoEstudioScreen']);
  const matriculaScreens = new Set(['MatricularAlunoScreen', 'AdicionarAlunoScreen', 'MatriculasScreen']);
  const menuItems = (isAluno
    ? [{ id: 1, nome: 'Meu Painel', icon: '🏠', cor: '#007AFF', screen: 'AlunoPainelScreen' }]
    : allMenuItems.filter((item) => {
        // Meus Pagamentos é exclusivo da instrutora; a dona usa o Financeiro.
        if (item.instructorOnly && !isInstrutora) return false;
        if (isOwner) return true;
        // instrutora: sem financeiro/add-instrutora; matrícula só se liberada pela dona
        if (ownerOnlyScreens.has(item.screen) || item.ownerOnly) return false;
        if (matriculaScreens.has(item.screen)) return podeMatricular;
        return true;
      })).map((item) => {
        if (!isInstrutora) return item;
        if (item.screen === 'ListarInstrutorasScreen') {
          return { ...item, nome: 'Meus Horários' };
        }
        if (item.screen === 'ScheduleManagementScreen') {
          return { ...item, nome: 'Horários de Funcionamento' };
        }
        if (item.screen === 'ListarPlanosScreen') {
          return { ...item, nome: 'Planos e valores' };
        }
        return item;
      });

  // Vidro roxo só no tema escuro; no claro mantém o visual original.
  const glass = isDarkMode;
  const accent = isDarkMode ? BRAND.glow : theme.primary;
  const headerBg = glass ? 'rgba(255,255,255,0.06)' : theme.card;
  const cardBg = glass ? 'rgba(255,255,255,0.07)' : theme.card;
  const cardBorder = glass
    ? { borderWidth: 1, borderColor: 'rgba(168,85,247,0.28)' }
    : null;

  const content = (
    <>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      {/* Header */}
      <View style={[styles.header, { backgroundColor: headerBg }, cardBorder]}>
        <TouchableOpacity
          style={[
            styles.menuButton,
            { backgroundColor: isDarkMode ? accent : theme.background },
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
            colors={[accent]}
            tintColor={accent}
          />
        }
      >
        {/* Grid de Ícones */}
        <View style={styles.gridContainer}>
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.id}
              style={[styles.menuItem, { backgroundColor: cardBg }, cardBorder]}
              onPress={() => {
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
    </>
  );

  // No escuro, envolve tudo na aurora de vidro; no claro, fundo sólido original.
  return glass ? (
    <AuthBackground>{content}</AuthBackground>
  ) : (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {content}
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
    elevation: 0,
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
    elevation: 0,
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