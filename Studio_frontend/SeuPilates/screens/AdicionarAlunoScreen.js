import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';

export default function AdicionarAlunoScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [focusedInput, setFocusedInput] = useState(null);

  // Formatar CPF: 000.000.000-00
  const formatCPF = (text) => {
    const cleaned = text.replace(/\D/g, '');
    const limited = cleaned.slice(0, 11);
    
    if (limited.length <= 3) return limited;
    if (limited.length <= 6) return `${limited.slice(0, 3)}.${limited.slice(3)}`;
    if (limited.length <= 9) return `${limited.slice(0, 3)}.${limited.slice(3, 6)}.${limited.slice(6)}`;
    return `${limited.slice(0, 3)}.${limited.slice(3, 6)}.${limited.slice(6, 9)}-${limited.slice(9)}`;
  };

  const handleCPFChange = (text) => {
    setCpfCnpj(formatCPF(text));
  };

  const handleAddAluno = async () => {
    // Validações
    if (!firstName || !lastName || !email || !cpfCnpj || !password || !confirmPassword) {
      Alert.alert('Erro', 'Preencha todos os campos');
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert('Erro', 'As senhas não coincidem');
      return;
    }

    if (password.length < 6) {
      Alert.alert('Erro', 'Senha mínima de 6 caracteres');
      return;
    }

    // Remover formatação do CPF para enviar apenas números
    const cpfLimpo = cpfCnpj.replace(/\D/g, '');

    if (cpfLimpo.length !== 11) {
      Alert.alert('Erro', 'CPF inválido');
      return;
    }

    setLoading(true);

    try {
      const token = await AsyncStorage.getItem('@accessToken');

      const response = await fetch('http://192.168.1.114:8000/api/alunos/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.toLowerCase().trim(),
          cpf_cnpj: cpfLimpo,
          password: password,
          tipo: 'aluno',
        }),
      });

      const data = await response.json();
      
      console.log('📦 Resposta da API:', JSON.stringify(data, null, 2));
      console.log('📊 Status:', response.status);

      if (response.ok) {
        Alert.alert(
          'Sucesso! 🎉',
          'Aluno cadastrado com sucesso',
          [
            {
              text: 'OK',
              onPress: () => {
                // Limpar campos
                setFirstName('');
                setLastName('');
                setEmail('');
                setCpfCnpj('');
                setPassword('');
                setConfirmPassword('');
                // Navegar de volta ou para lista de alunos
                navigation.goBack();
              },
            },
          ]
        );
      } else {
        Alert.alert(
          'Erro',
          data.message || data.error || 'Erro ao cadastrar aluno'
        );
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão com o servidor');
      console.error('Erro ao adicionar aluno:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      {/* Header customizado */}
      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>
          Adicionar Aluno
        </Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Ícone e descrição */}
        <View style={styles.iconContainer}>
          <View style={[styles.iconCircle, { backgroundColor: theme.primary + '20' }]}>
            <Text style={styles.iconText}>🧘‍♀️</Text>
          </View>
          <Text style={[styles.description, { color: theme.textSecondary }]}>
            Cadastre um novo aluno para o estúdio
          </Text>
        </View>

        {/* Formulário */}
        <View style={styles.formSpacing}>
          {/* Nome */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Nome
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'firstName' ? theme.primary : theme.border,
                },
              ]}
              placeholder="Nome do aluno"
              placeholderTextColor={theme.textSecondary}
              value={firstName}
              onChangeText={setFirstName}
              onFocus={() => setFocusedInput('firstName')}
              onBlur={() => setFocusedInput(null)}
              autoCapitalize="words"
            />
          </View>

          {/* Sobrenome */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Sobrenome
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'lastName' ? theme.primary : theme.border,
                },
              ]}
              placeholder="Sobrenome do aluno"
              placeholderTextColor={theme.textSecondary}
              value={lastName}
              onChangeText={setLastName}
              onFocus={() => setFocusedInput('lastName')}
              onBlur={() => setFocusedInput(null)}
              autoCapitalize="words"
            />
          </View>

          {/* Email */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Email
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'email' ? theme.primary : theme.border,
                },
              ]}
              placeholder="aluno@email.com"
              placeholderTextColor={theme.textSecondary}
              value={email}
              onChangeText={setEmail}
              onFocus={() => setFocusedInput('email')}
              onBlur={() => setFocusedInput(null)}
              autoCapitalize="none"
              keyboardType="email-address"
            />
          </View>

          {/* CPF */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              CPF
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'cpf' ? theme.primary : theme.border,
                },
              ]}
              placeholder="000.000.000-00"
              placeholderTextColor={theme.textSecondary}
              value={cpfCnpj}
              onChangeText={handleCPFChange}
              onFocus={() => setFocusedInput('cpf')}
              onBlur={() => setFocusedInput(null)}
              keyboardType="numeric"
            />
          </View>

          {/* Senha */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Senha
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'password' ? theme.primary : theme.border,
                },
              ]}
              placeholder="Mínimo 6 caracteres"
              placeholderTextColor={theme.textSecondary}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              onFocus={() => setFocusedInput('password')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* Confirmar senha */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Confirmar senha
            </Text>
            <TextInput
              style={[
                styles.inputLine,
                {
                  color: theme.text,
                  borderBottomColor:
                    focusedInput === 'confirm' ? theme.primary : theme.border,
                },
              ]}
              placeholder="Digite novamente"
              placeholderTextColor={theme.textSecondary}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              onFocus={() => setFocusedInput('confirm')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* Botão */}
          <TouchableOpacity
            style={[styles.button, { backgroundColor: theme.primary }]}
            onPress={handleAddAluno}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Cadastrar Aluno</Text>
            )}
          </TouchableOpacity>

          {/* Botão Cancelar */}
          <TouchableOpacity
            style={[styles.cancelButton, { borderColor: theme.border }]}
            onPress={() => navigation.goBack()}
          >
            <Text style={[styles.cancelButtonText, { color: theme.textSecondary }]}>
              Cancelar
            </Text>
          </TouchableOpacity>
        </View>

        {/* Dark mode toggle */}
        <TouchableOpacity
          style={styles.themeToggle}
          onPress={toggleTheme}
        >
          <Text style={{ color: theme.text }}>
            {isDarkMode ? '☀️ Modo Claro' : '🌙 Modo Escuro'}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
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
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },

  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },

  scrollContent: {
    padding: 24,
  },

  iconContainer: {
    alignItems: 'center',
    marginBottom: 30,
  },

  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },

  iconText: {
    fontSize: 40,
  },

  description: {
    fontSize: 15,
    textAlign: 'center',
  },

  formSpacing: {
    marginTop: 20,
  },

  inputBlock: {
    marginBottom: 32,
  },

  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 6,
  },

  inputLine: {
    height: 44,
    fontSize: 16,
    borderBottomWidth: 1.5,
    paddingVertical: 6,
  },

  button: {
    height: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },

  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  cancelButton: {
    height: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    borderWidth: 1.5,
  },

  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },

  themeToggle: {
    marginTop: 32,
    alignItems: 'center',
  },
});