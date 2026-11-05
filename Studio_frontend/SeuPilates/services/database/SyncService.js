/**
 * ==========================================
 * SYNC SERVICE
 * ==========================================
 *
 * Sincroniza dados da API para o SQLite local
 * Mantém dados offline disponíveis
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import databaseService from './DatabaseService';
import { SYNC_ENTITIES } from './schema';
import { fetchList } from '../apiService';
import { API_ENDPOINTS } from '../../config/api';

class SyncService {
  // Tenancy: estúdio atual (pra escopar os fetches e o cache local).
  async _estudioId() {
    const eid = await AsyncStorage.getItem('@estudioId');
    return eid ? { estudio_id: eid } : null;
  }

  // Limpa TODO o cache local escopado por estúdio (usado ao logar / trocar de estúdio).
  async clearStudioCache() {
    const tabelas = [
      'matriculas_plano',
      'matriculas',
      'planos',
      'atribuicoes_instrutoras',
      'dias_disponiveis',
      'horarios_disponiveis',
      'aulas_ministradas',
      'contratos_instrutoras',
    ];
    for (const t of tabelas) {
      try {
        await databaseService.db.runAsync(`DELETE FROM ${t}`);
      } catch (_) {}
    }
    // usuarios: mantém a dona logada (tipo estudio); zera alunos/instrutoras do estúdio anterior.
    try {
      await databaseService.db.runAsync("DELETE FROM usuarios WHERE tipo IN ('aluno','instrutora')");
    } catch (_) {}
    console.log('🧹 Cache local do estúdio anterior limpo');
  }

  // Se o estúdio logado mudou desde o último sync, zera o cache antes de recarregar.
  async clearCacheIfStudioChanged() {
    const eid = await AsyncStorage.getItem('@estudioId');
    const cached = await AsyncStorage.getItem('@cachedEstudioId');
    if (eid && eid !== cached) {
      await this.clearStudioCache();
      await AsyncStorage.setItem('@cachedEstudioId', eid);
    }
  }

  constructor() {
    this.isSyncing = false;
    this.syncQueue = [];
  }

  // ==========================================
  // SYNC ORCHESTRATION
  // ==========================================

  /**
   * Sincroniza todos os dados do login
   * Chamado após login bem-sucedido
   */
  async syncAllAfterLogin(loginData) {
    if (this.isSyncing) {
      console.log('⏳ Sync already in progress, skipping...');
      return;
    }

    this.isSyncing = true;
    console.log('🔄 Starting full sync after login...');

    try {
      // 0. Garantir que o banco está inicializado
      await databaseService.init();
      console.log('✅ Database initialized for sync');

      // 1. Salvar dados do usuário logado
      await this.syncUsuario(loginData.user);

      // 2. Salvar dados do estúdio
      if (loginData.estudio) {
        await this.syncEstudio(loginData.estudio);
      }

      // 3. Sync baseado no tipo de usuário
      if (loginData.user.tipo === 'estudio') {
        await this.syncEstudioData();
      } else if (loginData.user.tipo === 'instrutora') {
        await this.syncInstrutoraData(loginData.user.user_id);
      } else if (loginData.user.tipo === 'aluno') {
        await this.syncAlunoData(loginData.user.user_id);
      }

      console.log('✅ Full sync completed successfully');
    } catch (error) {
      console.error('❌ Error during full sync:', error);
      throw error;
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Sincroniza dados específicos do estúdio
   */
  async syncEstudioData() {
    // App é 100% API — o cache SQLite é opcional. Se o banco local não foi
    // inicializado, pula o sync (evita "Cannot read property 'runAsync' of null").
    if (!databaseService.db) {
      console.log('ℹ️ Sync local do estúdio pulado (app usa API direto).');
      return;
    }
    try {
      console.log('🔄 Syncing estudio data...');

      // Sincronizar em paralelo para melhor performance
      await Promise.all([
        this.syncInstrutoras(),
        this.syncAlunos(),
        this.syncDias(),
        this.syncPlanos(),
        this.syncMatriculasPlano(),
      ]);

      // Dependem dos anteriores
      await this.syncHorarios();
      await this.syncAtribuicoes();
      await this.syncMatriculas();

      console.log('✅ Estudio data synced');
    } catch (error) {
      console.error('❌ Error syncing estudio data:', error);
      throw error;
    }
  }

  /**
   * Sincroniza dados específicos da instrutora
   */
  async syncInstrutoraData(instrutoraId) {
    if (!databaseService.db) {
      console.log('ℹ️ Sync local da instrutora pulado (app usa API direto).');
      return;
    }
    try {
      console.log(`🔄 Syncing instrutora data (ID: ${instrutoraId})...`);

      // Buscar agenda completa da instrutora
      const agendaResult = await fetchList(`${API_ENDPOINTS.INSTRUTORAS.DETAIL(instrutoraId)}agenda_completa/`);

      if (agendaResult.success && agendaResult.data) {
        await this.processAgendaCompleta(instrutoraId, agendaResult.data);
      }

      console.log('✅ Instrutora data synced');
    } catch (error) {
      console.error('❌ Error syncing instrutora data:', error);
      throw error;
    }
  }

  /**
   * Sincroniza dados específicos do aluno
   */
  async syncAlunoData(alunoId) {
    // O painel do aluno (AlunoPainelScreen) é 100% via API — sem cache local.
    // Antes isto gravava em `matriculas` a partir de `/horarios/` (que não tem
    // aluno_id) e estourava "NOT NULL constraint failed: matriculas.aluno_id".
    // Mantido como no-op para não persistir dados inconsistentes no SQLite.
    console.log(`ℹ️ syncAlunoData ignorado (aluno usa API direto): ${alunoId}`);
  }

  // ==========================================
  // ENTITY-SPECIFIC SYNC FUNCTIONS
  // ==========================================

  /**
   * Sincroniza usuário atual
   */
  async syncUsuario(userData) {
    try {
      const usuario = {
        id: userData.user_id,
        email: userData.email,
        first_name: userData.first_name || '',
        last_name: userData.last_name || '',
        telefone: userData.telefone || null,
        tipo: userData.tipo,
        foto_perfil_url: userData.foto_perfil || null,
        data_nascimento: userData.data_nascimento || null,
        cpf: userData.cpf || null,
        endereco: userData.endereco || null,
        updated_at: new Date().toISOString(),
      };

      await databaseService.db.runAsync(
        `INSERT OR REPLACE INTO usuarios (id, email, first_name, last_name, telefone, tipo, foto_perfil_url, data_nascimento, cpf, endereco, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [usuario.id, usuario.email, usuario.first_name, usuario.last_name, usuario.telefone, usuario.tipo, usuario.foto_perfil_url, usuario.data_nascimento, usuario.cpf, usuario.endereco, usuario.updated_at]
      );

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.USUARIOS);
      console.log('✅ Usuario synced');
    } catch (error) {
      console.error('❌ Error syncing usuario:', error);
      throw error;
    }
  }

  /**
   * Sincroniza estúdio
   */
  async syncEstudio(estudioData) {
    try {
      const estudio = {
        id: estudioData.id,
        nome: estudioData.nome,
        cnpj: estudioData.cnpj || null,
        endereco: estudioData.endereco || null,
        logo_url: estudioData.logo_url || null,
        updated_at: new Date().toISOString(),
      };

      await databaseService.db.runAsync(
        `INSERT OR REPLACE INTO estudios (id, nome, cnpj, endereco, logo_url, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [estudio.id, estudio.nome, estudio.cnpj, estudio.endereco, estudio.logo_url, estudio.updated_at]
      );

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.ESTUDIOS);
      console.log('✅ Estudio synced');
    } catch (error) {
      console.error('❌ Error syncing estudio:', error);
      throw error;
    }
  }

  /**
   * Sincroniza instrutoras
   */
  async syncInstrutoras() {
    try {
      const result = await fetchList(API_ENDPOINTS.INSTRUTORAS.BASE, await this._estudioId());

      if (!result.success || !result.data) return;

      // Tenancy: só instrutoras do estúdio atual no cache.
      await databaseService.db.runAsync("DELETE FROM usuarios WHERE tipo = 'instrutora'");

      for (const instrutora of result.data) {
        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO usuarios (id, email, first_name, last_name, telefone, tipo, foto_perfil_url, updated_at)
           VALUES (?, ?, ?, ?, ?, 'instrutora', ?, ?)`,
          [
            instrutora.id,
            instrutora.email,
            instrutora.first_name || '',
            instrutora.last_name || '',
            instrutora.telefone || null,
            instrutora.foto_perfil_url || null,
            new Date().toISOString(),
          ]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.USUARIOS);
      console.log(`✅ ${result.data.length} instrutoras synced`);
    } catch (error) {
      console.error('❌ Error syncing instrutoras:', error);
    }
  }

  /**
   * Sincroniza alunos
   */
  async syncAlunos() {
    try {
      const result = await fetchList(API_ENDPOINTS.ALUNOS.BASE, await this._estudioId());

      if (!result.success || !result.data) return;

      // Tenancy: só alunos do estúdio atual no cache.
      await databaseService.db.runAsync("DELETE FROM usuarios WHERE tipo = 'aluno'");

      for (const aluno of result.data) {
        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO usuarios (id, email, first_name, last_name, telefone, tipo, foto_perfil_url, data_nascimento, cpf, endereco, updated_at)
           VALUES (?, ?, ?, ?, ?, 'aluno', ?, ?, ?, ?, ?)`,
          [
            aluno.id,
            aluno.email,
            aluno.first_name || '',
            aluno.last_name || '',
            aluno.telefone || null,
            aluno.foto_perfil_url || null,
            aluno.data_nascimento || null,
            aluno.cpf || null,
            aluno.endereco || null,
            new Date().toISOString(),
          ]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.USUARIOS);
      console.log(`✅ ${result.data.length} alunos synced`);
    } catch (error) {
      console.error('❌ Error syncing alunos:', error);
    }
  }

  /**
   * Sincroniza dias disponíveis
   */
  async syncDias() {
    try {
      const result = await fetchList(API_ENDPOINTS.DIAS.BASE, await this._estudioId());

      if (!result.success || !result.data) return;

      // Escopo de tenancy: o cache local só guarda os dias do estúdio atual.
      await databaseService.db.runAsync('DELETE FROM dias_disponiveis');

      for (const dia of result.data) {
        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO dias_disponiveis (id, estudio_id, dia_semana, dia_nome, ativo)
           VALUES (?, ?, ?, ?, ?)`,
          [dia.id, dia.estudio_id ?? dia.estudio, dia.dia_semana, dia.dia_nome || '', dia.ativo ? 1 : 0]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.DIAS);
      console.log(`✅ ${result.data.length} dias synced`);
    } catch (error) {
      console.error('❌ Error syncing dias:', error);
    }
  }

  /**
   * Sincroniza horários disponíveis
   */
  async syncHorarios() {
    try {
      const result = await fetchList(API_ENDPOINTS.HORARIOS.BASE, await this._estudioId());

      if (!result.success || !result.data) return;

      await databaseService.db.runAsync('DELETE FROM horarios_disponiveis');

      for (const horario of result.data) {
        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO horarios_disponiveis (id, dia_id, inicio, fim, capacidade_por_instrutora, ativo)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [horario.id, horario.dia_id ?? horario.dia, horario.inicio, horario.fim, horario.capacidade_por_instrutora || 5, horario.ativo ? 1 : 0]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.HORARIOS);
      console.log(`✅ ${result.data.length} horarios synced`);
    } catch (error) {
      console.error('❌ Error syncing horarios:', error);
    }
  }

  /**
   * Sincroniza atribuições de instrutoras
   */
  async syncAtribuicoes() {
    try {
      const result = await fetchList(API_ENDPOINTS.ATRIBUICOES.BASE);

      if (!result.success || !result.data) return;

      for (const atrib of result.data) {
        // Buscar dia_id do horário se não vier na API
        let diaId = atrib.dia_id;
        if (!diaId && atrib.horario) {
          const horario = await databaseService.findById('horarios_disponiveis', atrib.horario);
          if (horario) {
            diaId = horario.dia_id;
          }
        }

        // Pular se ainda não temos dia_id
        if (!diaId) {
          console.warn(`⚠️ Atribuição ${atrib.id} sem dia_id, pulando...`);
          continue;
        }

        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO atribuicoes_instrutoras (id, instrutora_id, horario_id, dia_id, dia_nome, horario_str, vagas_ocupadas, vagas_disponiveis, capacidade)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            atrib.id,
            atrib.instrutora,
            atrib.horario,
            diaId,
            atrib.dia_nome || '',
            atrib.horario_str || '',
            atrib.vagas_ocupadas || 0,
            atrib.vagas_disponiveis || 5,
            atrib.capacidade || 5,
          ]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.ATRIBUICOES);
      console.log(`✅ ${result.data.length} atribuicoes synced`);
    } catch (error) {
      console.error('❌ Error syncing atribuicoes:', error);
    }
  }

  /**
   * Sincroniza planos
   */
  async syncPlanos() {
    try {
      const result = await fetchList(API_ENDPOINTS.PLANOS.BASE);

      if (!result.success || !result.data) return;

      // Buscar estudio_id padrão (o primeiro do banco)
      const estudio = await databaseService.db.getFirstAsync('SELECT id FROM estudios LIMIT 1');
      const estudioIdPadrao = estudio ? estudio.id : 1;

      for (const plano of result.data) {
        // Usar estudio_id da API ou o padrão
        const estudioId = plano.estudio || estudioIdPadrao;

        if (!estudioId) {
          console.warn(`⚠️ Plano ${plano.id} sem estudio_id, pulando...`);
          continue;
        }

        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO planos (id, estudio_id, nome, tipo, valor_total, periodicidade, vezes_por_semana, total_aulas, descricao, ativo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            plano.id,
            estudioId,
            plano.nome,
            plano.tipo,
            plano.valor_total || 0,
            plano.periodicidade || '',
            plano.vezes_por_semana || 0,
            plano.total_aulas || 0,
            plano.descricao || '',
            plano.ativo ? 1 : 0,
          ]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.PLANOS);
      console.log(`✅ ${result.data.length} planos synced`);
    } catch (error) {
      console.error('❌ Error syncing planos:', error);
    }
  }

  /**
   * Sincroniza matrículas de plano
   */
  async syncMatriculasPlano() {
    try {
      const result = await fetchList(API_ENDPOINTS.MATRICULAS_PLANO.BASE);

      if (!result.success || !result.data) return;

      await this.processMatriculasPlano(result.data);
      console.log(`✅ ${result.data.length} matriculas_plano synced`);
    } catch (error) {
      console.error('❌ Error syncing matriculas_plano:', error);
    }
  }

  /**
   * Processa e salva matrículas de plano
   */
  async processMatriculasPlano(matriculas) {
    for (const mp of matriculas) {
      await databaseService.db.runAsync(
        `INSERT OR REPLACE INTO matriculas_plano (
          id, aluno_id, plano_id, data_inicio, data_fim, status, valor_pago, aulas_restantes, total_aulas_realizadas, observacoes,
          aluno_nome, aluno_email, aluno_foto_url, plano_nome, plano_tipo, plano_valor, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          mp.id,
          mp.aluno,
          mp.plano,
          mp.data_inicio,
          mp.data_fim,
          mp.status,
          mp.valor_pago || 0,
          mp.aulas_restantes, // Salva exatamente como vem da API (NULL para fixos, número para rotativos)
          mp.total_aulas_realizadas || 0, // NOVO CAMPO: total_aulas_realizadas
          mp.observacoes || '',
          mp.aluno_nome || '',
          mp.aluno_email || '',
          mp.aluno_foto || null,
          mp.plano_nome || '',
          mp.plano_tipo || '',
          mp.plano_valor || 0,
          new Date().toISOString(),
        ]
      );
    }

    await databaseService.updateSyncMetadata(SYNC_ENTITIES.MATRICULAS_PLANO);
  }

  /**
   * Sincroniza matrículas (horários)
   */
  async syncMatriculas() {
    try {
      const result = await fetchList(API_ENDPOINTS.MATRICULAS.BASE);

      if (!result.success || !result.data) return;

      await this.processMatriculas(result.data);
      console.log(`✅ ${result.data.length} matriculas synced`);
    } catch (error) {
      console.error('❌ Error syncing matriculas:', error);
    }
  }

  /**
   * Processa e salva matrículas (horários)
   */
  async processMatriculas(matriculas) {
    for (const m of matriculas) {
      // Rust manda `aluno_id`; Django mandava `aluno`. Aceita ambos.
      const alunoId = m.aluno_id ?? m.aluno;
      // Sem aluno_id não dá pra gravar (NOT NULL) — pula em vez de estourar o sync.
      if (alunoId == null) continue;
      await databaseService.db.runAsync(
        `INSERT OR REPLACE INTO matriculas (id, aluno_id, atribuicao_id, matricula_plano_id, instrutora_id, instrutora_nome, dia_nome, horario_str)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          m.id,
          alunoId,
          m.atribuicao_id ?? m.atribuicao ?? null,
          m.matricula_plano_id ?? m.matricula_plano ?? null,
          m.instrutora_id ?? null,
          m.instrutora_nome || '',
          m.dia_nome || '',
          m.horario_str || '',
        ]
      );
    }

    await databaseService.updateSyncMetadata(SYNC_ENTITIES.MATRICULAS);
  }

  /**
   * Processa agenda completa da instrutora
   */
  async processAgendaCompleta(instrutoraId, agendaData) {
    try {
      // Processar agenda
      if (agendaData.agenda && Array.isArray(agendaData.agenda)) {
        for (const dia of agendaData.agenda) {
          // Salvar dia
          if (dia.id) {
            await databaseService.db.runAsync(
              `INSERT OR REPLACE INTO dias_disponiveis (id, estudio_id, dia_semana, dia_nome, ativo)
               VALUES (?, ?, ?, ?, ?)`,
              [dia.id, 1, dia.dia_semana, dia.dia_nome || '', dia.ativo ? 1 : 0] // estudio_id 1 placeholder
            );
          }

          // Processar horários do dia
          if (dia.horarios && Array.isArray(dia.horarios)) {
            for (const horario of dia.horarios) {
              // Salvar horário
              await databaseService.db.runAsync(
                `INSERT OR REPLACE INTO horarios_disponiveis (id, dia_id, inicio, fim, capacidade_por_instrutora, ativo)
                 VALUES (?, ?, ?, ?, ?, 1)`,
                [horario.id, dia.id, horario.inicio, horario.fim, horario.capacidade || 5]
              );

              // Salvar atribuição
              await databaseService.db.runAsync(
                `INSERT OR REPLACE INTO atribuicoes_instrutoras (
                  id, instrutora_id, horario_id, dia_id, dia_nome, horario_str,
                  vagas_ocupadas, vagas_disponiveis, capacidade
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  horario.atribuicao_id || horario.id,
                  instrutoraId,
                  horario.id,
                  dia.id,
                  dia.dia_nome || '',
                  `${horario.inicio} - ${horario.fim}`,
                  horario.vagas_ocupadas || 0,
                  horario.vagas_disponiveis || 5,
                  horario.capacidade || 5,
                ]
              );

              // Salvar alunos matriculados
              if (horario.alunos_matriculados && Array.isArray(horario.alunos_matriculados)) {
                for (const aluno of horario.alunos_matriculados) {
                  // Salvar usuário (aluno)
                  await databaseService.db.runAsync(
                    `INSERT OR REPLACE INTO usuarios (id, email, first_name, last_name, tipo, foto_perfil_url, updated_at)
                     VALUES (?, ?, ?, ?, 'aluno', ?, ?)`,
                    [
                      aluno.id,
                      aluno.email || '',
                      aluno.first_name || '',
                      aluno.last_name || '',
                      aluno.foto_perfil_url || null,
                      new Date().toISOString(),
                    ]
                  );

                  // Salvar matrícula plano com dados do plano
                  if (aluno.matricula_plano_id) {
                    await databaseService.db.runAsync(
                      `INSERT OR REPLACE INTO matriculas_plano (
                        id, aluno_id, plano_id, data_inicio, data_fim, status, valor_pago, aulas_restantes, observacoes,
                        aluno_nome, aluno_email, aluno_foto_url, plano_nome, plano_tipo, plano_valor, updated_at
                      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                      [
                        aluno.matricula_plano_id,
                        aluno.id,
                        aluno.plano_id || null,
                        aluno.data_inicio || null,
                        aluno.data_fim || null,
                        aluno.status || 'ativo',
                        aluno.valor_pago || 0,
                        aluno.aulas_restantes || 0,
                        aluno.observacoes || '',
                        `${aluno.first_name || ''} ${aluno.last_name || ''}`.trim(),
                        aluno.email || '',
                        aluno.foto_perfil_url || null,
                        aluno.plano_nome || '',
                        aluno.plano_tipo || '',
                        aluno.plano_valor || 0,
                        new Date().toISOString(),
                      ]
                    );
                  }

                  // Salvar matrícula (horário)
                  if (aluno.matricula_id) {
                    await databaseService.db.runAsync(
                      `INSERT OR REPLACE INTO matriculas (id, aluno_id, atribuicao_id, updated_at)
                       VALUES (?, ?, ?, ?)`,
                      [
                        aluno.matricula_id,
                        aluno.id,
                        horario.atribuicao_id || horario.id,
                        new Date().toISOString(),
                      ]
                    );
                  }
                }
              }
            }
          }
        }
      }

      console.log('✅ Agenda completa processed');
    } catch (error) {
      console.error('❌ Error processing agenda completa:', error);
      throw error;
    }
  }

  /**
   * Processa dias disponíveis
   */
  async processDiasDisponiveis(dias) {
    try {
      for (const dia of dias) {
        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO dias_disponiveis (id, estudio_id, dia_semana, dia_nome, ativo)
           VALUES (?, ?, ?, ?, ?)`,
          [dia.id, dia.estudio_id ?? dia.estudio, dia.dia_semana, dia.dia_nome || '', dia.ativo ? 1 : 0]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.DIAS);
      console.log(`✅ ${dias.length} dias processed`);
    } catch (error) {
      console.error('❌ Error processing dias:', error);
      throw error;
    }
  }

  /**
   * Processa horários disponíveis
   */
  async processHorariosDisponiveis(horarios) {
    try {
      for (const horario of horarios) {
        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO horarios_disponiveis (id, dia_id, inicio, fim, capacidade_por_instrutora, ativo)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [horario.id, horario.dia_id ?? horario.dia, horario.inicio, horario.fim, horario.capacidade_por_instrutora || 5, horario.ativo ? 1 : 0]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.HORARIOS);
      console.log(`✅ ${horarios.length} horarios processed`);
    } catch (error) {
      console.error('❌ Error processing horarios:', error);
      throw error;
    }
  }

  /**
   * Processa planos
   */
  async processPlanos(planos) {
    try {
      const estudio = await databaseService.db.getFirstAsync('SELECT id FROM estudios LIMIT 1');
      const estudioIdPadrao = estudio ? estudio.id : 1;

      for (const plano of planos) {
        const estudioId = plano.estudio || estudioIdPadrao;

        await databaseService.db.runAsync(
          `INSERT OR REPLACE INTO planos (id, estudio_id, nome, tipo, valor_total, valor_por_aula, periodicidade, vezes_por_semana, total_aulas, descricao, ativo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            plano.id,
            estudioId,
            plano.nome,
            plano.tipo,
            plano.valor_total || 0,
            plano.valor_por_aula || 0,
            plano.periodicidade || 'mensal',
            plano.vezes_por_semana || 0,
            plano.total_aulas || 0,
            plano.descricao || '',
            plano.ativo ? 1 : 0,
          ]
        );
      }

      await databaseService.updateSyncMetadata(SYNC_ENTITIES.PLANOS);
      console.log(`✅ ${planos.length} planos processed`);
    } catch (error) {
      console.error('❌ Error processing planos:', error);
      throw error;
    }
  }
}

// Singleton instance
const syncService = new SyncService();

export default syncService;
