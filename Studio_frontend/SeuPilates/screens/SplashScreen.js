import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View, Image, Text, ActivityIndicator } from 'react-native';
import { BlurView } from 'expo-blur';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { syncPushToken } from '../services/notifications';

const MOVA_PURPLE = '#8b3dff';

export default function SplashScreen({ navigation }) {
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkAuthAndLoadLogo();
  }, [navigation]);

  const checkAuthAndLoadLogo = async () => {
    try {
      const token = await AsyncStorage.getItem('@accessToken');
      const userId = await AsyncStorage.getItem('@userId');

      setLoading(false);
      await new Promise((resolve) => setTimeout(resolve, 1800));

      if (token && userId) {
        await syncPushToken({ force: true });
        const tipo = await AsyncStorage.getItem('@userTipo');
        if (tipo === 'admin') {
          navigation.replace('AdminHomeScreen');
        } else {
          navigation.replace('HomeScreen');
        }
      } else {
        navigation.replace('Register');
      }
    } catch (error) {
      console.error('❌ Erro ao verificar autenticação:', error);
      setLoading(false);
      await new Promise((resolve) => setTimeout(resolve, 1800));
      navigation.replace('Register');
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      <View
        style={[
          styles.orb,
          {
            backgroundColor: MOVA_PURPLE,
            shadowColor: MOVA_PURPLE,
            shadowOpacity: 0.85,
            shadowRadius: 30,
            shadowOffset: { width: 0, height: 0 },
          },
        ]}
      />
      <BlurView
        intensity={90}
        tint="dark"
        experimentalBlurMethod="dimezisBlurView"
        style={StyleSheet.absoluteFill}
      />

      {!loading && (
        <View style={styles.brand}>
          <Image
            source={require('../assets/logo.png')}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text style={styles.brandName}>Mova</Text>
        </View>
      )}

      {loading && (
        <ActivityIndicator
          size="large"
          color={MOVA_PURPLE}
          style={styles.loader}
        />
      )}

      <Text style={styles.version}>Versão 1.0.1</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d0616',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orb: {
    position: 'absolute',
    width: 420,
    height: 420,
    borderRadius: 9999,
    opacity: 0.45,
    alignSelf: 'center',
  },
  brand: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 240,
    height: 160,
  },
  brandName: {
    color: '#ffffff',
    fontSize: 30,
    fontWeight: '800',
    marginTop: 8,
    letterSpacing: 0.4,
  },
  loader: {
    marginTop: 20,
  },
  version: {
    position: 'absolute',
    bottom: 50,
    fontSize: 12,
    color: 'rgba(255,255,255,0.5)',
  },
});
