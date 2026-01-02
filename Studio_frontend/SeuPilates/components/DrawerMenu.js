import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Animated,
  Dimensions,
  TouchableWithoutFeedback,
  Image,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const { width, height } = Dimensions.get('window');
const DRAWER_WIDTH = width * 0.75;

export default function DrawerMenu({ isVisible, onClose, isDarkMode, onToggleTheme }) {
  const slideAnim = useRef(new Animated.Value(DRAWER_WIDTH)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  
  const [userData, setUserData] = useState({
    nome: 'Usuário',
    email: 'usuario@email.com',
    foto: '',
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
      
      const tipo = userTipo[1];
      const isEstudio = tipo === 'estudio';
      
      setUserData({
        nome: isEstudio ? (estudioNome[1] || 'Estúdio') : (nome[1] || 'Usuário'),
        email: email[1] || 'usuario@email.com',
        foto: isEstudio ? (estudioLogo[1] || '') : (foto[1] || ''),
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
      primary: '#00c853',
      border: '#5a5a5c',
    },
    light: {
      background: '#f5f5f5',
      card: '#ffffff',
      text: '#1c1c1e',
      textSecondary: '#6c6c70',
      primary: '#00c853',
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

  const menuItems = [
    { id: 1, nome: 'Minha Agenda', icon: '📅', screen: 'MinhaAgenda' },
    { id: 2, nome: 'Gestão de Agendas', icon: '📊', screen: 'GestaoAgendas' },
    { id: 3, nome: 'Agenda Geral', icon: '🗓️', screen: 'AgendaGeral' },
    { id: 4, nome: 'Horários', icon: '⏰', screen: 'Horarios' },
    { id: 5, nome: 'Configurações', icon: '⚙️', screen: 'Configuracoes' },
    { id: 6, nome: 'Sobre', icon: 'ℹ️', screen: 'Sobre' },
    { id: 7, nome: 'Ajuda', icon: '❓', screen: 'Ajuda' },
  ];

  const handleMenuPress = (screen) => {
    console.log(`Navegar para ${screen}`);
    onClose();
    // navigation.navigate(screen);
  };

  const handleLogout = async () => {
    try {
      // Limpar todos os dados do AsyncStorage, exceto o tema
      const savedTheme = await AsyncStorage.getItem('@theme');
      await AsyncStorage.clear();
      if (savedTheme) {
        await AsyncStorage.setItem('@theme', savedTheme);
      }
      console.log('Logout realizado');
      onClose();
      // navigation.navigate('Login');
    } catch (error) {
      console.log('Erro ao fazer logout:', error);
    }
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
          },
        ]}
      >
        {/* Header com foto de perfil */}
        <View style={[styles.header, { borderBottomColor: drawerTheme.border }]}>
          <View style={styles.profileContainer}>
            {userData.foto ? (
              <Image
                source={{ uri: userData.foto }}
                style={styles.avatarImage}
                onError={() => setUserData({ ...userData, foto: '' })}
              />
            ) : (
              <View style={[styles.avatarCircle, { backgroundColor: drawerTheme.primary }]}>
                <Text style={styles.avatarText}>
                  {userData.nome ? userData.nome.charAt(0).toUpperCase() : '👤'}
                </Text>
              </View>
            )}
            <View style={styles.profileInfo}>
              <Text style={[styles.profileName, { color: drawerTheme.text }]}>
                {userData.nome}
              </Text>
              <Text style={[styles.profileEmail, { color: drawerTheme.textSecondary }]}>
                {userData.email}
              </Text>
            </View>
          </View>
        </View>

        {/* Menu Items */}
        <View style={styles.menuContainer}>
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.id}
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
            <View style={[styles.toggleContainer, { backgroundColor: drawerTheme.card }]}>
              <View
                style={[
                  styles.toggleCircle,
                  {
                    backgroundColor: isDarkMode ? drawerTheme.primary : drawerTheme.textSecondary,
                    alignSelf: isDarkMode ? 'flex-end' : 'flex-start',
                  },
                ]}
              />
            </View>
          </TouchableOpacity>

          {/* Separador */}
          <View style={[styles.separator, { backgroundColor: drawerTheme.border }]} />

          {/* Sair */}
          <TouchableOpacity
            style={styles.menuItem}
            onPress={handleLogout}
            activeOpacity={0.7}
          >
            <View style={styles.menuItemLeft}>
              <View
                style={[
                  styles.iconContainer,
                  { backgroundColor: '#ff453a20' },
                ]}
              >
                <Text style={styles.menuIcon}>🚪</Text>
              </View>
              <Text style={[styles.menuText, { color: '#ff453a' }]}>
                Sair
              </Text>
            </View>
            <Text style={[styles.chevron, { color: '#ff453a' }]}>
              ›
            </Text>
          </TouchableOpacity>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: drawerTheme.textSecondary }]}>
            Studio Manager v1.0
          </Text>
          <Text style={[styles.footerText, { color: drawerTheme.textSecondary }]}>
            © 2024 - Todos os direitos reservados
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
    elevation: 10,
  },

  header: {
    paddingTop: 60,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
  },

  profileContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  avatarCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarImage: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },

  avatarText: {
    fontSize: 32,
  },

  profileInfo: {
    marginLeft: 12,
    flex: 1,
  },

  profileName: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },

  profileEmail: {
    fontSize: 13,
  },

  menuContainer: {
    flex: 1,
    paddingTop: 8,
  },

  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 0.5,
  },

  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },

  iconContainer: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  menuIcon: {
    fontSize: 20,
  },

  menuText: {
    fontSize: 16,
    fontWeight: '500',
  },

  chevron: {
    fontSize: 28,
    fontWeight: '300',
  },

  separator: {
    height: 8,
    marginVertical: 4,
  },

  toggleContainer: {
    width: 48,
    height: 28,
    borderRadius: 14,
    padding: 2,
    justifyContent: 'center',
  },

  toggleCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },

  footer: {
    padding: 20,
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
  },

  footerText: {
    fontSize: 11,
    marginBottom: 4,
  },
});