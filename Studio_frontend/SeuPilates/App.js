import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ThemeProvider } from './contexts/ThemeContext';

// Importar as telas
import SplashScreen from './screens/SplashScreen';
import RegisterScreen from './screens/RegisterScreen';
import LoginScreen from './screens/LoginScreen';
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

const Stack = createNativeStackNavigator();

export default function App() {
  return (
    <ThemeProvider>
      <NavigationContainer>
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
        </Stack.Navigator>
      </NavigationContainer>
    </ThemeProvider>
  );
}