/**
 * Serviço de Push Notifications (Expo + FCM).
 *
 * Fluxo:
 * 1. registerForPushNotificationsAsync() pede permissão e pega o Expo Push Token.
 * 2. syncPushToken() manda o token pro backend (guardado por usuário).
 * 3. O backend dispara via Expo Push API nos eventos (aula dada, falta, vencimento...).
 *
 * IMPORTANTE: push NÃO funciona no Expo Go — precisa de development build (EAS).
 */
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiPost } from './apiService';

// Categoria usada no lembrete de aula. O backend manda `categoryId` no push;
// o botão "Confirmar presença" chama a API de presença do aluno.
export const AULA_CONFIRMACAO_CATEGORY = 'aula_confirmacao';
export const SUBSTITUICAO_CATEGORY = 'substituicao';

export async function setupNotificationCategories() {
  try {
    await Notifications.setNotificationCategoryAsync(AULA_CONFIRMACAO_CATEGORY, [
      {
        identifier: 'CONFIRMAR',
        buttonTitle: 'Confirmar presença',
        options: { opensAppToForeground: true },
      },
    ]);
    await Notifications.setNotificationCategoryAsync(SUBSTITUICAO_CATEGORY, [
      {
        identifier: 'ACEITAR',
        buttonTitle: 'Aceitar substituição',
        options: { opensAppToForeground: true },
      },
    ]);
  } catch (error) {
    console.log('⚠️ Falha ao configurar ações de notificação:', error?.message || error);
  }
}

// Como a notificação se comporta com o app em primeiro plano.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/** Pede permissão e retorna o Expo Push Token (ou null). */
export async function registerForPushNotificationsAsync() {
  if (!Device.isDevice) {
    console.log('⚠️ Push só funciona em device físico (não em emulador).');
    return null;
  }

  // Expo Go não suporta push remoto — só o development build (EAS).
  if (Constants.executionEnvironment === 'storeClient') {
    console.log('⚠️ Rodando no Expo Go — push desativado. Use um dev build (EAS).');
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Padrão',
      importance: Notifications.AndroidImportance.MAX,
      lightColor: '#8b3dff',
      vibrationPattern: [0, 250, 250, 250],
    });
  }

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') {
    console.log('⚠️ Permissão de notificação negada.');
    return null;
  }

  const projectId =
    Constants?.expoConfig?.extra?.eas?.projectId ??
    Constants?.easConfig?.projectId;

  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    console.log('📲 Expo Push Token:', token);
    return token;
  } catch (e) {
    console.log('❌ Erro ao obter push token:', e?.message);
    return null;
  }
}

/**
 * Registra o token no usuário da sessão atual.
 *
 * O backend extrai o usuário do JWT. O ID salvo localmente só participa da
 * deduplicação por conta, evitando que um aparelho fique associado ao aluno
 * quando depois fizer login como dona do estúdio.
 */
export async function syncPushToken({ force = false } = {}) {
  try {
    const session = Object.fromEntries(
      await AsyncStorage.multiGet(['@accessToken', '@userId'])
    );
    const userId = session['@userId'];
    if (!session['@accessToken'] || !userId) return false;

    const token = await registerForPushNotificationsAsync();
    if (!token) return false;

    const last = Object.fromEntries(
      await AsyncStorage.multiGet(['@pushToken', '@pushTokenUserId'])
    );
    if (!force && last['@pushToken'] === token && last['@pushTokenUserId'] === userId) {
      return true;
    }

    const result = await apiPost('/push/register', {
      token,
      platform: Platform.OS,
    });
    if (!result.success) {
      console.log('⚠️ Falha ao registrar push token:', result.error);
      return false;
    }

    await AsyncStorage.multiSet([
      ['@pushToken', token],
      ['@pushTokenUserId', userId],
    ]);
    console.log('✅ Push token registrado para o usuário da sessão.');
    return true;
  } catch (error) {
    console.log('⚠️ Falha ao sincronizar push token:', error?.message || error);
    return false;
  }
}
