import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import Avatar from '../components/Avatar';
import { fetchList, fetchDetail, createResource, apiPost } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const STATUS_INFO = {
  aberta: { txt: 'Em aberto', cor: '#0a84ff' },
  pendente: { txt: 'Aguardando', cor: '#ff9f0a' },
  aceita: { txt: 'Aceita', cor: '#30d158' },
  recusada: { txt: 'Recusada', cor: '#ff453a' },
  cancelada: { txt: 'Cancelada', cor: '#8e8e93' },
};

// Substituição entre instrutoras. Dona atribui direto (fica "aceita"); instrutora
// pede em aberto (todas) ou direto p/ uma colega. Aceitar/recusar/cancelar.
export default function SubstituicaoScreen({ navigation }) {
  const { isDarkMode, toggleTheme, theme } = useTheme();

  const [tipo, setTipo] = useState(null);
  const [meuId, setMeuId] = useState(null);
  const [instrutoras, setInstrutoras] = useState([]);
  const [lista, setLista] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [acaoKey, setAcaoKey] = useState(null);

  // Form
  const [dataSel, setDataSel] = useState(null); // 'YYYY-MM-DD'
  const [horariosSel, setHorariosSel] = useState([]); // um ou mais horários
  const [origemSel, setOrigemSel] = useState(null); // só dona
  const [substitutaSel, setSubstitutaSel] = useState(null); // null = em aberto
  const [agendaOrigem, setAgendaOrigem] = useState([]); // agenda real da instrutora de origem

  const isDona = tipo === 'estudio';

  // Carrega a agenda real da instrutora de origem (dias + horários que ela atende).
  const carregarAgendaOrigem = async (instrutoraId) => {
    setAgendaOrigem([]);
    setDataSel(null);
    setHorariosSel([]);
    if (!instrutoraId) return;
    const res = await fetchDetail(`/instrutoras/${instrutoraId}/agenda_completa/`);
    setAgendaOrigem(res.success ? (res.data?.agenda || []) : []);
  };

  // Próximos 28 dias que a instrutora de origem realmente atende (com horários reais).
  const diasComAula = React.useMemo(() => {
    const map = {};
    for (const d of agendaOrigem) map[d.dia_semana] = d.horarios || [];
    const out = [];
    const hoje = new Date();
    for (let i = 0; i < 28; i++) {
      const dt = new Date(hoje);
      dt.setDate(hoje.getDate() + i);
      const wd = (dt.getDay() + 6) % 7; // 0=Seg..6=Dom (igual ao backend)
      const horarios = map[wd];
      if (horarios && horarios.length > 0) {
        const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        out.push({ iso, dia: DIAS[dt.getDay()], num: dt.getDate(), horarios });
      }
    }
    return out;
  }, [agendaOrigem]);

  const carregar = useCallback(async () => {
    try {
      const kv = Object.fromEntries(await AsyncStorage.multiGet(['@userTipo', '@userId', '@estudioId']));
      setTipo(kv['@userTipo'] || '');
      setMeuId(kv['@userId'] || null);
      const eid = kv['@estudioId'];
      const [instRes, listRes] = await Promise.all([
        fetchList(API_ENDPOINTS.INSTRUTORAS.BASE, eid ? { estudio_id: eid } : null),
        fetchDetail('/substituicoes/'),
      ]);
      setInstrutoras(instRes.success ? (instRes.data || []) : []);
      setLista(listRes.success && Array.isArray(listRes.data) ? listRes.data : []);
      // Instrutora: a origem é ela mesma → já carrega a agenda real dela.
      if ((kv['@userTipo'] || '') === 'instrutora' && kv['@userId']) {
        carregarAgendaOrigem(kv['@userId']);
      }
    } catch (e) {
      console.log('Erro substituições:', e?.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const nomeInstr = (i) => `${i.first_name || ''} ${i.last_name || ''}`.trim() || i.email;

  const criar = async () => {
    if (isDona && !origemSel) {
      Alert.alert('Escolha a instrutora', 'Selecione quem será substituída.');
      return;
    }
    if (!dataSel) {
      Alert.alert('Escolha o dia', 'Selecione um dia/horário da agenda dela.');
      return;
    }
    setEnviando(true);
    const base = { data: dataSel };
    if (isDona) base.instrutora_origem_id = Number(origemSel);
    if (substitutaSel) base.instrutora_substituta_id = Number(substitutaSel);

    // Dia todo = 1 pedido sem horário; senão, 1 pedido por horário selecionado.
    // Cada pedido aceito vira uma cobertura independente e o financeiro respeita
    // exatamente os slots aceitos.
    const bodies = horariosSel.length > 0
      ? horariosSel.map((h) => ({ ...base, horario_inicio: h.inicio, horario_fim: h.fim }))
      : [base];

    let sucessos = 0;
    let ultimoErro = null;
    for (const body of bodies) {
      const res = await createResource('/substituicoes/', body);
      if (res.success) sucessos += 1;
      else ultimoErro = res.error;
    }
    setEnviando(false);
    if (sucessos > 0) {
      Alert.alert(
        'Substituição criada ✅',
        sucessos === 1
          ? 'Pedido enviado.'
          : `${sucessos} pedidos enviados (um por horário).`
      );
      setDataSel(null);
      setHorariosSel([]);
      setSubstitutaSel(null);
      if (isDona) {
        setOrigemSel(null);
        setAgendaOrigem([]);
      }
      carregar();
    } else {
      Alert.alert('Ops', ultimoErro || 'Não foi possível criar.');
    }
  };

  const agir = async (id, acao) => {
    setAcaoKey(`${id}-${acao}`);
    const res = await apiPost(`/substituicoes/${id}/${acao}/`, {});
    setAcaoKey(null);
    if (res.success) {
      carregar();
    } else {
      Alert.alert('Ops', res.error || 'Não foi possível concluir.');
    }
  };

  const cardGlass = isDarkMode
    ? { backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(168,85,247,0.28)' }
    : { backgroundColor: theme.card };

  // Opções de substituta (todas menos a origem selecionada / menos eu).
  const opcoesSubstituta = instrutoras.filter((i) => {
    if (isDona) return String(i.id) !== String(origemSel);
    return String(i.id) !== String(meuId);
  });

  const fmtData = (iso) => {
    const [, m, d] = (iso || '').split('-');
    return d && m ? `${d}/${m}` : iso;
  };
  const hhmm = (t) => (t || '').slice(0, 5);

  // Ações disponíveis por item (do ponto de vista do usuário).
  const acoesDoItem = (item) => {
    const souOrigem = String(item.instrutora_origem_id) === String(meuId);
    const souSubstituta = String(item.instrutora_substituta_id) === String(meuId);
    const podeAceitar =
      tipo === 'instrutora' &&
      !souOrigem &&
      (item.status === 'aberta' || (item.status === 'pendente' && souSubstituta));
    const podeRecusar = tipo === 'instrutora' && item.status === 'pendente' && souSubstituta;
    const podeCancelar =
      (isDona || souOrigem) && ['aberta', 'pendente', 'aceita'].includes(item.status);
    return { podeAceitar, podeRecusar, podeCancelar };
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {isDarkMode && <AuroraLayer />}
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />

      <View style={[styles.header, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : theme.card }]}>
        <TouchableOpacity style={styles.headerBtn} onPress={() => navigation.goBack()}>
          <Text style={{ fontSize: 28, color: theme.text }}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Substituições</Text>
        <TouchableOpacity style={styles.headerBtn} onPress={toggleTheme}>
          <Text style={{ fontSize: 20 }}>{isDarkMode ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); carregar(); }} tintColor={theme.primary} colors={[theme.primary]} />}
        >
          {/* Nova substituição (dona ou instrutora) */}
          {(isDona || tipo === 'instrutora') && (
            <View style={[styles.card, cardGlass]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>
                {isDona ? 'Escalar substituição' : 'Pedir substituição'}
              </Text>

              {/* Origem (só dona) — primeiro, pra carregar a agenda real dela */}
              {isDona && (
                <>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>Quem será substituída</Text>
                  <View style={styles.instrRow}>
                    {instrutoras.map((i) => {
                      const sel = String(origemSel) === String(i.id);
                      return (
                        <TouchableOpacity
                          key={i.id}
                          style={[styles.instrChip, { borderColor: sel ? theme.primary : theme.border, backgroundColor: sel ? theme.primary + '22' : 'transparent' }]}
                          onPress={() => {
                            setOrigemSel(i.id);
                            carregarAgendaOrigem(i.id);
                            if (String(substitutaSel) === String(i.id)) setSubstitutaSel(null);
                          }}
                        >
                          <Avatar foto={i.foto_perfil_url} nome={nomeInstr(i)} size={28} color={theme.primary} />
                          <Text style={[styles.instrChipTxt, { color: theme.text }]} numberOfLines={1}>{nomeInstr(i)}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              {/* Dia + horário REAIS da agenda da instrutora de origem */}
              <Text style={[styles.label, { color: theme.textSecondary }]}>
                {isDona ? 'Dia e horário (agenda dela)' : 'Seu dia e horário'}
              </Text>
              {isDona && !origemSel ? (
                <Text style={[styles.hintInline, { color: theme.textSecondary }]}>
                  Escolha a instrutora acima para ver a agenda real dela.
                </Text>
              ) : diasComAula.length === 0 ? (
                <Text style={[styles.hintInline, { color: theme.textSecondary }]}>
                  Sem aulas nos próximos 28 dias.
                </Text>
              ) : (
                diasComAula.map((d) => (
                  <View key={d.iso} style={styles.diaAgendaRow}>
                    <Text style={[styles.diaAgendaLabel, { color: theme.text }]}>
                      {d.dia} {d.num}
                    </Text>
                    <View style={styles.horariosWrap}>
                      <TouchableOpacity
                        style={[styles.horarioChip, { borderColor: dataSel === d.iso && horariosSel.length === 0 ? theme.primary : theme.border, backgroundColor: dataSel === d.iso && horariosSel.length === 0 ? theme.primary + '22' : 'transparent' }]}
                        onPress={() => { setDataSel(d.iso); setHorariosSel([]); }}
                      >
                        <Text style={[styles.horarioChipTxt, { color: dataSel === d.iso && horariosSel.length === 0 ? theme.primary : theme.textSecondary }]}>Dia todo</Text>
                      </TouchableOpacity>
                      {d.horarios.map((h) => {
                        const sel = dataSel === d.iso && horariosSel.some(x => x.inicio === h.inicio);
                        return (
                          <TouchableOpacity
                            key={h.inicio}
                            style={[styles.horarioChip, { borderColor: sel ? theme.primary : theme.border, backgroundColor: sel ? theme.primary + '22' : 'transparent' }]}
                            onPress={() => {
                              setDataSel(d.iso);
                              setHorariosSel(prev => sel
                                ? prev.filter(x => x.inicio !== h.inicio)
                                : [...prev, { inicio: h.inicio, fim: h.fim }]);
                            }}
                          >
                            <Text style={[styles.horarioChipTxt, { color: sel ? theme.primary : theme.text }]}>{hhmm(h.inicio)}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                ))
              )}

              {/* Substituta (opcional) */}
              <Text style={[styles.label, { color: theme.textSecondary, marginTop: 14 }]}>
                {isDona ? 'Substituta' : 'Substituta (opcional)'}
              </Text>
              <View style={styles.instrRow}>
                <TouchableOpacity
                  style={[styles.instrChip, { borderColor: !substitutaSel ? theme.primary : theme.border, backgroundColor: !substitutaSel ? theme.primary + '22' : 'transparent' }]}
                  onPress={() => setSubstitutaSel(null)}
                >
                  <Text style={[styles.instrChipTxt, { color: theme.text }]}>🌐 Em aberto</Text>
                </TouchableOpacity>
                {opcoesSubstituta.map((i) => {
                  const sel = String(substitutaSel) === String(i.id);
                  return (
                    <TouchableOpacity
                      key={i.id}
                      style={[styles.instrChip, { borderColor: sel ? theme.primary : theme.border, backgroundColor: sel ? theme.primary + '22' : 'transparent' }]}
                      onPress={() => setSubstitutaSel(i.id)}
                    >
                      <Avatar foto={i.foto_perfil_url} nome={nomeInstr(i)} size={28} color={theme.primary} />
                      <Text style={[styles.instrChipTxt, { color: theme.text }]} numberOfLines={1}>{nomeInstr(i)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Aviso de lotação (só instrutora, que não pode furar turma cheia) */}
              {!isDona && (
                <Text style={[styles.aviso, { color: theme.warning || '#ff9f0a' }]}>
                  ⚠️ Se a colega já estiver com a turma cheia nesse horário, ela não poderá
                  aceitar — só a dona pode escalar (exceção).
                </Text>
              )}

              <TouchableOpacity style={[styles.criarBtn, { backgroundColor: theme.primary }]} disabled={enviando} onPress={criar}>
                {enviando ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.criarBtnTxt}>
                    {isDona ? (substitutaSel ? 'Escalar' : 'Deixar em aberto') : (substitutaSel ? 'Pedir à colega' : 'Pedir em aberto')}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* Lista de substituições */}
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            {isDona ? 'Substituições do estúdio' : 'Minhas substituições'}
          </Text>
          {lista.length === 0 ? (
            <View style={[styles.card, cardGlass]}>
              <Text style={[styles.empty, { color: theme.textSecondary }]}>Nenhuma substituição por aqui.</Text>
            </View>
          ) : (
            lista.map((item) => {
              const st = STATUS_INFO[item.status] || STATUS_INFO.aberta;
              const { podeAceitar, podeRecusar, podeCancelar } = acoesDoItem(item);
              return (
                <View key={item.id} style={[styles.card, cardGlass]}>
                  <View style={styles.itemHead}>
                    <Text style={[styles.itemData, { color: theme.text }]}>
                      📅 {fmtData(item.data)}
                      {item.horario_inicio ? `  ⏰ ${hhmm(item.horario_inicio)}` : '  (dia todo)'}
                    </Text>
                    <View style={[styles.stBadge, { backgroundColor: st.cor + '22' }]}>
                      <Text style={[styles.stBadgeTxt, { color: st.cor }]}>{st.txt}</Text>
                    </View>
                  </View>
                  <Text style={[styles.itemLinha, { color: theme.text }]}>
                    {item.instrutora_origem_nome}
                    <Text style={{ color: theme.textSecondary }}>  →  </Text>
                    {item.instrutora_substituta_nome || 'em aberto'}
                  </Text>
                  {!!item.observacao && (
                    <Text style={[styles.itemObs, { color: theme.textSecondary }]}>“{item.observacao}”</Text>
                  )}

                  {(podeAceitar || podeRecusar || podeCancelar) && (
                    <View style={styles.acoes}>
                      {podeAceitar && (
                        <TouchableOpacity style={[styles.acaoBtn, { backgroundColor: '#30d158' }]} disabled={acaoKey === `${item.id}-aceitar`} onPress={() => agir(item.id, 'aceitar')}>
                          {acaoKey === `${item.id}-aceitar` ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.acaoTxt}>Aceitar</Text>}
                        </TouchableOpacity>
                      )}
                      {podeRecusar && (
                        <TouchableOpacity style={[styles.acaoBtn, styles.acaoGhost, { borderColor: '#ff453a' }]} disabled={acaoKey === `${item.id}-recusar`} onPress={() => agir(item.id, 'recusar')}>
                          <Text style={[styles.acaoTxt, { color: '#ff453a' }]}>Recusar</Text>
                        </TouchableOpacity>
                      )}
                      {podeCancelar && (
                        <TouchableOpacity style={[styles.acaoBtn, styles.acaoGhost, { borderColor: theme.textSecondary }]} disabled={acaoKey === `${item.id}-cancelar`} onPress={() => agir(item.id, 'cancelar')}>
                          <Text style={[styles.acaoTxt, { color: theme.textSecondary }]}>Cancelar</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              );
            })
          )}

          <View style={{ height: 60 }} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingTop: 60, paddingBottom: 16 },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: 'bold' },
  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 20 },
  card: { borderRadius: 16, padding: 16, marginBottom: 14 },
  cardTitle: { fontSize: 17, fontWeight: 'bold', marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 8 },
  hintInline: { fontSize: 13, marginBottom: 8, fontStyle: 'italic' },
  diaAgendaRow: { marginBottom: 12 },
  diaAgendaLabel: { fontSize: 14, fontWeight: '700', marginBottom: 6 },
  horariosWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  horarioChip: { borderWidth: 1.5, borderRadius: 12, paddingVertical: 7, paddingHorizontal: 12 },
  horarioChipTxt: { fontSize: 13, fontWeight: '700' },
  aviso: { fontSize: 12.5, marginTop: 12, lineHeight: 17 },
  instrRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  instrChip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1.5, borderRadius: 20, paddingVertical: 6, paddingHorizontal: 10, maxWidth: 170 },
  instrChipTxt: { fontSize: 13, fontWeight: '600' },
  criarBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  criarBtnTxt: { color: '#fff', fontSize: 15, fontWeight: '700' },
  sectionTitle: { fontSize: 17, fontWeight: 'bold', marginBottom: 12, marginTop: 6 },
  empty: { fontSize: 14, textAlign: 'center' },
  itemHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  itemData: { fontSize: 15, fontWeight: '700' },
  stBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  stBadgeTxt: { fontSize: 12, fontWeight: '700' },
  itemLinha: { fontSize: 15, fontWeight: '600' },
  itemObs: { fontSize: 13, marginTop: 6, fontStyle: 'italic' },
  acoes: { flexDirection: 'row', gap: 10, marginTop: 14 },
  acaoBtn: { borderRadius: 10, paddingVertical: 9, paddingHorizontal: 18, alignItems: 'center' },
  acaoGhost: { backgroundColor: 'transparent', borderWidth: 1.5 },
  acaoTxt: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
