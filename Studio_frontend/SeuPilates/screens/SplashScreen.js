import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View, Image, Text } from 'react-native';

export default function SplashScreen({ navigation }) {
  useEffect(() => {
    // Aguarda 3 segundos e depois navega para a tela de Cadastro
    const timer = setTimeout(() => {
      navigation.replace('Register');
    }, 3000);

    return () => clearTimeout(timer);
  }, [navigation]);

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      
      <Image 
        source={require('../assets/logo.png')} 
        style={styles.logo}
        resizeMode="contain"
      />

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
  logo: {
    width: 300,
    height: 300,
  },
  version: {
    position: 'absolute',
    bottom: 50,
    fontSize: 12,
    color: '#999999',
  },
});