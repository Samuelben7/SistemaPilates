import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Switch,
  Alert,
  ActivityIndicator,
  RefreshControl,
  TextInput,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchList, fetchDetail, patchResource, putResource, createResource } from '../services/apiService';

export default function ConfiguracoesScreen({ navigation }) {
  const { isDarkMode, theme: baseTheme } = useTheme();
  const theme = {
    ...baseTheme,
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
    success: isDarkMode ? '#32d74b' : '#34c759',
  };

  const [estudioId, setEstudioId] = useState(null);
  const [permissoes, setPermissoes] = useState([]);
  const [regras, setRegras] = useState({
    max_reposicoes_mes: 2,
    antecedencia_reposicao_horas: 24,
    lembrete_aula_horas: 3,
    dia_pagamento: 5,
    billing_mode: 'manual',
  });
  const [notif, setNotif] = useState({
    aluno_faltou: true,
    aluno_marcou_ausencia: true,
    reposicao_agendada: true,
    plano_vencendo: true,
    aula_finalizada: true,
    aniversariantes: true,
    substituicao: true,
  });
  const [totalpass, setTotalpass] = useState({
    place_api_key: '',
    partner_api_key: '',
    place_code: '',
    ambiente: 'production',
    ativo: true,
    booking_enabled: false,
    auto_confirm_checkin: true,
    configured: false,
    webhook_url: null,
    webhook_registered_at: null,
    atualizado_em: null,
  });
  const [savingTotalpass, setSavingTotalpass] = useState(false);
  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [syncingBooking, setSyncingBooking] = useState(false);
  const [syncingReservations, setSyncingReservations] = useState(false);
  const [planosTotalpass, setPlanosTotalpass] = useState([]);
  const [syncingPlans, setSyncingPlans] = useState(false);
  const [savingPlanId, setSavingPlanId] = useState(null);
  const [savingNotif, setSavingNotif] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingId, setSavingId] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const eid = await AsyncStorage.getItem('@estudioId');
      if (!eid) {
        setLoading(false);
        return;
      }
      setEstudioId(eid);
      const [permRes, regrasRes, notifRes, totalpassRes, planosRes] = await Promise.all([
        fetchList(`/estudios/${eid}/permissoes/`),
        fetchDetail(`/estudios/${eid}/regras/`),
        fetchDetail(`/estudios/${eid}/notif-config/`),
        fetchDetail('/finance/totalpass-credential/'),
        fetchList('/totalpass/planos/'),
      ]);
      if (permRes.success) setPermissoes(Array.isArray(permRes.data) ? permRes.data : []);
      if (regrasRes.success && regrasRes.data) {
        setRegras({
          max_reposicoes_mes: Number(regrasRes.data.max_reposicoes_mes ?? 2),
          antecedencia_reposicao_horas: Number(regrasRes.data.antecedencia_reposicao_horas ?? 24),
          lembrete_aula_horas: Number(regrasRes.data.lembrete_aula_horas ?? 3),
          dia_pagamento: Number(regrasRes.data.dia_pagamento ?? 5),
          billing_mode: regrasRes.data.billing_mode || 'manual',
        });
      }
      if (notifRes.success && notifRes.data) {
        setNotif({
          aluno_faltou: !!notifRes.data.aluno_faltou,
          aluno_marcou_ausencia: !!notifRes.data.aluno_marcou_ausencia,
          reposicao_agendada: !!notifRes.data.reposicao_agendada,
          plano_vencendo: !!notifRes.data.plano_vencendo,
          aula_finalizada: !!notifRes.data.aula_finalizada,
          aniversariantes: !!notifRes.data.aniversariantes,
          substituicao: notifRes.data.substituicao !== false,
        });
      }
      if (planosRes.success) {
        setPlanosTotalpass(Array.isArray(planosRes.data) ? planosRes.data : []);
      }
      if (totalpassRes.success && totalpassRes.data) {
        const tp = totalpassRes.data;
        setTotalpass((prev) => ({
          ...prev,
          configured: !!tp.configured,
          ambiente: tp.ambiente || 'production',
          ativo: tp.ativo !== false,
          place_code: tp.place_code || '',
          booking_enabled: !!tp.booking_enabled,
          auto_confirm_checkin: tp.auto_confirm_checkin !== false,
          webhook_url: tp.webhook_url || null,
          webhook_registered_at: tp.webhook_registered_at || null,
          atualizado_em: tp.atualizado_em || null,
          place_api_key: '',
          partner_api_key: '',
        }));
      }
    } catch (e) {
      console.log('Erro ao carregar configurações:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar])
  );

  const togglePermissao = async (item, novoValor) => {
    // Atualização otimista
    setPermissoes((prev) =>
      prev.map((p) =>
        p.instrutora_id === item.instrutora_id ? { ...p, pode_matricular: novoValor } : p
      )
    );
    setSavingId(item.instrutora_id);
    const res = await patchResource(`/instrutoras/${item.instrutora_id}/permissao/`, {
      estudio_id: Number(estudioId),
      pode_matricular: novoValor,
    });
    setSavingId(null);
    if (!res.success) {
      // Reverte
      setPermissoes((prev) =>
        prev.map((p) =>
          p.instrutora_id === item.instrutora_id ? { ...p, pode_matricular: !novoValor } : p
        )
      );
      Alert.alert('Erro', res.error || 'Não foi possível salvar a permissão.');
    }
  };

  // Toggle de notificação: otimista + PATCH parcial (só o flag alterado).
  const toggleNotif = async (key) => {
    const anterior = notif[key];
    const novoValor = !anterior;
    setNotif((prev) => ({ ...prev, [key]: novoValor }));
    setSavingNotif(key);
    const res = await patchResource(`/estudios/${estudioId}/notif-config/`, { [key]: novoValor });
    setSavingNotif(null);
    if (!res.success) {
      setNotif((prev) => ({ ...prev, [key]: anterior }));
      Alert.alert('Erro', res.error || 'Não foi possível salvar a preferência.');
    }
  };

  const ajustarRegra = (campo, delta, min, max) => {
    setRegras((prev) => {
      const val = Math.min(max, Math.max(min, (Number(prev[campo]) || 0) + delta));
      return { ...prev, [campo]: val };
    });
  };

  const salvarRegras = async () => {
    const res = await patchResource(`/estudios/${estudioId}/regras/`, {
      max_reposicoes_mes: Number(regras.max_reposicoes_mes),
      antecedencia_reposicao_horas: Number(regras.antecedencia_reposicao_horas),
      lembrete_aula_horas: Number(regras.lembrete_aula_horas),
      dia_pagamento: Number(regras.dia_pagamento),
      billing_mode: regras.billing_mode,
    });
    if (res.success) {
      Alert.alert('Pronto ✅', 'Regras do estúdio atualizadas.');
    } else {
      Alert.alert('Erro', res.error || 'Não foi possível salvar as regras.');
    }
  };

  const salvarTotalpass = async () => {
    const place = totalpass.place_api_key.trim();
    const partner = totalpass.partner_api_key.trim();
    if (!totalpass.configured && (!place || !partner)) {
      Alert.alert('TotalPass', 'Informe place_api_key e partner_api_key.');
      return;
    }
    setSavingTotalpass(true);
    const payload = {
      ambiente: totalpass.ambiente,
      ativo: totalpass.ativo,
      place_code: totalpass.place_code.trim() || null,
      booking_enabled: totalpass.booking_enabled,
      auto_confirm_checkin: totalpass.auto_confirm_checkin,
    };
    if (place) payload.place_api_key = place;
    if (partner) payload.partner_api_key = partner;
    const res = await putResource('/finance/totalpass-credential/', payload);
    setSavingTotalpass(false);
    if (res.success) {
      setTotalpass((prev) => ({
        ...prev,
        configured: true,
        place_api_key: '',
        partner_api_key: '',
        atualizado_em: res.data?.atualizado_em || prev.atualizado_em,
        place_code: res.data?.place_code || prev.place_code,
        webhook_url: res.data?.webhook_url || prev.webhook_url,
      }));
      Alert.alert('TotalPass', 'Credenciais salvas com segurança.');
    } else {
      Alert.alert('Erro', res.error || 'Não foi possível salvar as credenciais TotalPass.');
    }
  };

  const registrarWebhook = async () => {
    setRegisteringWebhook(true);
    const res = await createResource('/totalpass/webhook/registrar/', {});
    setRegisteringWebhook(false);
    if (res.success) {
      setTotalpass((prev) => ({ ...prev, webhook_registered_at: new Date().toISOString() }));
      Alert.alert('TotalPass', 'Webhook registrado/atualizado na TotalPass.');
    } else {
      Alert.alert('Erro', res.error || 'Não foi possível registrar o webhook.');
    }
  };

  const sincronizarBooking = async () => {
    setSyncingBooking(true);
    const res = await createResource('/totalpass/booking/sincronizar/?dias=30', {});
    setSyncingBooking(false);
    if (res.success) {
      Alert.alert(
        'TotalPass',
        `Booking sincronizado. Criados: ${res.data?.criados || 0}. Atualizados: ${res.data?.atualizados || 0}.`
      );
    } else {
      Alert.alert('Erro', res.error || 'Não foi possível sincronizar o booking.');
    }
  };

  const sincronizarReservas = async () => {
    setSyncingReservations(true);
    const res = await createResource('/totalpass/booking/sincronizar-reservas/?dias=30', {});
    setSyncingReservations(false);
    if (res.success) {
      Alert.alert(
        'TotalPass',
        `Reservas importadas: ${res.data?.importadas || 0}. Ignoradas: ${res.data?.ignoradas || 0}.`
      );
    } else {
      Alert.alert('Erro', res.error || 'Não foi possível importar as reservas.');
    }
  };

  const sincronizarPlanos = async () => {
    setSyncingPlans(true);
    const res = await createResource('/totalpass/planos/sincronizar/', {});
    setSyncingPlans(false);
    if (res.success) {
      const lista = await fetchList('/totalpass/planos/');
      if (lista.success) setPlanosTotalpass(Array.isArray(lista.data) ? lista.data : []);
      Alert.alert('TotalPass', `${res.data?.sincronizados || 0} planos sincronizados.`);
    } else {
      Alert.alert('Erro', res.error || 'Não foi possível sincronizar os planos.');
    }
  };

  const atualizarPlano = (id, valor) => {
    setPlanosTotalpass((prev) => prev.map((p) => (p.id === id ? { ...p, valor_repasse: valor } : p)));
  };

  const salvarPlano = async (plano) => {
    setSavingPlanId(plano.id);
    const res = await patchResource(`/totalpass/planos/${plano.id}/`, {
      valor_repasse: Number(String(plano.valor_repasse).replace(',', '.')) || 0,
      ativo: plano.ativo !== false,
    });
    setSavingPlanId(null);
    if (!res.success) {
      Alert.alert('Erro', res.error || 'Não foi possível salvar o valor do plano.');
    }
  };

  const Stepper = ({ label, sublabel, campo, min, max, step, unidade }) => (
    <View style={[styles.regraRow, { borderColor: theme.border }]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.regraLabel, { color: theme.text }]}>{label}</Text>
        {sublabel ? (
          <Text style={[styles.regraSub, { color: theme.textSecondary }]}>{sublabel}</Text>
        ) : null}
      </View>
      <View style={styles.stepper}>
        <TouchableOpacity
          style={[styles.stepBtn, { borderColor: theme.primary }]}
          onPress={() => ajustarRegra(campo, -step, min, max)}
        >
          <Text style={[styles.stepBtnText, { color: theme.primary }]}>−</Text>
        </TouchableOpacity>
        <Text style={[styles.stepValue, { color: theme.text }]}>
          {regras[campo]}
          {unidade ? <Text style={{ color: theme.textSecondary }}>{unidade}</Text> : null}
        </Text>
        <TouchableOpacity
          style={[styles.stepBtn, { borderColor: theme.primary }]}
          onPress={() => ajustarRegra(campo, step, min, max)}
        >
          <Text style={[styles.stepBtnText, { color: theme.primary }]}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  // Linha de toggle de notificação (emoji + label + sublabel + Switch).
  const NotifRow = ({ emoji, label, sublabel, flagKey, notif, savingNotif, theme, onToggle, isLast }) => (
    <View
      style={[
        styles.notifRow,
        { borderColor: theme.border },
        isLast && { borderBottomWidth: 0 },
      ]}
    >
      <Text style={styles.notifEmoji}>{emoji}</Text>
      <View style={{ flex: 1 }}>
        <Text style={[styles.notifLabel, { color: theme.text }]}>{label}</Text>
        <Text style={[styles.notifSub, { color: theme.textSecondary }]}>{sublabel}</Text>
      </View>
      {savingNotif === flagKey ? (
        <ActivityIndicator color={theme.primary} style={{ marginRight: 8 }} />
      ) : null}
      <Switch
        value={!!notif[flagKey]}
        onValueChange={() => onToggle(flagKey)}
        trackColor={{ false: theme.border, true: theme.primary }}
        thumbColor="#fff"
      />
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={[styles.backText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Configurações</Text>
        <View style={{ width: 60 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                carregar();
              }}
              tintColor={theme.primary}
            />
          }
        >
          {/* Permissões de matrícula */}
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Permissões de matrícula</Text>
          <Text style={[styles.sectionHint, { color: theme.textSecondary }]}>
            Libere quais instrutoras podem realizar matrículas de alunos.
          </Text>

          {permissoes.length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>
              Nenhuma instrutora vinculada ao estúdio ainda.
            </Text>
          ) : (
            permissoes.map((item) => (
              <View
                key={item.instrutora_id}
                style={[styles.permRow, { backgroundColor: theme.card, borderColor: theme.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.permNome, { color: theme.text }]}>{item.nome || 'Instrutora'}</Text>
                  <Text style={[styles.permEmail, { color: theme.textSecondary }]}>{item.email}</Text>
                </View>
                {savingId === item.instrutora_id ? (
                  <ActivityIndicator color={theme.primary} style={{ marginRight: 8 }} />
                ) : null}
                <Switch
                  value={!!item.pode_matricular}
                  onValueChange={(v) => togglePermissao(item, v)}
                  trackColor={{ false: theme.border, true: theme.primary }}
                  thumbColor="#fff"
                />
              </View>
            ))
          )}

          {/* Regras do estúdio */}
          <Text style={[styles.sectionTitle, { color: theme.text, marginTop: 28 }]}>
            Notificações
          </Text>
          <Text style={[styles.sectionHint, { color: theme.textSecondary }]}>
            Escolha o que você quer receber como push. As alterações entram em
            vigor em até 1 minuto.
          </Text>

          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <NotifRow
              emoji="⚠️"
              label="Aluno faltou"
              sublabel="Quando a instrutora registra que o aluno não compareceu"
              flagKey="aluno_faltou"
              notif={notif}
              savingNotif={savingNotif}
              theme={theme}
              onToggle={toggleNotif}
            />
            <NotifRow
              emoji="🔔"
              label="Aluno avisou ausência"
              sublabel="Quando o aluno avisa que não vai à aula"
              flagKey="aluno_marcou_ausencia"
              notif={notif}
              savingNotif={savingNotif}
              theme={theme}
              onToggle={toggleNotif}
            />
            <NotifRow
              emoji="🔁"
              label="Reposição agendada"
              sublabel="Quando o aluno agenda uma reposição de aula"
              flagKey="reposicao_agendada"
              notif={notif}
              savingNotif={savingNotif}
              theme={theme}
              onToggle={toggleNotif}
            />
            <NotifRow
              emoji="🔄"
              label="Substituição entre instrutoras"
              sublabel="Quando pedem/aceitam substituição de aulas no estúdio"
              flagKey="substituicao"
              notif={notif}
              savingNotif={savingNotif}
              theme={theme}
              onToggle={toggleNotif}
            />
            <NotifRow
              emoji="⏰"
              label="Plano vencendo"
              sublabel="Quando o plano do aluno está perto de vencer (você + aluno)"
              flagKey="plano_vencendo"
              notif={notif}
              savingNotif={savingNotif}
              theme={theme}
              onToggle={toggleNotif}
            />
            <NotifRow
              emoji="✅"
              label="Aula finalizada"
              sublabel="Quando uma aula é marcada como concluída pela instrutora"
              flagKey="aula_finalizada"
              notif={notif}
              savingNotif={savingNotif}
              theme={theme}
              onToggle={toggleNotif}
            />
            <NotifRow
              emoji="🎂"
              label="Aniversariantes do dia"
              sublabel="Push diário com a lista de alunos que fazem aniversário"
              flagKey="aniversariantes"
              notif={notif}
              savingNotif={savingNotif}
              theme={theme}
              onToggle={toggleNotif}
              isLast
            />
          </View>

          {/* Regras do estúdio */}
          <Text style={[styles.sectionTitle, { color: theme.text, marginTop: 28 }]}>
            Regras do estúdio
          </Text>
          <Text style={[styles.sectionHint, { color: theme.textSecondary }]}>
            Valem para reposições que os alunos solicitam ao avisar ausência.
          </Text>

          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Stepper
              label="Reposições por mês"
              sublabel="Máximo que cada aluno pode repor"
              campo="max_reposicoes_mes"
              min={0}
              max={10}
              step={1}
            />
            <Stepper
              label="Antecedência mínima"
              sublabel="Aviso de ausência para ter direito à reposição"
              campo="antecedencia_reposicao_horas"
              min={0}
              max={168}
              step={6}
              unidade="h"
            />
            <Stepper
              label="Lembrete de aula"
              sublabel="Antecedência do push que avisa o aluno da aula"
              campo="lembrete_aula_horas"
              min={0}
              max={24}
              step={1}
              unidade="h"
            />
            <Stepper
              label="Dia do pagamento"
              sublabel="Dia em que as instrutoras recebem o aviso da folha disponível"
              campo="dia_pagamento"
              min={1}
              max={31}
              step={1}
            />
            <View style={styles.regraRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.regraLabel, { color: theme.text }]}>Cobrança dos alunos</Text>
                <Text style={[styles.regraSub, { color: theme.textSecondary }]}>
                  Manual: você controla. Asaas: alunos pagam pelo app/cartão/PIX.
                </Text>
              </View>
              <Switch
                value={regras.billing_mode === 'asaas'}
                onValueChange={(v) => setRegras((p) => ({ ...p, billing_mode: v ? 'asaas' : 'manual' }))}
                trackColor={{ false: theme.border, true: theme.primary }}
                thumbColor="#fff"
              />
            </View>
          </View>

          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: theme.primary }]}
            onPress={salvarRegras}
          >
            <Text style={styles.saveBtnText}>Salvar regras</Text>
          </TouchableOpacity>

          <Text style={[styles.sectionTitle, { color: theme.text, marginTop: 30 }]}>
            TotalPass
          </Text>
          <Text style={[styles.sectionHint, { color: theme.textSecondary }]}>
            Credenciais do estúdio para receber check-ins TotalPass. As chaves são criptografadas e não são exibidas depois de salvas.
          </Text>

          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border, paddingVertical: 14 }]}>
            <Text style={[styles.regraLabel, { color: theme.text, marginBottom: 4 }]}>
              Place Code
            </Text>
            <TextInput
              style={[styles.tpInput, { color: theme.text, borderColor: theme.border }]}
              value={totalpass.place_code}
              onChangeText={(v) => setTotalpass((p) => ({ ...p, place_code: v }))}
              placeholder="Código do place na TotalPass"
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="characters"
              autoCorrect={false}
            />

            <Text style={[styles.regraLabel, { color: theme.text, marginBottom: 4 }]}>
              Place API Key
            </Text>
            <TextInput
              style={[styles.tpInput, { color: theme.text, borderColor: theme.border }]}
              value={totalpass.place_api_key}
              onChangeText={(v) => setTotalpass((p) => ({ ...p, place_api_key: v }))}
              placeholder={totalpass.configured ? 'Já configurada — preencha para trocar' : 'Cole a place_api_key'}
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />

            <Text style={[styles.regraLabel, { color: theme.text, marginBottom: 4 }]}>
              Partner API Key
            </Text>
            <TextInput
              style={[styles.tpInput, { color: theme.text, borderColor: theme.border }]}
              value={totalpass.partner_api_key}
              onChangeText={(v) => setTotalpass((p) => ({ ...p, partner_api_key: v }))}
              placeholder={totalpass.configured ? 'Já configurada — preencha para trocar' : 'Cole a partner_api_key'}
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />

            <View style={{ flexDirection: 'row', marginTop: 6, marginBottom: 12 }}>
              {['production', 'staging'].map((amb) => (
                <TouchableOpacity
                  key={amb}
                  onPress={() => setTotalpass((p) => ({ ...p, ambiente: amb }))}
                  style={[
                    styles.tpChip,
                    { borderColor: theme.border },
                    totalpass.ambiente === amb && { backgroundColor: theme.primary, borderColor: theme.primary },
                  ]}
                >
                  <Text style={{ color: totalpass.ambiente === amb ? '#fff' : theme.textSecondary, fontWeight: '600' }}>
                    {amb === 'production' ? 'Produção' : 'Staging'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={[styles.regraRow, { borderBottomWidth: 0, paddingBottom: 4 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.regraLabel, { color: theme.text }]}>Integração ativa</Text>
                <Text style={[styles.regraSub, { color: theme.textSecondary }]}>
                  {totalpass.configured ? 'Credenciais configuradas' : 'Ainda não configurado'}
                </Text>
              </View>
              <Switch
                value={totalpass.ativo}
                onValueChange={(v) => setTotalpass((p) => ({ ...p, ativo: v }))}
                trackColor={{ false: theme.border, true: theme.primary }}
                thumbColor="#fff"
              />
            </View>

            <View style={[styles.regraRow, { borderBottomWidth: 0, paddingBottom: 2 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.regraLabel, { color: theme.text }]}>Habilitar booking</Text>
                <Text style={[styles.regraSub, { color: theme.textSecondary }]}>
                  Publica as vagas abertas do estúdio para reserva na TotalPass
                </Text>
              </View>
              <Switch
                value={totalpass.booking_enabled}
                onValueChange={(v) => setTotalpass((p) => ({ ...p, booking_enabled: v }))}
                trackColor={{ false: theme.border, true: theme.primary }}
                thumbColor="#fff"
              />
            </View>

            <View style={[styles.regraRow, { borderBottomWidth: 0, paddingBottom: 4 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.regraLabel, { color: theme.text }]}>Check-in automático</Text>
                <Text style={[styles.regraSub, { color: theme.textSecondary }]}>
                  Confirma o check-in recebido da TotalPass automaticamente
                </Text>
              </View>
              <Switch
                value={totalpass.auto_confirm_checkin}
                onValueChange={(v) => setTotalpass((p) => ({ ...p, auto_confirm_checkin: v }))}
                trackColor={{ false: theme.border, true: theme.primary }}
                thumbColor="#fff"
              />
            </View>

            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: theme.primary, opacity: savingTotalpass ? 0.6 : 1 }]}
              onPress={salvarTotalpass}
              disabled={savingTotalpass}
            >
              <Text style={styles.saveBtnText}>
                {savingTotalpass ? 'Salvando...' : 'Salvar TotalPass'}
              </Text>
            </TouchableOpacity>

            {totalpass.webhook_url ? (
              <View style={{ marginTop: 14 }}>
                <Text style={[styles.regraLabel, { color: theme.text }]}>Webhook</Text>
                <Text style={{ fontSize: 10, color: theme.textSecondary, marginTop: 3 }} numberOfLines={2}>
                  {totalpass.webhook_url}
                </Text>
                <Text style={{ fontSize: 11, color: theme.textSecondary, marginTop: 4 }}>
                  {totalpass.webhook_registered_at ? 'Registrado na TotalPass' : 'Ainda não registrado'}
                </Text>
                <TouchableOpacity
                  style={[styles.tpChip, { borderColor: theme.primary, marginTop: 10, alignSelf: 'flex-start', opacity: registeringWebhook ? 0.6 : 1 }]}
                  onPress={registrarWebhook}
                  disabled={registeringWebhook}
                >
                  <Text style={{ color: theme.primary, fontWeight: '700' }}>
                    {registeringWebhook ? 'Registrando...' : 'Registrar webhook na TotalPass'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {totalpass.booking_enabled ? (
              <TouchableOpacity
                style={[styles.tpChip, { borderColor: theme.primary, marginTop: 10, alignSelf: 'flex-start', opacity: syncingBooking ? 0.6 : 1 }]}
                onPress={sincronizarBooking}
                disabled={syncingBooking}
              >
                <Text style={{ color: theme.primary, fontWeight: '700' }}>
                  {syncingBooking ? 'Sincronizando...' : 'Sincronizar vagas com TotalPass'}
                </Text>
              </TouchableOpacity>
            ) : null}

            {totalpass.booking_enabled ? (
              <TouchableOpacity
                style={[styles.tpChip, { borderColor: theme.primary, marginTop: 8, alignSelf: 'flex-start', opacity: syncingReservations ? 0.6 : 1 }]}
                onPress={sincronizarReservas}
                disabled={syncingReservations}
              >
                <Text style={{ color: theme.primary, fontWeight: '700' }}>
                  {syncingReservations ? 'Importando...' : 'Importar reservas da TotalPass'}
                </Text>
              </TouchableOpacity>
            ) : null}

            <View style={{ marginTop: 16 }}>
              <Text style={[styles.regraLabel, { color: theme.text }]}>Planos TotalPass</Text>
              <Text style={[styles.regraSub, { color: theme.textSecondary, marginBottom: 8 }]}>
                Defina o valor de repasse por check-in de cada plano.
              </Text>
              <TouchableOpacity
                style={[styles.tpChip, { borderColor: theme.primary, alignSelf: 'flex-start', opacity: syncingPlans ? 0.6 : 1 }]}
                onPress={sincronizarPlanos}
                disabled={syncingPlans}
              >
                <Text style={{ color: theme.primary, fontWeight: '700' }}>
                  {syncingPlans ? 'Sincronizando...' : 'Sincronizar planos'}
                </Text>
              </TouchableOpacity>
              {planosTotalpass.map((plano) => (
                <View key={plano.id} style={{ marginTop: 10 }}>
                  <Text style={{ color: theme.text, fontWeight: '600' }}>{plano.nome || plano.plan_code}</Text>
                  <Text style={{ color: theme.textSecondary, fontSize: 11 }}>
                    Código: {plano.plan_code} · ID: {plano.plan_id}
                  </Text>
                  <TextInput
                    style={[styles.tpInput, { color: theme.text, borderColor: theme.border, marginTop: 4, marginBottom: 2 }]}
                    value={String(plano.valor_repasse ?? '')}
                    onChangeText={(v) => atualizarPlano(plano.id, v)}
                    onEndEditing={(e) => salvarPlano({ ...plano, valor_repasse: e.nativeEvent.text })}
                    placeholder="Valor do repasse por check-in"
                    placeholderTextColor={theme.textSecondary}
                    keyboardType="numeric"
                  />
                  {savingPlanId === plano.id ? (
                    <Text style={{ color: theme.primary, fontSize: 10 }}>Salvando...</Text>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingBottom: 14,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 60 },
  backText: { fontSize: 16, fontWeight: '600' },
  title: { fontSize: 18, fontWeight: '700' },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 4 },
  sectionHint: { fontSize: 13, marginBottom: 14, lineHeight: 18 },
  empty: { fontSize: 14, fontStyle: 'italic', paddingVertical: 12 },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  permNome: { fontSize: 15, fontWeight: '600' },
  permEmail: { fontSize: 12, marginTop: 2 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 14 },
  regraRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  regraLabel: { fontSize: 15, fontWeight: '600' },
  regraSub: { fontSize: 12, marginTop: 2 },
  notifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  notifEmoji: { fontSize: 22, marginRight: 12 },
  notifLabel: { fontSize: 15, fontWeight: '600' },
  notifSub: { fontSize: 12, marginTop: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center' },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepBtnText: { fontSize: 20, fontWeight: '700', lineHeight: 22 },
  stepValue: { fontSize: 16, fontWeight: '700', minWidth: 52, textAlign: 'center' },
  saveBtn: {
    marginTop: 20,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
  saveBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  tpInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    marginBottom: 12,
  },
  tpChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 8,
  },
});
