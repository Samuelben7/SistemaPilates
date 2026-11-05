import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchDetail, resolveFotoUrl } from '../services/apiService';

const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const fmt = (v) => `R$ ${Number(v || 0).toFixed(2)}`;
const hhmm = (t) => (t || '').slice(0, 5);

export default function MeusPagamentosScreen({ navigation }) {
  const { isDarkMode, theme } = useTheme();
  // `theme.success`/`theme.danger` não existem no ThemeContext global.
  // Usa a cor de texto do tema: preto no claro, branco no escuro.
  const valueColor = isDarkMode ? '#ffffff' : '#1c1c1e';
  const dangerColor = isDarkMode ? '#ff453a' : '#ff3b30';
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [userId, setUserId] = useState(null);
  const [mes, setMes] = useState(new Date().getMonth() + 1);
  const [ano, setAno] = useState(new Date().getFullYear());
  const [data, setData] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const id = await AsyncStorage.getItem('@userId');
      setUserId(id);
      if (!id) return;
      // Meus Pagamentos sempre abre no mês atual; a navegação anterior/próxima
      // continua permitindo consultar outros meses manualmente.
      const res = await fetchDetail(
        `/financeiro/meu-relatorio/?instrutora_id=${id}&mes=${mes}&ano=${ano}`
      );
      setData(res.success ? res.data : null);
    } catch (e) {
      console.log('Erro meus pagamentos:', e);
      setData(null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [mes, ano]);

  // Ao entrar na tela, sempre volta para o mês atual (Novembro, por exemplo).
  // As setas continuam permitindo consultar meses anteriores.
  useFocusEffect(
    useCallback(() => {
      const agora = new Date();
      setMes(agora.getMonth() + 1);
      setAno(agora.getFullYear());
      setLoading(true);
    }, [])
  );

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const mudarMes = (delta) => {
    let m = mes + delta;
    let a = ano;
    if (m < 1) { m = 12; a -= 1; }
    if (m > 12) { m = 1; a += 1; }
    setMes(m); setAno(a); setLoading(true);
  };

  const gerarPdf = async () => {
    if (!data) return;
    const estudo = data.estudio?.nome || 'mova';
    const instrutora = data.instrutora?.nome || 'Instrutora';
    const logoUrl = data.estudio?.logo_url ? resolveFotoUrl(data.estudio.logo_url) : '';
    const logoHtml = logoUrl ? `<img src="${logoUrl}" style="width:64px;height:64px;object-fit:contain;border-radius:10px;" />` : '';
    const STATUS_FALLBACK = {
      finalizada: ['Realizada', 'Aula realizada — valor pago'],
      nao_compareceu: ['Falta da aluna', 'Aluna faltou — valor não pago'],
      ausencia_justificada: ['Falta justificada', 'Falta justificada da aluna — valor não pago'],
      ausencia_profissional: ['Falta da instrutora', 'Instrutora faltou — valor não pago'],
      confirmado: ['Confirmada', 'Presença confirmada — aguardando finalização'],
      aguardando: ['Aguardando', 'Aula aguardando finalização'],
    };
    const motivo = (a) => {
      if (a.motivo_valor || a.motivo) return a.motivo_valor || a.motivo;
      return STATUS_FALLBACK[a.status]?.[1] || '';
    };
    const rows = (data.aulas || []).map((a) => {
      const tipo = a.reposicao ? ' (reposição)' : a.eh_substituicao ? ' (substituição)' : '';
      const status = a.status_label || STATUS_FALLBACK[a.status]?.[0] || '';
      return `
      <tr>
        <td>${a.data || ''}</td>
        <td>${hhmm(a.horario_inicio)}–${hhmm(a.horario_fim)}</td>
        <td>${a.aluno_nome || a.aluno || ''}${tipo}
          ${status ? `<div style="font-size:9px;font-weight:bold;color:#b42318;">${status}</div>` : ''}
          ${motivo(a) ? `<div style="font-size:9px;color:#666;">${motivo(a)}</div>` : ''}
        </td>
        <td>${a.percentual ?? '-'}%</td>
        <td style="text-align:right">${fmt(a.valor_instrutora)}</td>
      </tr>`;
    }).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      body{font-family:Arial;padding:24px;color:#222}h1{color:#7c3aed}
      table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #ddd;padding:6px;font-size:11px}
      th{background:#7c3aed;color:#fff;text-align:left}.total{font-size:18px;font-weight:bold;margin-top:18px;color:#7c3aed}
    </style></head><body>
      <div style="text-align:center;margin-bottom:16px;">
        ${logoHtml}
        <h1 style="margin:8px 0 4px;">${estudo}</h1>
        <p style="margin:0;"><strong>${instrutora}</strong><br/>Competência: ${MESES[mes-1]}/${ano}</p>
      </div>
      <table><thead><tr><th>Data</th><th>Horário</th><th>Aluno</th><th>%</th><th>Valor</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="total">Total a receber: ${fmt(data.resumo?.total_valor)}</p>
    </body></html>`;
    try {
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Pagamentos ${MESES[mes-1]}-${ano}`, UTI: 'com.adobe.pdf' });
      } else {
        Alert.alert('PDF gerado', uri);
      }
    } catch (e) {
      Alert.alert('Erro', e?.message || 'Falha ao gerar PDF');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {isDarkMode && <AuroraLayer />}
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <View style={[styles.header, { backgroundColor: theme.card }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 8 }}>
          <Text style={{ fontSize: 26, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Meus Pagamentos</Text>
        <View style={{ width: 40 }} />
      </View>
      {loading ? (
        <View style={styles.center}><ActivityIndicator size="large" color={theme.primary} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 80 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); carregar(); }} />}
        >
          <View style={styles.monthRow}>
            <TouchableOpacity onPress={() => mudarMes(-1)} style={[styles.navBtn, { borderColor: theme.border }]}>
              <Text style={{ color: theme.primary, fontSize: 20 }}>‹</Text>
            </TouchableOpacity>
            <Text style={[styles.month, { color: theme.text }]}>{MESES[mes-1]} / {ano}</Text>
            <TouchableOpacity onPress={() => mudarMes(1)} style={[styles.navBtn, { borderColor: theme.border }]}>
              <Text style={{ color: theme.primary, fontSize: 20 }}>›</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.cardLabel, { color: theme.textSecondary }]}>TOTAL A RECEBER</Text>
            <Text style={[styles.total, { color: valueColor }]}>{fmt(data?.resumo?.total_valor)}</Text>
            <Text style={[styles.sub, { color: theme.textSecondary }]}>
              {data?.resumo?.total_aulas || 0} aula(s) • {data?.instrutora?.percentual ?? '-'}% aulas • {data?.instrutora?.percentual_totalpass ?? 0}% TotalPass
            </Text>
          </View>

          <TouchableOpacity style={[styles.pdfBtn, { backgroundColor: theme.primary }]} onPress={gerarPdf} disabled={!data}>
            <Text style={styles.pdfText}>Baixar / compartilhar PDF</Text>
          </TouchableOpacity>

          <Text style={[styles.section, { color: theme.text }]}>Aulas do período</Text>
          {(data?.aulas || []).length === 0 ? (
            <Text style={[styles.empty, { color: theme.textSecondary }]}>Nenhuma aula finalizada neste mês.</Text>
          ) : data.aulas.map((a, i) => (
            <View key={i} style={[styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>{a.data} • {hhmm(a.horario_inicio)}–{hhmm(a.horario_fim)}</Text>
                <Text style={[styles.rowSub, { color: theme.textSecondary }]}>{a.aluno_nome || a.aluno || 'Aluno'}{a.eh_substituicao ? ' • substituição' : ''}{a.reposicao ? ' • reposição' : ''}</Text>
                {a.status_label ? (
                  <Text style={{ fontSize: 11, fontWeight: '700', marginTop: 2, color: /falta|ausência|ausencia/i.test(a.status || '') ? dangerColor : theme.textSecondary }}>
                    {a.status_label}
                  </Text>
                ) : null}
                {(a.motivo_valor || a.motivo) ? (
                  <Text style={{ fontSize: 10, marginTop: 1, color: theme.textSecondary }}>{a.motivo_valor || a.motivo}</Text>
                ) : null}
              </View>
              <Text style={{ color: valueColor, fontWeight: '700' }}>{fmt(a.valor_instrutora)}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingTop: 52, paddingBottom: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  navBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  month: { fontSize: 18, fontWeight: '700' },
  card: { borderRadius: 16, borderWidth: 1, padding: 20, alignItems: 'center', marginBottom: 14 },
  cardLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  total: { fontSize: 30, fontWeight: '800', marginTop: 6 },
  sub: { marginTop: 6, fontSize: 13 },
  pdfBtn: { borderRadius: 14, paddingVertical: 15, alignItems: 'center', marginBottom: 22 },
  pdfText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  section: { fontSize: 17, fontWeight: '700', marginBottom: 10 },
  empty: { padding: 20, textAlign: 'center' },
  row: { borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 8, flexDirection: 'row', alignItems: 'center' },
  rowTitle: { fontSize: 14, fontWeight: '600' },
  rowSub: { fontSize: 12, marginTop: 3 },
});
