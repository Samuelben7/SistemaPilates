import React, { useEffect } from 'react';
import { Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ThemeProvider } from './contexts/ThemeContext';
import { setupNotificationCategories } from './services/notifications';
import { apiPost } from './services/apiService';

// Importar as telas
import SplashScreen from './screens/SplashScreen';
import RegisterScreen from './screens/RegisterScreen';
import LoginScreen from './screens/LoginScreen';
import ForgotPasswordScreen from './screens/ForgotPasswordScreen';
import ResetPasswordScreen from './screens/ResetPasswordScreen';
import SetupScreen from './screens/SetupScreen';
import HomeScreen from './screens/HomeScreen';
import AdicionarInstrutoraScreen from './screens/AdicionarInstrutoraScreen';
import AdicionarAlunoScreen from './screens/AdicionarAlunoScreen';
import ListarInstrutorasScreen from './screens/ListarInstrutoras';
import EditProfileScreen from './screens/EditProfileScreen';
import ScheduleManagementScreen from './screens/ScheduleManagementScreen';
import AtribuicaoInstrutoraScreen from './screens/AtribuicaoInstrutoraScreen';
import ListarPlanosScreen from './screens/ListarPlanosScreen';
import CriarPlanoScreen from './screens/CriarPlanoScreen';
import AgendaInstrutoras from './screens/AgendaInstrutoras';
import MatricularAlunoScreen from './screens/MatricularAlunoScreen';
import MatriculasScreen from './screens/MatriculasScreen';
import FinanceiroScreen from './screens/FinanceiroScreen';
import ListarAlunosScreen from './screens/ListarAlunosScreen';
import ConfiguracoesScreen from './screens/ConfiguracoesScreen';
import AlunoPainelScreen from './screens/AlunoPainelScreen';
import EvolucaoScreen from './screens/EvolucaoScreen';
import EvolucaoFormScreen from './screens/EvolucaoFormScreen';
import WelcomeScreen from './screens/WelcomeScreen';
import AdminHomeScreen from './screens/AdminHomeScreen';
import AdminPlansScreen from './screens/AdminPlansScreen';
import AdminFinanceScreen from './screens/AdminFinanceScreen';
import AdminAsaasConfigScreen from './screens/AdminAsaasConfigScreen';
import EstudioFinanceScreen from './screens/EstudioFinanceScreen';
import HistoricoEvolucaoScreen from './screens/HistoricoEvolucaoScreen';
import ReposicaoEstudioScreen from './screens/ReposicaoEstudioScreen';
import SubstituicaoScreen from './screens/SubstituicaoScreen';
import MeusPagamentosScreen from './screens/MeusPagamentosScreen';
import SalasScreen from './screens/SalasScreen';
import HistoricoAlunosScreen from './screens/HistoricoAlunosScreen';


const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef();

export default function App() {
  useEffect(() => {
    setupNotificationCategories();
  }, []);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(async (response) => {
      const data = response.notification.request.content.data || {};
      if (data.tipo !== 'substituicao') return;

      if (response.actionIdentifier === 'ACEITAR') {
        const result = await apiPost(`/substituicoes/${data.substituicao_id}/aceitar/`, {});
        if (result.success) {
          Alert.alert('Substituição aceita ✅', 'Você foi registrada como substituta.');
        } else {
          Alert.alert('Ops', result.error || 'Não foi possível aceitar a substituição.');
        }
      }

      // Toque na notificação (ou após aceitar) abre a tela de substituições
      // já carregando a solicitação para a instrutora.
      if (navigationRef.isReady()) {
        navigationRef.navigate('SubstituicaoScreen');
      }
    });
    return () => sub.remove();
  }, []);

  return (
    <ThemeProvider>
      <NavigationContainer ref={navigationRef}>
        <Stack.Navigator
        initialRouteName="Splash"
        screenOptions={{
          headerShown: false, // Remove o header padrão
          animation: 'fade', // Animação suave entre telas
        }}
      >
        <Stack.Screen name="Splash" component={SplashScreen} />
        <Stack.Screen name="Register" component={RegisterScreen} />
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="SetupScreen" component={SetupScreen} />
        <Stack.Screen name="HomeScreen" component={HomeScreen} />
        <Stack.Screen name="AdicionarInstrutoraScreen" component={AdicionarInstrutoraScreen} />
        <Stack.Screen name="AdicionarAlunoScreen" component={AdicionarAlunoScreen} />
        <Stack.Screen name="ListarInstrutorasScreen" component={ListarInstrutorasScreen} />
        <Stack.Screen name="EditProfileScreen" component={EditProfileScreen} />
        <Stack.Screen name="ScheduleManagementScreen" component={ScheduleManagementScreen} />
        <Stack.Screen name="AtribuicaoInstrutoraScreen" component={AtribuicaoInstrutoraScreen} />
        <Stack.Screen name="ListarPlanosScreen" component={ListarPlanosScreen} />
        <Stack.Screen name="CriarPlanoScreen" component={CriarPlanoScreen} />
        <Stack.Screen name="AgendaInstrutoras" component={AgendaInstrutoras} />
        <Stack.Screen name="MatricularAlunoScreen" component={MatricularAlunoScreen} />
        <Stack.Screen name="MatriculasScreen" component={MatriculasScreen} />
        <Stack.Screen name="FinanceiroScreen" component={FinanceiroScreen} />
        <Stack.Screen name="ListarAlunosScreen" component={ListarAlunosScreen} />
        <Stack.Screen name="ConfiguracoesScreen" component={ConfiguracoesScreen} />
        <Stack.Screen name="AlunoPainelScreen" component={AlunoPainelScreen} />
        <Stack.Screen name="EvolucaoScreen" component={EvolucaoScreen} />
        <Stack.Screen name="EvolucaoFormScreen" component={EvolucaoFormScreen} />
        <Stack.Screen name="WelcomeScreen" component={WelcomeScreen} options={{ headerShown: false }} />
        <Stack.Screen name="AdminHomeScreen" component={AdminHomeScreen} options={{ headerShown: false }} />
        <Stack.Screen name="AdminPlansScreen" component={AdminPlansScreen} options={{ headerShown: false }} />
        <Stack.Screen name="AdminFinanceScreen" component={AdminFinanceScreen} options={{ headerShown: false }} />
        <Stack.Screen name="AdminAsaasConfigScreen" component={AdminAsaasConfigScreen} options={{ headerShown: false }} />
        <Stack.Screen name="EstudioFinanceScreen" component={EstudioFinanceScreen} options={{ headerShown: false }} />
        <Stack.Screen name="HistoricoEvolucaoScreen" component={HistoricoEvolucaoScreen} />
        <Stack.Screen name="ReposicaoEstudioScreen" component={ReposicaoEstudioScreen} />
        <Stack.Screen name="SubstituicaoScreen" component={SubstituicaoScreen} />
        <Stack.Screen name="MeusPagamentosScreen" component={MeusPagamentosScreen} />
        <Stack.Screen name="SalasScreen" component={SalasScreen} />
        <Stack.Screen name="HistoricoAlunosScreen" component={HistoricoAlunosScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </ThemeProvider>
  );
}