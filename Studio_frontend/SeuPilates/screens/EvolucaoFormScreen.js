import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../contexts/ThemeContext';
import AuroraLayer from '../components/glass/AuroraLayer';
import { fetchDetail, fetchList, createResource } from '../services/apiService';

const POWER_HOUSE = [
  { v: 'otimo', label: 'Ótimo' },
  { v: 'bom', label: 'Bom' },
  { v: 'ruim', label: 'Ruim' },
];
const FLAGS = [
  { key: 'alongamento', label: 'Along.' },
  { key: 'fortalecimento', label: 'Fort.' },
  { key: 'mobilidade', label: 'Mob.' },
];

export default function EvolucaoFormScreen({ navigation, route }) {
  const { aluno_id, aluno_nome, matricula_plano_id, data_aula, aula_id } = route.params || {};
  const { isDarkMode, theme: baseTheme } = useTheme();
  const insets = useSafeAreaInsets();
  const theme = {
    ...baseTheme,
    success: isDarkMode ? '#32d74b' : '#34c759',
    danger: isDarkMode ? '#ff453a' : '#ff3b30',
  };

  const [mapa, setMapa] = useState({}); // { parte: {grupo, alongamento, fortalecimento, mobilidade} }
  const [dorChegadaTem, setDorChegadaTem] = useState(false);
  const [dorChegadaEscala, setDorChegadaEscala] = useState(0);
  const [dorSaidaTem, setDorSaidaTem] = useState(false);
  const [dorSaidaEscala, setDorSaidaEscala] = useState(0);
  const [powerHouse, setPowerHouse] = useState('bom');
  const [observacoes, setObservacoes] = useState('');
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [salvandoTurma, setSalvandoTurma] = useState(false);
  const [histVisible, setHistVisible] = useState(false);
  const [historico, setHistorico] = useState([]);
  const [histLoading, setHistLoading] = useState(false);

  useEffect(() => {
    (async () => {
      const res = await fetchDetail('/evolucoes/schema');
      if (res.success && res.data?.mapa_corporal) {
        setMapa(res.data.mapa_corporal);
      }
      setLoading(false);
    })();
  }, []);

  // Agrupa partes por grupo (MMII / MMSS), mantendo a ordem de entrada.
  const grupos = {};
  Object.entries(mapa).forEach(([parte, val]) => {
    const g = val.grupo || 'Outros';
    if (!grupos[g]) grupos[g] = [];
    grupos[g].push(parte);
  });

  const toggleFlag = (parte, flag) => {
    setMapa((prev) => ({
      ...prev,
      [parte]: { ...prev[parte], [flag]: !prev[parte][flag] },
    }));
  };

  const abrirHistorico = async () => {
    setHistVisible(true);
    setHistLoading(true);
    const res = await fetchList('/evolucoes/', { aluno_id });
    setHistorico(res.success && Array.isArray(res.data) ? res.data : []);
    setHistLoading(false);
  };

  const buildPayload = async () => {
    const estudioId = await AsyncStorage.getItem('@estudioId');
    return {
      aluno_id,
      matricula_plano_id,
      estudio_id: estudioId ? Number(estudioId) : undefined,
      data_sessao: data_aula || undefined,
      dor_chegada_tem: dorChegadaTem,
      dor_chegada_escala: dorChegadaTem ? dorChegadaEscala : null,
      dor_saida_tem: dorSaidaTem,
      dor_saida_escala: dorSaidaTem ? dorSaidaEscala : null,
      power_house: powerHouse,
      observacoes: observacoes.trim() || null,
      mapa_corporal: mapa,
    };
  };

  const salvar = async () => {
    setSalvando(true);
    const res = await createResource('/evolucoes/', await buildPayload());
    setSalvando(false);
    if (res.success) {
      Alert.alert('Evolução registrada ✅', `Sessão de ${aluno_nome} salva com sucesso.`, [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } else {
      Alert.alert('Erro', res.error || 'Não foi possível salvar a evolução.');
    }
  };

  const salvarTurma = () => {
    if (!aula_id) {
      Alert.alert('Turma', 'Esta evolução não está vinculada a uma aula em turma.');
      return;
    }
    Alert.alert(
      'Aplicar em toda a turma',
      'Aplicar este mesmo prontuário a todos os alunos ainda pendentes da mesma aula/horário?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Aplicar',
          onPress: async () => {
            setSalvandoTurma(true);
            const payload = await buildPayload();
            const res = await createResource('/evolucoes/turma/', { ...payload, aula_id });
            setSalvandoTurma(false);
            if (res.success) {
              Alert.alert(
                'Turma atualizada ✅',
                `Prontuário aplicado em ${res.data?.total || 0} aluno(s).`,
                [{ text: 'OK', onPress: () => navigation.goBack() }]
              );
            } else {
              Alert.alert('Erro', res.error || 'Não foi possível aplicar em toda a turma.');
            }
          },
        },
      ]
    );
  };

  const Escala = ({ valor, onChange }) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
      {Array.from({ length: 11 }).map((_, n) => (
        <TouchableOpacity
          key={n}
          style={[
            styles.escalaBtn,
            { borderColor: theme.border },
            valor === n && { backgroundColor: theme.primary, borderColor: theme.primary },
          ]}
          onPress={() => onChange(n)}
        >
          <Text style={[styles.escalaText, { color: valor === n ? '#fff' : theme.text }]}>{n}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      {isDarkMode && <AuroraLayer />}

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ width: 60 }}>
          <Text style={[styles.backText, { color: theme.primary }]}>‹ Voltar</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>Evolução</Text>
        <TouchableOpacity onPress={abrirHistorico} style={{ width: 70, alignItems: 'flex-end' }}>
          <Text style={[styles.backText, { color: theme.primary }]}>Histórico</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
            <Text style={[styles.aluno, { color: theme.text }]}>{aluno_nome}</Text>
            <Text style={[styles.sessao, { color: theme.textSecondary }]}>
              Sessão de {(data_aula || '').split('-').reverse().join('/')}
            </Text>

            {/* Dor */}
            <Text style={[styles.secao, { color: theme.text }]}>Dor</Text>
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <DorLinha
                theme={theme}
                label="Na chegada"
                tem={dorChegadaTem}
                setTem={setDorChegadaTem}
              />
              {dorChegadaTem && <Escala valor={dorChegadaEscala} onChange={setDorChegadaEscala} />}
              <View style={[styles.sep, { backgroundColor: theme.border }]} />
              <DorLinha theme={theme} label="Na saída" tem={dorSaidaTem} setTem={setDorSaidaTem} />
              {dorSaidaTem && <Escala valor={dorSaidaEscala} onChange={setDorSaidaEscala} />}
            </View>

            {/* Power house */}
            <Text style={[styles.secao, { color: theme.text }]}>Power House</Text>
            <View style={styles.chipsRow}>
              {POWER_HOUSE.map((ph) => (
                <TouchableOpacity
                  key={ph.v}
                  style={[
                    styles.chip,
                    { borderColor: theme.border },
                    powerHouse === ph.v && { backgroundColor: theme.primary, borderColor: theme.primary },
                  ]}
                  onPress={() => setPowerHouse(ph.v)}
                >
                  <Text style={[styles.chipText, { color: powerHouse === ph.v ? '#fff' : theme.text }]}>
                    {ph.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Mapa corporal */}
            <Text style={[styles.secao, { color: theme.text }]}>Mapa corporal</Text>
            {Object.entries(grupos).map(([grupo, partes]) => (
              <View key={grupo} style={{ marginBottom: 6 }}>
                <Text style={[styles.grupo, { color: theme.primary }]}>{grupo}</Text>
                {partes.map((parte) => (
                  <View
                    key={parte}
                    style={[styles.parteRow, { backgroundColor: theme.card, borderColor: theme.border }]}
                  >
                    <Text style={[styles.parteNome, { color: theme.text }]}>{parte}</Text>
                    <View style={styles.flagsRow}>
                      {FLAGS.map((f) => {
                        const on = !!mapa[parte]?.[f.key];
                        return (
                          <TouchableOpacity
                            key={f.key}
                            style={[
                              styles.flag,
                              { borderColor: theme.border },
                              on && { backgroundColor: theme.success, borderColor: theme.success },
                            ]}
                            onPress={() => toggleFlag(parte, f.key)}
                          >
                            <Text style={[styles.flagText, { color: on ? '#fff' : theme.textSecondary }]}>
                              {f.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                ))}
              </View>
            ))}

            {/* Observações */}
            <Text style={[styles.secao, { color: theme.text }]}>Observações</Text>
            <TextInput
              style={[styles.textarea, { backgroundColor: theme.card, borderColor: theme.border, color: theme.text }]}
              value={observacoes}
              onChangeText={setObservacoes}
              placeholder="Anotações da sessão…"
              placeholderTextColor={theme.textSecondary}
              multiline
            />
          </ScrollView>

          <View style={[
            styles.footer,
            {
              borderTopColor: theme.border,
              backgroundColor: theme.background,
              paddingBottom: Math.max(14, insets.bottom + 10),
            },
          ]}>
            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: theme.primary }]}
              onPress={salvar}
              disabled={salvando || salvandoTurma}
            >
              {salvando ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.saveBtnText}>Salvar evolução</Text>
              )}
            </TouchableOpacity>
            {aula_id ? (
              <TouchableOpacity
                style={[
                  styles.saveBtn,
                  {
                    backgroundColor: 'transparent',
                    borderWidth: 1,
                    borderColor: theme.primary,
                    marginTop: 8,
                  },
                ]}
                onPress={salvarTurma}
                disabled={salvando || salvandoTurma}
              >
                {salvandoTurma ? (
                  <ActivityIndicator color={theme.primary} />
                ) : (
                  <Text style={[styles.saveBtnText, { color: theme.primary }]}>
                    Aplicar em toda a turma
                  </Text>
                )}
              </TouchableOpacity>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      )}

      {/* Modal histórico (prontuário) — tela cheia, todos os dados */}
      <Modal visible={histVisible} animationType="slide" onRequestClose={() => setHistVisible(false)}>
        <View style={[styles.modalFull, { backgroundColor: theme.background }]}>
          <StatusBar style={isDarkMode ? 'light' : 'dark'} />
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <View style={{ width: 60 }} />
            <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
              Prontuário
            </Text>
            <TouchableOpacity onPress={() => setHistVisible(false)} style={{ width: 60, alignItems: 'flex-end' }}>
              <Text style={[styles.backText, { color: theme.primary }]}>Fechar</Text>
            </TouchableOpacity>
          </View>

          {histLoading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={theme.primary} />
            </View>
          ) : historico.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.emptyIcon}>📋</Text>
              <Text style={[styles.aluno, { color: theme.text, fontSize: 18 }]}>Sem histórico</Text>
              <Text style={[styles.sessao, { color: theme.textSecondary }]}>
                Nenhuma evolução registrada ainda.
              </Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
              <Text style={[styles.aluno, { color: theme.text, fontSize: 20, marginBottom: 2 }]}>
                {aluno_nome}
              </Text>
              <Text style={[styles.sessao, { color: theme.textSecondary, marginBottom: 16 }]}>
                {historico.length} {historico.length === 1 ? 'sessão registrada' : 'sessões registradas'}
              </Text>

              {historico.map((h) => {
                const partes = partesComTrabalho(h.mapa_corporal);
                return (
                  <View
                    key={h.id}
                    style={[styles.histCard, { borderColor: theme.border, backgroundColor: theme.card }]}
                  >
                    <View style={styles.histTopo}>
                      <Text style={[styles.histData, { color: theme.text }]}>
                        {(h.data_sessao || '').split('-').reverse().join('/')}
                      </Text>
                      {h.power_house ? (
                        <View style={[styles.phBadge, { backgroundColor: theme.primary + '22' }]}>
                          <Text style={[styles.phBadgeText, { color: theme.primary }]}>
                            Power House: {phLabel(h.power_house)}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    {/* Dor */}
                    <View style={styles.histLinha}>
                      <Text style={[styles.histRotulo, { color: theme.textSecondary }]}>Dor na chegada</Text>
                      <Text style={[styles.histValor, { color: h.dor_chegada_tem ? theme.danger : theme.success }]}>
                        {h.dor_chegada_tem ? `${h.dor_chegada_escala ?? '-'}/10` : 'Sem dor'}
                      </Text>
                    </View>
                    <View style={styles.histLinha}>
                      <Text style={[styles.histRotulo, { color: theme.textSecondary }]}>Dor na saída</Text>
                      <Text style={[styles.histValor, { color: h.dor_saida_tem ? theme.danger : theme.success }]}>
                        {h.dor_saida_tem ? `${h.dor_saida_escala ?? '-'}/10` : 'Sem dor'}
                      </Text>
                    </View>

                    {/* Mapa corporal trabalhado */}
                    <View style={[styles.histSep, { backgroundColor: theme.border }]} />
                    <Text style={[styles.histSecao, { color: theme.text }]}>Mapa corporal</Text>
                    {partes.length === 0 ? (
                      <Text style={[styles.histRotulo, { color: theme.textSecondary }]}>
                        Nenhuma região trabalhada.
                      </Text>
                    ) : (
                      partes.map((p) => (
                        <View key={p.parte} style={styles.mapaRow}>
                          <Text style={[styles.mapaParte, { color: theme.text }]}>
                            {p.grupo ? `${p.grupo} · ` : ''}{p.parte}
                          </Text>
                          <View style={styles.mapaTags}>
                            {p.tags.map((t) => (
                              <View key={t} style={[styles.mapaTag, { backgroundColor: theme.success + '22' }]}>
                                <Text style={[styles.mapaTagText, { color: theme.success }]}>{t}</Text>
                              </View>
                            ))}
                          </View>
                        </View>
                      ))
                    )}

                    {/* Observações */}
                    {h.observacoes ? (
                      <>
                        <View style={[styles.histSep, { backgroundColor: theme.border }]} />
                        <Text style={[styles.histSecao, { color: theme.text }]}>Observações</Text>
                        <Text style={[styles.histObs, { color: theme.text }]}>{h.observacoes}</Text>
                      </>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
  );
}

const PH_LABEL = { otimo: 'Ótimo', bom: 'Bom', ruim: 'Ruim' };
const phLabel = (v) => PH_LABEL[v] || v || '-';

// Extrai do mapa_corporal só as regiões que tiveram algum trabalho marcado,
// com as tags (Alongamento/Fortalecimento/Mobilidade) que foram ativadas.
function partesComTrabalho(mapa) {
  if (!mapa || typeof mapa !== 'object') return [];
  const out = [];
  Object.entries(mapa).forEach(([parte, val]) => {
    if (!val || typeof val !== 'object') return;
    const tags = [];
    if (val.alongamento) tags.push('Alongamento');
    if (val.fortalecimento) tags.push('Fortalecimento');
    if (val.mobilidade) tags.push('Mobilidade');
    if (tags.length) out.push({ parte, grupo: val.grupo || '', tags });
  });
  return out;
}

function DorLinha({ theme, label, tem, setTem }) {
  return (
    <View style={styles.dorLinha}>
      <Text style={[styles.dorLabel, { color: theme.text }]}>{label}</Text>
      <View style={styles.simNao}>
        {[{ v: true, t: 'Sim' }, { v: false, t: 'Não' }].map((o) => (
          <TouchableOpacity
            key={o.t}
            style={[
              styles.simNaoBtn,
              { borderColor: theme.border },
              tem === o.v && { backgroundColor: theme.primary, borderColor: theme.primary },
            ]}
            onPress={() => setTem(o.v)}
          >
            <Text style={[styles.simNaoText, { color: tem === o.v ? '#fff' : theme.text }]}>{o.t}</Text>
          </TouchableOpacity>
        ))}
      </View>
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
  backText: { fontSize: 15, fontWeight: '600' },
  title: { fontSize: 18, fontWeight: '700', flex: 1, textAlign: 'center' },
  aluno: { fontSize: 22, fontWeight: '800' },
  sessao: { fontSize: 13, marginTop: 2 },
  secao: { fontSize: 16, fontWeight: '700', marginTop: 22, marginBottom: 10 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 14 },
  sep: { height: StyleSheet.hairlineWidth, marginVertical: 12 },
  dorLinha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dorLabel: { fontSize: 15, fontWeight: '600' },
  simNao: { flexDirection: 'row' },
  simNaoBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 7, marginLeft: 8 },
  simNaoText: { fontSize: 14, fontWeight: '600' },
  escalaBtn: {
    width: 38, height: 38, borderRadius: 19, borderWidth: 1,
    justifyContent: 'center', alignItems: 'center', marginRight: 8,
  },
  escalaText: { fontSize: 15, fontWeight: '700' },
  chipsRow: { flexDirection: 'row' },
  chip: { flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginRight: 10 },
  chipText: { fontSize: 15, fontWeight: '700' },
  grupo: { fontSize: 13, fontWeight: '800', letterSpacing: 1, marginTop: 8, marginBottom: 6 },
  parteRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12, marginBottom: 8,
  },
  parteNome: { fontSize: 14, fontWeight: '600', flex: 1 },
  flagsRow: { flexDirection: 'row' },
  flag: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 6, marginLeft: 6 },
  flagText: { fontSize: 12, fontWeight: '700' },
  textarea: {
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14,
    minHeight: 100, textAlignVertical: 'top', fontSize: 15,
  },
  footer: { padding: 14, borderTopWidth: StyleSheet.hairlineWidth },
  saveBtn: { borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  modalFull: { flex: 1 },
  emptyIcon: { fontSize: 44, marginBottom: 12 },
  histCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 16, marginBottom: 12 },
  histTopo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  histData: { fontSize: 17, fontWeight: '800' },
  phBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  phBadgeText: { fontSize: 12, fontWeight: '700' },
  histLinha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  histRotulo: { fontSize: 13 },
  histValor: { fontSize: 14, fontWeight: '700' },
  histSep: { height: StyleSheet.hairlineWidth, marginVertical: 12 },
  histSecao: { fontSize: 14, fontWeight: '800', marginBottom: 8 },
  mapaRow: { marginBottom: 10 },
  mapaParte: { fontSize: 14, fontWeight: '600', marginBottom: 5 },
  mapaTags: { flexDirection: 'row', flexWrap: 'wrap' },
  mapaTag: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, marginRight: 6, marginBottom: 6 },
  mapaTagText: { fontSize: 11, fontWeight: '700' },
  histObs: { fontSize: 14, lineHeight: 20, fontStyle: 'italic' },
});
