import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View, Image, Text, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export default function SplashScreen({ navigation }) {
  const [studioLogo, setStudioLogo] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkAuthAndLoadLogo();
  }, [navigation]);

  const checkAuthAndLoadLogo = async () => {
    try {
      // Busca o token e logo do estúdio
      const token = await AsyncStorage.getItem('@accessToken');
      const userId = await AsyncStorage.getItem('@userId');
      const logoUrl = await AsyncStorage.getItem('@estudioLogo');

      console.log('🔍 Verificando autenticação...');
      console.log('Token:', token ? 'Existe ✅' : 'Não existe ❌');
      console.log('UserID:', userId);
      console.log('Logo Estúdio:', logoUrl || 'Sem logo');

      // Se tiver logo do estúdio, guarda para exibir
      if (logoUrl) {
        setStudioLogo(logoUrl);
      }

      setLoading(false);

      // Aguarda 2 segundos para mostrar o splash
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Decide para onde navegar
      if (token && userId) {
        console.log('✅ Usuário autenticado! Indo para HomeScreen...');
        navigation.replace('HomeScreen');
      } else {
        console.log('📝 Sem credenciais salvas, indo para Register');
        navigation.replace('Register');
      }
    } catch (error) {
      console.error('❌ Erro ao verificar autenticação:', error);
      setLoading(false);
      
      // Aguarda e vai para Register em caso de erro
      await new Promise(resolve => setTimeout(resolve, 2000));
      navigation.replace('Register');
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      
      {/* Logo Principal */}
      {!loading && (
        <>
          {studioLogo ? (
            // Tem logo do estúdio - mostra ele grande
            <View style={styles.logoContainer}>
              <Image 
                source={{ uri: studioLogo }}
                style={styles.studioLogo}
                resizeMode="contain"
              />
              
              {/* Logo da empresa pequeno embaixo */}
              <Image 
                source={require('../assets/logo.png')} 
                style={styles.companyLogoSmall}
                resizeMode="contain"
              />
            </View>
          ) : (
            // Sem logo do estúdio - mostra logo da empresa grande
            <Image 
              source={require('../assets/logo.png')} 
              style={styles.logo}
              resizeMode="contain"
            />
          )}
        </>
      )}

      {/* Loading inicial */}
      {loading && (
        <ActivityIndicator size="large" color="#000" style={styles.loader} />
      )}

      <Text style={styles.version}>Versão 1.0.1</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Logo grande (quando não tem estúdio)
  logo: {
    width: 300,
    height: 300,
  },
  // Logo do estúdio (grande)
  studioLogo: {
    width: 280,
    height: 280,
    marginBottom: 30,
  },
  // Logo da empresa pequeno (quando tem estúdio)
  companyLogoSmall: {
    width: 80,
    height: 80,
    
  },
  loader: {
    marginTop: 20,
  },
  version: {
    position: 'absolute',
    bottom: 50,
    fontSize: 12,
    color: '#999999',
  },
});