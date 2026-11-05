import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Animated,
  Dimensions,
  TouchableWithoutFeedback,
  Alert,
  Linking,
  ScrollView,
  Platform,
  StatusBar,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import databaseService from '../services/database/DatabaseService';
import Avatar from './Avatar';
const { width } = Dimensions.get('window');
const DRAWER_WIDTH = width * 0.78;

export default function DrawerMenu({ isVisible, onClose, isDarkMode, onToggleTheme }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const slideAnim = useRef(new Animated.Value(DRAWER_WIDTH)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  const [userData, setUserData] = useState({
    nome: 'Usuário',
    email: 'usuario@email.com',
    foto: '',
    tipo: '',
  });

  // Carregar dados do usuário do AsyncStorage
  useEffect(() => {
    if (isVisible) {
      loadUserData();
    }
  }, [isVisible]);

  const loadUserData = async () => {
    try {
      const [nome, email, foto, userTipo, estudioNome, estudioLogo] = await AsyncStorage.multiGet([
        '@userName',
        '@userEmail',
        '@userPhoto',
        '@userTipo',
        '@estudioNome',
        '@estudioLogo',
      ]);

      const tipo = userTipo[1] || '';
      const isEstudio = tipo === 'estudio';

      setUserData({
        nome: isEstudio ? (estudioNome[1] || 'Estúdio') : (nome[1] || 'Usuário'),
        email: email[1] || 'usuario@email.com',
        foto: isEstudio ? (estudioLogo[1] || '') : (foto[1] || ''),
        tipo: tipo,
      });
    } catch (error) {
      console.log('Erro ao carregar dados do usuário:', error);
    }
  };

  const colors = {
    dark: {
      background: '#2c2c2e',
      card: '#3a3a3c',
      text: '#ffffff',
      textSecondary: '#a8a8a8',
      primary: '#8b3dff', // roxo "mova" (antes era verde legado)
      border: '#5a5a5c',
    },
    light: {
      background: '#f5f5f5',
      card: '#ffffff',
      text: '#1c1c1e',
      textSecondary: '#6c6c70',
      primary: '#8b3dff',
      border: '#e5e5ea',
    },
  };

  // A cortina usa o tema INVERSO
  const drawerTheme = isDarkMode ? colors.light : colors.dark;

  useEffect(() => {
    if (isVisible) {
      // Abrir
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      // Fechar
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: DRAWER_WIDTH,
          duration: 250,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0,
          duration: 250,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [isVisible]);

  // Menu items baseado no tipo de usuário (RBAC)
  const getMenuItems = () => {
    const tipo = userData.tipo;

    // 🎓 Aluno: painel próprio (contrato + aulas), perfil e ajuda. Sem gestão.
    if (tipo === 'aluno') {
      return [
        { id: 1, nome: 'Meu Painel', icon: '🏠', screen: 'AlunoPainelScreen' },
        { id: 2, nome: 'Meu Perfil', icon: '👤', screen: 'EditProfileScreen' },
        { id: 8, nome: 'Ajuda / Suporte', icon: '❓', screen: '__SUPORTE__' },
      ];
    }

    // 🎀 Instrutora: perfil + agenda.
    // 🏢 Dona (estudio): só logo (perfil removido — não tem foto de perfil).
    const items = tipo === 'instrutora'
      ? [
          { id: 1, nome: 'Meu Perfil', icon: '👤', screen: 'EditProfileScreen' },
          { id: 2, nome: 'Minha Agenda', icon: '📅', screen: 'AgendaInstrutoras' },
          { id: 11, nome: 'Meus Pagamentos', icon: '💵', screen: 'MeusPagamentosScreen' },
        ]
      : [
          { id: 2, nome: 'Minha Agenda', icon: '📅', screen: 'AgendaInstrutoras' },
        ];

    // 👩‍🏫 Dona e instrutora enxergam Alunos, Instrutoras e Evoluções
    items.push(
      { id: 3, nome: 'Alunos', icon: '👥', screen: 'ListarAlunosScreen' },
      { id: 4, nome: 'Instrutoras', icon: '👩‍🏫', screen: 'ListarInstrutorasScreen' },
      { id: 9, nome: 'Evoluções', icon: '📋', screen: 'EvolucaoScreen' },
    );

    // 💰 Só a DONA vê Financeiro, Meu Estúdio e Configurações
    if (tipo === 'estudio') {
      items.push(
        { id: 5, nome: 'Meu Estúdio', icon: '🏢', screen: 'SetupScreen' },
        { id: 6, nome: 'Financeiro', icon: '💰', screen: 'FinanceiroScreen' },
        { id: 7, nome: 'Configurações', icon: '⚙️', screen: 'ConfiguracoesScreen' },
        { id: 8, nome: 'Gestão financeira', icon: '🧾', screen: 'EstudioFinanceScreen' },
        { id: 12, nome: 'Salas', icon: '🚪', screen: 'SalasScreen' },
        { id: 13, nome: 'Histórico de alunos', icon: '📚', screen: 'HistoricoAlunosScreen' },
      );
    }

    items.push({ id: 10, nome: 'Ajuda / Suporte', icon: '❓', screen: '__SUPORTE__' });
    return items;
  };

  const menuItems = getMenuItems();

  const handleMenuPress = (screen) => {
    onClose();

    // Suporte centralizado no WhatsApp da mova: mesmo item para aluno,
    // instrutora e dona de estúdio.
    if (screen === '__SUPORTE__') {
      const url = 'https://wa.me/5575992057013?text=' + encodeURIComponent('Olá! Preciso de ajuda com o Mova.');
      Linking.openURL(url).catch(() => {
        Alert.alert('Suporte', 'Não foi possível abrir o WhatsApp. Contato: (75) 99205-7013');
      });
      return;
    }
    
    // Verifica se a tela existe antes de navegar
    try {
      setTimeout(() => {
        navigation.navigate(screen);
      }, 300);
    } catch (error) {
      console.log(`❌ Tela ${screen} não encontrada:`, error);
      Alert.alert('Aviso', `A tela ${screen} ainda não foi implementada`);
    }
  };

  const handleLogout = async () => {
    Alert.alert(
      'Confirmar Saída',
      'Deseja realmente sair da sua conta?',
      [
        {
          text: 'Cancelar',
          style: 'cancel',
        },
        {
          text: 'Sair',
          style: 'destructive',
          onPress: async () => {
            try {
              // Limpar todos os dados do AsyncStorage, exceto o tema
              const savedTheme = await AsyncStorage.getItem('@theme');
              await AsyncStorage.clear();
              if (savedTheme) {
                await AsyncStorage.setItem('@theme', savedTheme);
              }

              // Limpa o cache de imagem no dispositivo (fotos de perfil / logo).
              // Assim, ao logar de novo, tudo é rebaixado fresco e nunca fica
              // inconsistente (ex.: aluno trocou a foto na mesma URL).
              try {
                await Promise.all([
                  Image.clearDiskCache(),
                  Image.clearMemoryCache(),
                ]);
              } catch (e) {
                console.log('Falha ao limpar cache de imagem (ignorado):', e);
              }

              console.log('✅ Logout realizado com sucesso');
              onClose();
              
              // Navega para Splash que vai redirecionar para Login/Register
              setTimeout(() => {
                navigation.reset({
                  index: 0,
                  routes: [{ name: 'Splash' }],
                });
              }, 300);
            } catch (error) {
              console.log('❌ Erro ao fazer logout:', error);
              Alert.alert('Erro', 'Não foi possível fazer logout');
            }
          },
        },
      ]
    );
  };

  if (!isVisible) return null;

  return (
    <View style={styles.container}>
      {/* Overlay escuro */}
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View
          style={[
            styles.overlay,
            {
              opacity: opacityAnim,
            },
          ]}
        />
      </TouchableWithoutFeedback>

      {/* Drawer */}
      <Animated.View
        style={[
          styles.drawer,
          {
            backgroundColor: drawerTheme.background,
            transform: [{ translateX: slideAnim }],
            paddingTop: insets.top || 20,
            paddingBottom: insets.bottom || 20,
          },
        ]}
      >
        {/* Header com foto de perfil */}
        <View style={[styles.header, { borderBottomColor: drawerTheme.border }]}>
          <TouchableOpacity
            style={styles.profileContainer}
            onPress={() => {
              // 🏢 Estúdio (dona) NÃO vai para o perfil — só o logo (sem ação).
              // Usuários sem ser estúdio (instrutora/aluno) acessam o perfil.
              if (userData.tipo === 'estudio') return;
              handleMenuPress('EditProfileScreen');
            }}
            activeOpacity={userData.tipo === 'estudio' ? 1 : 0.7}
          >
            <Avatar foto={userData.foto} nome={userData.nome} size={50} color={drawerTheme.primary} />
            <View style={styles.profileInfo}>
              <Text style={[styles.profileName, { color: drawerTheme.text }]} numberOfLines={1}>
                {userData.nome}
              </Text>
              <Text style={[styles.profileEmail, { color: drawerTheme.textSecondary }]} numberOfLines={1}>
                {userData.email}
              </Text>
              {userData.tipo && (
                <View style={[styles.tipoBadge, { backgroundColor: drawerTheme.primary + '30' }]}>
                  <Text style={[styles.tipoText, { color: drawerTheme.primary }]}>
                    {userData.tipo.charAt(0).toUpperCase() + userData.tipo.slice(1)}
                  </Text>
                </View>
              )}
            </View>
          </TouchableOpacity>
        </View>

        {/* Menu Items com ScrollView */}
        <ScrollView
          style={styles.menuContainer}
          contentContainerStyle={styles.menuContent}
          showsVerticalScrollIndicator={false}
        >
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.screen}
              style={[
                styles.menuItem,
                { borderBottomColor: drawerTheme.border },
              ]}
              onPress={() => handleMenuPress(item.screen)}
              activeOpacity={0.7}
            >
              <View style={styles.menuItemLeft}>
                <View
                  style={[
                    styles.iconContainer,
                    { backgroundColor: drawerTheme.card },
                  ]}
                >
                  <Text style={styles.menuIcon}>{item.icon}</Text>
                </View>
                <Text style={[styles.menuText, { color: drawerTheme.text }]}>
                  {item.nome}
                </Text>
              </View>
              <Text style={[styles.chevron, { color: drawerTheme.textSecondary }]}>
                ›
              </Text>
            </TouchableOpacity>
          ))}

          {/* Separador */}
          <View style={[styles.separator, { backgroundColor: drawerTheme.border }]} />

          {/* Toggle Tema */}
          <TouchableOpacity
            style={[
              styles.menuItem,
              { borderBottomColor: drawerTheme.border },
            ]}
            onPress={onToggleTheme}
            activeOpacity={0.7}
          >
            <View style={styles.menuItemLeft}>
              <View
                style={[
                  styles.iconContainer,
                  { backgroundColor: drawerTheme.card },
                ]}
              >
                <Text style={styles.menuIcon}>{isDarkMode ? '☀️' : '🌙'}</Text>
              </View>
              <Text style={[styles.menuText, { color: drawerTheme.text }]}>
                {isDarkMode ? 'Modo Claro' : 'Modo Escuro'}
              </Text>
            </View>
            <View
              style={[
                styles.toggleContainer,
                { backgroundColor: isDarkMode ? drawerTheme.primary + '55' : drawerTheme.border },
              ]}
            >
              <View
                style={[
                  styles.toggleCircle,
                  {
                    backgroundColor: isDarkMode ? drawerTheme.primary : '#ffffff',
                    alignSelf: isDarkMode ? 'flex-end' : 'flex-start',
                  },
                ]}
              />
            </View>
          </TouchableOpacity>
        </ScrollView>

        {/* Footer fixo com Sair */}
        <View style={[styles.footer, { borderTopColor: drawerTheme.border }]}>
          {/* Botão Sair */}
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={handleLogout}
            activeOpacity={0.7}
          >
            <View
              style={[
                styles.iconContainer,
                { backgroundColor: '#ff453a20' },
              ]}
            >
              <Text style={styles.menuIcon}>🚪</Text>
            </View>
            <Text style={[styles.menuText, { color: '#ff453a' }]}>
              Sair da Conta
            </Text>
          </TouchableOpacity>

          {/* Versão */}
          <Text style={[styles.footerText, { color: drawerTheme.textSecondary }]}>
            Studio Manager v1.0
          </Text>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
  },

  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },

  drawer: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: DRAWER_WIDTH,
    shadowColor: '#000',
    shadowOffset: { width: -2, height: 0 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 0,
  },

  header: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },

  profileContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  avatarCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarImage: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },

  avatarText: {
    fontSize: 24,
    color: '#fff',
    fontWeight: 'bold',
  },

  profileInfo: {
    marginLeft: 12,
    flex: 1,
  },

  profileName: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 2,
  },

  profileEmail: {
    fontSize: 12,
    marginBottom: 6,
  },

  tipoBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },

  tipoText: {
    fontSize: 10,
    fontWeight: '600',
  },

  menuContainer: {
    flex: 1,
  },

  menuContent: {
    paddingTop: 8,
    paddingBottom: 16,
  },

  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 0.5,
  },

  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },

  iconContainer: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  menuIcon: {
    fontSize: 18,
  },

  menuText: {
    fontSize: 15,
    fontWeight: '500',
  },

  chevron: {
    fontSize: 24,
    fontWeight: '300',
  },

  separator: {
    height: 6,
    marginVertical: 4,
  },

  toggleContainer: {
    width: 44,
    height: 26,
    borderRadius: 13,
    padding: 2,
    justifyContent: 'center',
  },

  toggleCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },

  footer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },

  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    marginBottom: 8,
  },

  footerText: {
    fontSize: 10,
    textAlign: 'center',
  },
});
