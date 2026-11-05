/**
 * ==========================================
 * DATABASE SERVICE
 * ==========================================
 *
 * Gerencia todas as operações do banco SQLite local
 * Singleton pattern para garantir única conexão
 */

import * as SQLite from 'expo-sqlite';
import { DATABASE_NAME, CREATE_TABLES, DROP_TABLES, SYNC_ENTITIES } from './schema';

class DatabaseService {
  constructor() {
    this.db = null;
    this.isInitialized = false;
    this.initPromise = null; // Lock para evitar múltiplas inicializações simultâneas
  }

  /**
   * Inicializa o banco de dados
   */
  async init() {
    // Se já está inicializado, retorna
    if (this.isInitialized && this.db) {
      return this.db;
    }

    // Se já está inicializando, espera o Promise existente
    if (this.initPromise) {
      console.log('⏳ Aguardando inicialização em progresso...');
      return this.initPromise;
    }

    // Cria novo Promise de inicialização
    this.initPromise = (async () => {
      try {
        console.log('🔄 Inicializando banco de dados...');
        this.db = await SQLite.openDatabaseAsync(DATABASE_NAME);
        await this.createTables();
        this.isInitialized = true;
        console.log('✅ Database initialized successfully');
        return this.db;
      } catch (error) {
        console.error('❌ Error initializing database:', error);
        this.initPromise = null; // Limpa o Promise em caso de erro
        throw error;
      }
    })();

    return this.initPromise;
  }

  /**
   * Cria todas as tabelas
   */
  async createTables() {
    try {
      await this.db.execAsync(CREATE_TABLES);

      // Migração: Adicionar coluna valor_por_aula se não existir
      try {
        const tableInfo = await this.db.getAllAsync('PRAGMA table_info(planos)');
        const hasValorPorAula = tableInfo.some(col => col.name === 'valor_por_aula');

        if (!hasValorPorAula) {
          console.log('🔄 Adicionando coluna valor_por_aula na tabela planos...');
          await this.db.execAsync('ALTER TABLE planos ADD COLUMN valor_por_aula REAL DEFAULT 0');
          console.log('✅ Coluna valor_por_aula adicionada');
        }
      } catch (migrationError) {
        console.log('⚠️ Migração já aplicada ou erro:', migrationError.message);
      }

      // NOVO: Migração para adicionar total_aulas_realizadas na tabela matriculas_plano
      try {
        const tableInfoMatriculasPlano = await this.db.getAllAsync('PRAGMA table_info(matriculas_plano)');
        const hasTotalAulasRealizadas = tableInfoMatriculasPlano.some(col => col.name === 'total_aulas_realizadas');

        if (!hasTotalAulasRealizadas) {
          console.log('🔄 Adicionando coluna total_aulas_realizadas na tabela matriculas_plano...');
          await this.db.execAsync('ALTER TABLE matriculas_plano ADD COLUMN total_aulas_realizadas INTEGER DEFAULT 0');
          console.log('✅ Coluna total_aulas_realizadas adicionada');
        }
      } catch (migrationError) {
        console.log('⚠️ Migração total_aulas_realizadas já aplicada ou erro:', migrationError.message);
      }

      console.log('✅ Tables created successfully');
    } catch (error) {
      console.error('❌ Error creating tables:', error);
      throw error;
    }
  }

  /**
   * Reseta o banco de dados (útil para testes)
   */
  async reset() {
    try {
      await this.ensureInitialized();

      await this.db.execAsync(DROP_TABLES);
      await this.createTables();
      console.log('✅ Database reset successfully');
    } catch (error) {
      console.error('❌ Error resetting database:', error);
      throw error;
    }
  }

  /**
   * Limpa completamente o banco de dados e o AsyncStorage no logout
   */
  async wipeAllDataForLogout() {
    try {
      console.log('🔄 Wiping all data for logout...');
      // 1. Limpa o banco de dados
      await this.reset();

      // 2. Limpa o AsyncStorage (exceto por alguma preferência que queira manter)
      const allKeys = await AsyncStorage.getAllKeys();
      const keysToKeep = []; // Adicione aqui chaves que não devem ser apagadas
      const keysToRemove = allKeys.filter(key => !keysToKeep.includes(key));
      await AsyncStorage.multiRemove(keysToRemove);

      console.log('✅ All app data wiped successfully for logout.');
    } catch (error) {
      console.error('❌ Error wiping all data on logout:', error);
      throw error;
    }
  }

  // ==========================================
  // GENERIC CRUD OPERATIONS
  // ==========================================

  /**
   * Insere um registro
   */
  async insert(table, data) {
    try {
      await this.ensureInitialized();

      const keys = Object.keys(data);
      const values = Object.values(data);
      const placeholders = keys.map(() => '?').join(', ');

      const query = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;
      const result = await this.db.runAsync(query, values);

      return result.lastInsertRowId;
    } catch (error) {
      console.error(`❌ Error inserting into ${table}:`, error);
      throw error;
    }
  }

  /**
   * Insere múltiplos registros em batch
   */
  async insertBatch(table, dataArray) {
    if (!dataArray || dataArray.length === 0) return [];

    try {
      await this.ensureInitialized();

      const keys = Object.keys(dataArray[0]);
      const placeholders = keys.map(() => '?').join(', ');
      const query = `INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;

      const ids = [];
      for (const data of dataArray) {
        const values = keys.map(key => data[key]);
        const result = await this.db.runAsync(query, values);
        ids.push(result.lastInsertRowId);
      }

      console.log(`✅ Inserted ${ids.length} records into ${table}`);
      return ids;
    } catch (error) {
      console.error(`❌ Error batch inserting into ${table}:`, error);
      throw error;
    }
  }

  /**
   * Atualiza um registro
   */
  async update(table, data, whereClause, whereValues = []) {
    try {
      await this.ensureInitialized();

      const keys = Object.keys(data);
      const values = Object.values(data);
      const setClause = keys.map(key => `${key} = ?`).join(', ');

      const query = `UPDATE ${table} SET ${setClause} WHERE ${whereClause}`;
      const result = await this.db.runAsync(query, [...values, ...whereValues]);

      return result.changes;
    } catch (error) {
      console.error(`❌ Error updating ${table}:`, error);
      throw error;
    }
  }

  /**
   * Deleta registros
   */
  async delete(table, whereClause, whereValues = []) {
    try {
      await this.ensureInitialized();

      const query = `DELETE FROM ${table} WHERE ${whereClause}`;
      const result = await this.db.runAsync(query, whereValues);

      return result.changes;
    } catch (error) {
      console.error(`❌ Error deleting from ${table}:`, error);
      throw error;
    }
  }

  /**
   * Garante que o banco está inicializado antes de qualquer operação
   */
  async ensureInitialized() {
    if (!this.isInitialized || !this.db) {
      console.log('⚠️ Database not initialized, initializing now...');
      await this.init();
    }
  }

  /**
   * Busca todos os registros
   */
  async findAll(table, orderBy = null) {
    try {
      await this.ensureInitialized();

      let query = `SELECT * FROM ${table}`;
      if (orderBy) {
        query += ` ORDER BY ${orderBy}`;
      }

      const result = await this.db.getAllAsync(query);
      return result;
    } catch (error) {
      console.error(`❌ Error finding all in ${table}:`, error);
      throw error;
    }
  }

  /**
   * Busca registros com condição
   */
  async findWhere(table, whereClause, whereValues = [], orderBy = null) {
    try {
      await this.ensureInitialized();

      let query = `SELECT * FROM ${table} WHERE ${whereClause}`;
      if (orderBy) {
        query += ` ORDER BY ${orderBy}`;
      }

      const result = await this.db.getAllAsync(query, whereValues);
      return result;
    } catch (error) {
      console.error(`❌ Error finding where in ${table}:`, error);
      throw error;
    }
  }

  /**
   * Busca um único registro por ID
   */
  async findById(table, id) {
    try {
      await this.ensureInitialized();

      const query = `SELECT * FROM ${table} WHERE id = ? LIMIT 1`;
      const result = await this.db.getFirstAsync(query, [id]);
      return result;
    } catch (error) {
      console.error(`❌ Error finding by id in ${table}:`, error);
      throw error;
    }
  }

  /**
   * Executa query customizada
   */
  async query(sql, params = []) {
    try {
      await this.ensureInitialized();

      const result = await this.db.getAllAsync(sql, params);
      return result;
    } catch (error) {
      console.error('❌ Error executing query:', error);
      throw error;
    }
  }

  /**
   * Limpa uma tabela
   */
  async clearTable(table) {
    try {
      await this.ensureInitialized();

      await this.db.runAsync(`DELETE FROM ${table}`);
      console.log(`✅ Table ${table} cleared`);
    } catch (error) {
      console.error(`❌ Error clearing table ${table}:`, error);
      throw error;
    }
  }

  // ==========================================
  // SYNC METADATA
  // ==========================================

  /**
   * Atualiza metadata de sincronização
   */
  async updateSyncMetadata(entity) {
    try {
      await this.ensureInitialized();

      const now = new Date().toISOString();
      const query = `
        INSERT OR REPLACE INTO sync_metadata (entity, last_sync_at, sync_count)
        VALUES (
          ?,
          ?,
          COALESCE((SELECT sync_count FROM sync_metadata WHERE entity = ?), 0) + 1
        )
      `;
      await this.db.runAsync(query, [entity, now, entity]);
    } catch (error) {
      console.error('❌ Error updating sync metadata:', error);
    }
  }

  /**
   * Obtém última sincronização de uma entidade
   */
  async getLastSync(entity) {
    try {
      await this.ensureInitialized();

      const query = `SELECT * FROM sync_metadata WHERE entity = ?`;
      const result = await this.db.getFirstAsync(query, [entity]);
      return result;
    } catch (error) {
      console.error('❌ Error getting last sync:', error);
      return null;
    }
  }

  // ==========================================
  // DOMAIN-SPECIFIC QUERIES
  // ==========================================

  /**
   * Busca agenda completa de uma instrutora
   */
  async getAgendaInstrutora(instrutoraId) {
    try {
      await this.ensureInitialized();

      // Debug: verificar dados no banco
      const totalAtribuicoes = await this.db.getAllAsync(
        'SELECT COUNT(*) as total FROM atribuicoes_instrutoras WHERE instrutora_id = ?',
        [instrutoraId]
      );
      console.log(`🔍 Debug: Instrutora ${instrutoraId} tem ${totalAtribuicoes[0]?.total || 0} atribuições`);

      const query = `
        SELECT
          d.id as dia_id,
          d.dia_semana,
          d.dia_nome,
          h.id as horario_id,
          h.inicio,
          h.fim,
          a.id as atribuicao_id,
          a.vagas_ocupadas,
          a.vagas_disponiveis,
          a.capacidade
        FROM dias_disponiveis d
        INNER JOIN horarios_disponiveis h ON h.dia_id = d.id
        INNER JOIN atribuicoes_instrutoras a ON a.horario_id = h.id
        WHERE a.instrutora_id = ?
          AND d.ativo = 1
          AND h.ativo = 1
        ORDER BY d.dia_semana, h.inicio
      `;

      const result = await this.db.getAllAsync(query, [instrutoraId]);
      console.log(`🔍 Debug: Query retornou ${result.length} registros`);

      if (result.length === 0) {
        // Debug mais detalhado
        const atribuicoes = await this.db.getAllAsync(
          'SELECT * FROM atribuicoes_instrutoras WHERE instrutora_id = ? LIMIT 1',
          [instrutoraId]
        );
        console.log('🔍 Debug: Primeira atribuição:', atribuicoes[0]);
      }

      return result;
    } catch (error) {
      console.error('❌ Error getting agenda instrutora:', error);
      throw error;
    }
  }

  /**
   * Busca alunos matriculados em um horário
   * @param {number} atribuicaoId - ID da atribuição
   * @param {string|null} refDate - Data de referência (YYYY-MM-DD) ou null para hoje
   */
  async getAlunosHorario(atribuicaoId, refDate = null) {
    try {
      await this.ensureInitialized();
      const dataRef = refDate || new Date().toISOString().split('T')[0];

      const query = `
        SELECT
          u.id, u.first_name, u.last_name, u.email, u.foto_perfil_url,
          mp.id as matricula_plano_id, mp.status, mp.data_inicio, mp.data_fim, mp.aulas_restantes,
          mp.plano_nome, mp.plano_tipo, mp.plano_valor,
          m.id as matricula_id
        FROM matriculas m
        INNER JOIN usuarios u ON u.id = m.aluno_id
        INNER JOIN matriculas_plano mp ON mp.id = m.matricula_plano_id
        WHERE m.atribuicao_id = ?
          AND mp.status = 'ativo'
          AND date(?) BETWEEN date(mp.data_inicio) AND date(mp.data_fim)
        ORDER BY u.first_name, u.last_name;
      `;

      const result = await this.db.getAllAsync(query, [atribuicaoId, dataRef]);
      return result;
    } catch (error) {
      console.error('❌ Error getting alunos horario:', error);
      throw error;
    }
  }

  /**
   * Busca alunos matriculados em um horário para um dia específico
   * Filtra apenas alunos cuja matrícula está ativa naquele dia
   * @param {number} atribuicaoId - ID da atribuição
   * @param {string} dataEspecifica - Data específica (YYYY-MM-DD)
   */
  async getAlunosHorarioPorDia(atribuicaoId, dataEspecifica) {
    try {
      await this.ensureInitialized();

      const query = `
        SELECT
          u.id, u.first_name, u.last_name, u.email, u.foto_perfil_url,
          mp.id as matricula_plano_id, mp.status, mp.data_inicio, mp.data_fim, mp.aulas_restantes,
          mp.plano_nome, mp.plano_tipo, mp.plano_valor,
          m.id as matricula_id
        FROM matriculas m
        INNER JOIN usuarios u ON u.id = m.aluno_id
        INNER JOIN matriculas_plano mp ON mp.id = m.matricula_plano_id
        WHERE m.atribuicao_id = ?
          AND mp.status = 'ativo'
          AND date(?) BETWEEN date(mp.data_inicio) AND date(mp.data_fim)
        ORDER BY u.first_name, u.last_name;
      `;

      const result = await this.db.getAllAsync(query, [atribuicaoId, dataEspecifica]);
      return result;
    } catch (error) {
      console.error('❌ Error getting alunos horario por dia:', error);
      throw error;
    }
  }

  /**
   * Busca alunos matriculados em um horário para um mês específico
   * Retorna alunos que têm matrícula ativa em QUALQUER dia do mês
   * @param {number} atribuicaoId - ID da atribuição
   * @param {number} mes - Mês (1-12)
   * @param {number} ano - Ano (ex: 2026)
   */
  async getAlunosHorarioByMonth(atribuicaoId, mes, ano) {
    try {
      await this.ensureInitialized();
      const primeiroDia = `${ano}-${mes.toString().padStart(2, '0')}-01`;

      const query = `
        SELECT
          u.id, u.first_name, u.last_name, u.email, u.foto_perfil_url,
          mp.id as matricula_plano_id, mp.status, mp.data_inicio, mp.data_fim, mp.aulas_restantes,
          mp.plano_nome, mp.plano_tipo, mp.plano_valor,
          m.id as matricula_id
        FROM matriculas m
        INNER JOIN usuarios u ON u.id = m.aluno_id
        INNER JOIN matriculas_plano mp ON mp.id = m.matricula_plano_id
        WHERE m.atribuicao_id = ?
          AND mp.status = 'ativo'
          AND (
            date(mp.data_inicio) <= date(?, 'start of month', '+1 month', '-1 day')
            AND date(mp.data_fim) >= date(?, 'start of month')
          )
        ORDER BY u.first_name, u.last_name;
      `;

      const result = await this.db.getAllAsync(query, [atribuicaoId, primeiroDia, primeiroDia]);
      return result;
    } catch (error) {
      console.error('❌ Error getting alunos horario by month:', error);
      throw error;
    }
  }

  /**
   * Busca matrículas ativas com filtros
   * Retorna apenas a matrícula mais recente de cada aluno
   */
  async getMatriculasAtivas(filters = {}) {
    try {
      await this.ensureInitialized();

      // Query corrigida: seleciona todos os campos e retorna apenas a matrícula mais recente por aluno
      let query = `
        SELECT
          mp.id,
          mp.aluno_id,
          mp.plano_id,
          mp.data_inicio,
          mp.data_fim,
          mp.status,
          mp.valor_pago,
          mp.aulas_restantes,
          mp.observacoes,
          mp.aluno_nome,
          mp.aluno_email,
          mp.aluno_foto_url,
          mp.plano_nome,
          mp.plano_tipo,
          mp.plano_valor,
          mp.updated_at,
          mp.aluno_id as aluno
        FROM matriculas_plano mp
        INNER JOIN (
          SELECT aluno_id, MAX(data_inicio) as max_data_inicio
          FROM matriculas_plano
          WHERE status = 'ativo'
            AND date('now') BETWEEN date(data_inicio) AND date(data_fim)
          GROUP BY aluno_id
        ) mp_recentes ON mp.aluno_id = mp_recentes.aluno_id
          AND mp.data_inicio = mp_recentes.max_data_inicio
        WHERE mp.status = 'ativo'
          AND date('now') BETWEEN date(mp.data_inicio) AND date(mp.data_fim)
      `;

      const params = [];

      if (filters.aluno_id) {
        query += ` AND mp.aluno_id = ?`;
        params.push(filters.aluno_id);
      }

      if (filters.vencendo_em_dias) {
        query += ` AND date(mp.data_fim) BETWEEN date('now') AND date('now', '+' || ? || ' days')`;
        params.push(filters.vencendo_em_dias);
      }

      query += ` ORDER BY mp.data_fim ASC`;

      const result = await this.db.getAllAsync(query, params);

      console.log(`✅ Found ${result.length} active matriculas with plans`);
      if (result.length > 0) {
        console.log('📋 Sample matricula:', result[0]);
      }

      return result;
    } catch (error) {
      console.error('❌ Error getting matriculas ativas:', error);
      throw error;
    }
  }

  /**
   * Busca aulas de um mês
   */
  async getAulasMes(mes, ano, instrutoraId = null) {
    try {
      await this.ensureInitialized();

      let query = `
        SELECT * FROM aulas_ministradas
        WHERE strftime('%m', data_aula) = ?
          AND strftime('%Y', data_aula) = ?
      `;

      const params = [mes.toString().padStart(2, '0'), ano.toString()];

      if (instrutoraId) {
        query += ` AND instrutora_id = ?`;
        params.push(instrutoraId);
      }

      query += ` ORDER BY data_aula, horario_inicio`;

      const result = await this.db.getAllAsync(query, params);
      return result;
    } catch (error) {
      console.error('❌ Error getting aulas mes:', error);
      throw error;
    }
  }

  /**
   * Limpa todos os dados do banco (útil para troubleshooting)
   */
  async clearAllData() {
    try {
      await this.ensureInitialized();

      const tables = [
        'usuarios',
        'estudios',
        'dias_disponiveis',
        'horarios_disponiveis',
        'atribuicoes_instrutoras',
        'planos',
        'matriculas_plano',
        'matriculas',
        'aulas_ministradas',
        'sync_metadata'
      ];

      for (const table of tables) {
        await this.clearTable(table);
      }

      console.log('✅ All data cleared from database');
    } catch (error) {
      console.error('❌ Error clearing all data:', error);
      throw error;
    }
  }
}

// Singleton instance
const databaseService = new DatabaseService();

export default databaseService;
