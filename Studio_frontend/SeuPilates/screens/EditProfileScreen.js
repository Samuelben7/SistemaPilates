import React, { useState, useEffect } from 'react';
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
  Image,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '../contexts/ThemeContext';

export default function EditProfileScreen({ navigation }) {
  const { isDarkMode, theme } = useTheme();
  const [loading, setLoading] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [focusedInput, setFocusedInput] = useState(null);

  // Dados do usuário
  const [userId, setUserId] = useState('');
  const [userTipo, setUserTipo] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [dataNascimento, setDataNascimento] = useState('');
  const [cep, setCep] = useState('');
  const [estado, setEstado] = useState('');
  const [bairro, setBairro] = useState('');
  const [numero, setNumero] = useState('');
  const [complemento, setComplemento] = useState('');
  const [fotoPerfil, setFotoPerfil] = useState(null);
  const [fotoPerfilUrl, setFotoPerfilUrl] = useState('');

  // Carregar dados do usuário
  useEffect(() => {
    loadUserData();
  }, []);

  const loadUserData = async () => {
    try {
      const stored = await AsyncStorage.multiGet([
        '@userId',
        '@userTipo',
        '@userFirstName',
        '@userLastName',
        '@userEmail',
        '@userCpfCnpj',
        '@userDataNascimento',
        '@userCep',
        '@userEstado',
        '@userBairro',
        '@userNumero',
        '@userComplemento',
        '@userFotoPerfil',
      ]);

      const get = (key) => stored.find(i => i[0] === key)?.[1] || '';

      setUserId(get('@userId'));
      setUserTipo(get('@userTipo'));
      setFirstName(get('@userFirstName'));
      setLastName(get('@userLastName'));
      setEmail(get('@userEmail'));
      setCpfCnpj(get('@userCpfCnpj'));

      setDataNascimento(
        get('@userDataNascimento')
          ? get('@userDataNascimento').split('-').reverse().join('/')
          : ''
      );

      setCep(get('@userCep'));
      setEstado(get('@userEstado'));
      setBairro(get('@userBairro'));
      setNumero(get('@userNumero'));
      setComplemento(get('@userComplemento'));
      setFotoPerfilUrl(get('@userFotoPerfil'));

      setLoadingData(false);
    } catch (error) {
      console.error('Erro ao carregar dados:', error);
      setLoadingData(false);
    }
  };
  

  // Formatar CPF/CNPJ
  const formatCPFCNPJ = (text) => {
    const cleaned = text.replace(/\D/g, '');
    
    if (cleaned.length <= 11) {
      // CPF: 000.000.000-00
      const limited = cleaned.slice(0, 11);
      if (limited.length <= 3) return limited;
      if (limited.length <= 6) return `${limited.slice(0, 3)}.${limited.slice(3)}`;
      if (limited.length <= 9) return `${limited.slice(0, 3)}.${limited.slice(3, 6)}.${limited.slice(6)}`;
      return `${limited.slice(0, 3)}.${limited.slice(3, 6)}.${limited.slice(6, 9)}-${limited.slice(9)}`;
    } else {
      // CNPJ: 00.000.000/0000-00
      const limited = cleaned.slice(0, 14);
      if (limited.length <= 2) return limited;
      if (limited.length <= 5) return `${limited.slice(0, 2)}.${limited.slice(2)}`;
      if (limited.length <= 8) return `${limited.slice(0, 2)}.${limited.slice(2, 5)}.${limited.slice(5)}`;
      if (limited.length <= 12) return `${limited.slice(0, 2)}.${limited.slice(2, 5)}.${limited.slice(5, 8)}/${limited.slice(8)}`;
      return `${limited.slice(0, 2)}.${limited.slice(2, 5)}.${limited.slice(5, 8)}/${limited.slice(8, 12)}-${limited.slice(12)}`;
    }
  };

  // Formatar Data: DD/MM/AAAA
  const formatDate = (text) => {
    const cleaned = text.replace(/\D/g, '');
    const limited = cleaned.slice(0, 8);
    
    if (limited.length <= 2) return limited;
    if (limited.length <= 4) return `${limited.slice(0, 2)}/${limited.slice(2)}`;
    return `${limited.slice(0, 2)}/${limited.slice(2, 4)}/${limited.slice(4)}`;
  };

  // Formatar CEP: 00000-000
  const formatCEP = (text) => {
    const cleaned = text.replace(/\D/g, '');
    const limited = cleaned.slice(0, 8);
    
    if (limited.length <= 5) return limited;
    return `${limited.slice(0, 5)}-${limited.slice(5)}`;
  };

  // Selecionar imagem com crop
  const pickImage = async () => {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permissionResult.granted) {
      Alert.alert('Permissão negada', 'É necessário permitir acesso à galeria');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled) {
      setFotoPerfil(result.assets[0]);
      setFotoPerfilUrl(result.assets[0].uri);
    }
  };

  // Salvar alterações
  const handleSaveProfile = async () => {
    if (!firstName || !lastName || !email) {
      Alert.alert('Erro', 'Preencha pelo menos nome, sobrenome e email');
      return;
    }

    if (!userTipo) {
      Alert.alert('Erro', 'Tipo de usuário não identificado');
      return;
    }

    setLoading(true);

    try {
      const token = await AsyncStorage.getItem('@accessToken');

      // Definir o endpoint baseado no tipo de usuário
      let endpoint = '';
      if (userTipo === 'instrutor' || userTipo === 'instrutora') {
        endpoint = `http://192.168.1.114:8000/api/instrutoras/${userId}/`;
      } else if (userTipo === 'aluno') {
        endpoint = `http://192.168.1.114:8000/api/alunos/${userId}/`;
      } else if (userTipo === 'estudio') {
        endpoint = `http://192.168.1.114:8000/api/estudios/${userId}/`;
      } else {
        Alert.alert('Erro', 'Tipo de usuário inválido');
        setLoading(false);
        return;
      }

      const formData = new FormData();
      formData.append('first_name', firstName.trim());
      formData.append('last_name', lastName.trim());
      formData.append('email', email.toLowerCase().trim());
      
      if (cpfCnpj) formData.append('cpf_cnpj', cpfCnpj.replace(/\D/g, ''));
      
      // Formatar data de nascimento corretamente
      let dataFormatada = '';
      if (dataNascimento) {
        const [dia, mes, ano] = dataNascimento.split('/');
        if (dia && mes && ano && ano.length === 4) {
          dataFormatada = `${ano}-${mes}-${dia}`;
          formData.append('data_nascimento', dataFormatada);
        }
      }
      
      if (cep) formData.append('cep', cep.replace(/\D/g, ''));
      if (estado) formData.append('estado', estado.toUpperCase());
      if (bairro) formData.append('bairro', bairro.trim());
      if (numero) formData.append('numero', numero.trim());
      if (complemento) formData.append('complemento', complemento.trim());

      // Adicionar foto se selecionada
      if (fotoPerfil) {
        const uriParts = fotoPerfil.uri.split('.');
        const fileType = uriParts[uriParts.length - 1];

        formData.append('foto_perfil', {
          uri: Platform.OS === 'ios' ? fotoPerfil.uri.replace('file://', '') : fotoPerfil.uri,
          name: `perfil.${fileType}`,
          type: `image/${fileType}`,
        });
      }

      const response = await fetch(endpoint, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
        body: formData,
      });

      const data = await response.json();

      if (response.ok) {
        // Atualizar AsyncStorage
        await AsyncStorage.multiSet([
          ['@userFirstName', firstName.trim()],
          ['@userLastName', lastName.trim()],
          ['@userName', `${firstName.trim()} ${lastName.trim()}`],
          ['@userEmail', email.toLowerCase().trim()],
          ['@userCpfCnpj', cpfCnpj.replace(/\D/g, '')],
          ['@userDataNascimento', dataFormatada],
          ['@userCep', cep.replace(/\D/g, '')],
          ['@userEstado', estado.toUpperCase()],
          ['@userBairro', bairro.trim()],
          ['@userNumero', numero.trim()],
          ['@userComplemento', complemento.trim()],
          ['@userFotoPerfil', data.foto_perfil_url || data.foto_perfil || fotoPerfilUrl || ''],
        ]);
        
        Alert.alert('Sucesso! 🎉', 'Perfil atualizado com sucesso', [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
      } else {
        Alert.alert('Erro', data.message || 'Erro ao atualizar perfil');
      }
    } catch (error) {
      Alert.alert('Erro', 'Falha de conexão com o servidor');
      console.error('Erro ao salvar perfil:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loadingData) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      {/* Header */}
      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Editar Perfil</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Foto de Perfil */}
        <View style={styles.photoContainer}>
          <TouchableOpacity
            style={[styles.photoCircle, { backgroundColor: theme.card }]}
            onPress={pickImage}
          >
            {fotoPerfilUrl ? (
              <Image source={{ uri: fotoPerfilUrl }} style={styles.photoImage} />
            ) : (
              <Text style={[styles.photoPlaceholder, { color: theme.textSecondary }]}>
                {firstName ? firstName.charAt(0).toUpperCase() : '👤'}
              </Text>
            )}
            <View style={[styles.editBadge, { backgroundColor: theme.primary }]}>
              <Text style={styles.editBadgeText}>✎</Text>
            </View>
          </TouchableOpacity>
          <Text style={[styles.photoLabel, { color: theme.textSecondary }]}>
            Toque para alterar
          </Text>
        </View>

        {/* Formulário */}
        <View style={styles.formSpacing}>
          {/* Nome */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Nome</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'firstName' ? theme.primary : theme.border }]}
              placeholder="Seu nome"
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
            <Text style={[styles.label, { color: theme.textSecondary }]}>Sobrenome</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'lastName' ? theme.primary : theme.border }]}
              placeholder="Seu sobrenome"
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
            <Text style={[styles.label, { color: theme.textSecondary }]}>Email</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'email' ? theme.primary : theme.border }]}
              placeholder="seu@email.com"
              placeholderTextColor={theme.textSecondary}
              value={email}
              onChangeText={setEmail}
              onFocus={() => setFocusedInput('email')}
              onBlur={() => setFocusedInput(null)}
              autoCapitalize="none"
              keyboardType="email-address"
            />
          </View>

          {/* CPF/CNPJ */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>CPF/CNPJ</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'cpf' ? theme.primary : theme.border }]}
              placeholder="000.000.000-00"
              placeholderTextColor={theme.textSecondary}
              value={cpfCnpj}
              onChangeText={(text) => setCpfCnpj(formatCPFCNPJ(text))}
              onFocus={() => setFocusedInput('cpf')}
              onBlur={() => setFocusedInput(null)}
              keyboardType="numeric"
            />
          </View>

          {/* Data de Nascimento */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Data de Nascimento</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'data' ? theme.primary : theme.border }]}
              placeholder="DD/MM/AAAA"
              placeholderTextColor={theme.textSecondary}
              value={dataNascimento}
              onChangeText={(text) => setDataNascimento(formatDate(text))}
              onFocus={() => setFocusedInput('data')}
              onBlur={() => setFocusedInput(null)}
              keyboardType="numeric"
            />
          </View>

          {/* CEP */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>CEP</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'cep' ? theme.primary : theme.border }]}
              placeholder="00000-000"
              placeholderTextColor={theme.textSecondary}
              value={cep}
              onChangeText={(text) => setCep(formatCEP(text))}
              onFocus={() => setFocusedInput('cep')}
              onBlur={() => setFocusedInput(null)}
              keyboardType="numeric"
            />
          </View>

          {/* Estado */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Estado (UF)</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'estado' ? theme.primary : theme.border }]}
              placeholder="SP"
              placeholderTextColor={theme.textSecondary}
              value={estado}
              onChangeText={setEstado}
              onFocus={() => setFocusedInput('estado')}
              onBlur={() => setFocusedInput(null)}
              maxLength={2}
              autoCapitalize="characters"
            />
          </View>

          {/* Bairro */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Bairro</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'bairro' ? theme.primary : theme.border }]}
              placeholder="Nome do bairro"
              placeholderTextColor={theme.textSecondary}
              value={bairro}
              onChangeText={setBairro}
              onFocus={() => setFocusedInput('bairro')}
              onBlur={() => setFocusedInput(null)}
              autoCapitalize="words"
            />
          </View>

          {/* Número */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Número</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'numero' ? theme.primary : theme.border }]}
              placeholder="123"
              placeholderTextColor={theme.textSecondary}
              value={numero}
              onChangeText={setNumero}
              onFocus={() => setFocusedInput('numero')}
              onBlur={() => setFocusedInput(null)}
              keyboardType="numeric"
            />
          </View>

          {/* Complemento */}
          <View style={styles.inputBlock}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Complemento</Text>
            <TextInput
              style={[styles.inputLine, { color: theme.text, borderBottomColor: focusedInput === 'complemento' ? theme.primary : theme.border }]}
              placeholder="Apto, bloco, etc"
              placeholderTextColor={theme.textSecondary}
              value={complemento}
              onChangeText={setComplemento}
              onFocus={() => setFocusedInput('complemento')}
              onBlur={() => setFocusedInput(null)}
            />
          </View>

          {/* Botão Salvar */}
          <TouchableOpacity
            style={[styles.button, { backgroundColor: theme.primary }]}
            onPress={handleSaveProfile}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Salvar Alterações</Text>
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
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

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
    paddingBottom: 60,
  },

  photoContainer: {
    alignItems: 'center',
    marginBottom: 32,
  },

  photoCircle: {
    width: 120,
    height: 120,
    borderRadius: 60,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    position: 'relative',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },

  photoImage: {
    width: 120,
    height: 120,
    borderRadius: 60,
  },

  photoPlaceholder: {
    fontSize: 48,
    fontWeight: '600',
  },

  editBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#fff',
  },

  editBadgeText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },

  photoLabel: {
    fontSize: 14,
  },

  formSpacing: {
    marginTop: 8,
  },

  inputBlock: {
    marginBottom: 24,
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
    marginTop: 16,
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
});