import React, { createContext, useState, useContext, useEffect, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const ThemeContext = createContext();

export const colors = {
  dark: {
    // Tema escuro "mova": roxo neon + vidro (as telas envolvem em AuthBackground).
    background: '#0d0616',
    card: 'rgba(255,255,255,0.07)',
    text: '#ffffff',
    textSecondary: '#a8a8a8',
    primary: '#8b3dff',
    border: 'rgba(168,85,247,0.30)',
    accent: '#ff9500',
  },
  light: {
    background: '#f5f5f5',
    card: '#ffffff',
    text: '#1c1c1e',
    textSecondary: '#6c6c70',
    primary: '#00c853',
    border: '#e5e5ea',
    accent: '#ff9500',
  },
};

export function ThemeProvider({ children }) {
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  // White-label: cor primária do estudio (se houver). Lê do AsyncStorage;
  // atualizada quando o Splash/Login salva.
  const [estudioCor, setEstudioCor] = useState(null);

  // Carregar tema salvo ao iniciar
  useEffect(() => {
    loadTheme();
  }, []);

  const loadTheme = async () => {
    try {
      const savedTheme = await AsyncStorage.getItem('@theme');
      if (savedTheme !== null) {
        setIsDarkMode(savedTheme === 'dark');
      }
      const savedCor = await AsyncStorage.getItem('@estudioCor');
      if (savedCor && /^#[0-9A-Fa-f]{6}$/.test(savedCor)) {
        setEstudioCor(savedCor);
      }
    } catch (error) {
      console.log('Erro ao carregar tema:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const toggleTheme = async () => {
    try {
      const newTheme = !isDarkMode;
      setIsDarkMode(newTheme);
      await AsyncStorage.setItem('@theme', newTheme ? 'dark' : 'light');
    } catch (error) {
      console.log('Erro ao salvar tema:', error);
    }
  };

  // `theme` base (do light/dark) com override da cor primária do estudio
  // (white-label). Tudo que tem `primary` no código vai usar essa cor.
  const theme = useMemo(() => {
    const base = isDarkMode ? colors.dark : colors.light;
    if (!estudioCor) return base;
    return { ...base, primary: estudioCor };
  }, [isDarkMode, estudioCor]);

  return (
    <ThemeContext.Provider
      value={{
        isDarkMode,
        toggleTheme,
        theme,
        colors,
        isLoading,
        estudioCor,
        setEstudioCor,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme deve ser usado dentro de um ThemeProvider');
  }
  return context;
}
