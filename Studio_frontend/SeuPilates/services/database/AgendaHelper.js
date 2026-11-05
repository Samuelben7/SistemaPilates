/**
 * ==========================================
 * AGENDA HELPER
 * ==========================================
 *
 * Helper functions para buscar e organizar dados da agenda do SQLite
 */

import databaseService from './DatabaseService';

class AgendaHelper {
  /**
   * Busca agenda completa de uma instrutora organizada por dias da semana
   * IMPORTANTE: Filtra alunos por data de referência específica (hoje ou data escolhida)
   * @param {number} instrutoraId - ID da instrutora
   * @param {string|null} dataReferencia - Data de referência (YYYY-MM-DD) ou null para hoje
   * @returns {Array} Agenda organizada por dia
   */
  async getAgendaCompleta(instrutoraId, dataReferencia = null) {
    try {
      // Usar hoje se não especificado
      const hoje = new Date();
      const dataRef = dataReferencia || hoje.toISOString().split('T')[0];

      console.log(`🔍 AgendaHelper: Buscando agenda para data ${dataRef}`);

      // Buscar agenda (dias e horários)
      const agendaRaw = await databaseService.getAgendaInstrutora(instrutoraId);

      // Agrupar por dia da semana
      const agendaPorDia = {};

      for (const item of agendaRaw) {
        const diaKey = item.dia_id;

        if (!agendaPorDia[diaKey]) {
          agendaPorDia[diaKey] = {
            id: item.dia_id,
            dia_semana: item.dia_semana,
            dia_nome: item.dia_nome,
            ativo: true,
            total_horarios: 0,
            horarios: [],
          };
        }

        // Buscar alunos matriculados neste horário (filtrado pela data de referência)
        const alunos = await databaseService.getAlunosHorarioPorDia(
          item.atribuicao_id,
          dataRef
        );

        // Adicionar horário ao dia
        agendaPorDia[diaKey].horarios.push({
          id: item.horario_id,
          inicio: item.inicio,
          fim: item.fim,
          atribuicao_id: item.atribuicao_id,
          capacidade: item.capacidade || 5,
          vagas_ocupadas: alunos.length,
          vagas_disponiveis: (item.capacidade || 5) - alunos.length,
          alunos_matriculados: alunos.map(aluno => ({
            id: aluno.id,
            email: aluno.email,
            first_name: aluno.first_name,
            last_name: aluno.last_name,
            foto_perfil_url: aluno.foto_perfil_url,
            matricula_plano_id: aluno.matricula_plano_id,
            status: aluno.status,
            data_inicio: aluno.data_inicio,
            data_fim: aluno.data_fim,
            aulas_restantes: aluno.aulas_restantes, // Adicionado aulas_restantes
            plano_nome: aluno.plano_nome || 'Plano não informado',
            plano_tipo: aluno.plano_tipo,
            plano_valor: aluno.plano_valor,
          })),
        });

        agendaPorDia[diaKey].total_horarios++;
      }

      // Converter para array e ordenar por dia da semana
      const agenda = Object.values(agendaPorDia).sort(
        (a, b) => a.dia_semana - b.dia_semana
      );

      console.log(`✅ AgendaHelper: ${agenda.length} dias com horários`);
      return agenda;
    } catch (error) {
      console.error('❌ Error getting agenda completa:', error);
      throw error;
    }
  }

  /**
   * Busca estatísticas da instrutora
   * @param {number} instrutoraId - ID da instrutora
   */
  async getEstatisticas(instrutoraId) {
    try {
      // Total de horários
      const totalHorarios = await databaseService.query(
        `SELECT COUNT(*) as total FROM atribuicoes_instrutoras WHERE instrutora_id = ?`,
        [instrutoraId]
      );

      // Total de alunos únicos (com matrícula ativa)
      const totalAlunos = await databaseService.query(
        `SELECT COUNT(DISTINCT u.id) as total
         FROM usuarios u
         INNER JOIN matriculas m ON m.aluno_id = u.id
         INNER JOIN atribuicoes_instrutoras a ON a.id = m.atribuicao_id
         INNER JOIN matriculas_plano mp ON mp.aluno_id = u.id
         WHERE a.instrutora_id = ?
           AND mp.status = 'ativo'
           AND date('now') BETWEEN date(mp.data_inicio) AND date(mp.data_fim)`,
        [instrutoraId]
      );

      // Total de vagas (soma de todas as capacidades)
      const totalVagas = await databaseService.query(
        `SELECT SUM(capacidade) as total
         FROM atribuicoes_instrutoras
         WHERE instrutora_id = ?`,
        [instrutoraId]
      );

      // Vagas ocupadas
      const vagasOcupadas = totalAlunos[0]?.total || 0;

      // Vagas disponíveis
      const totalVagasNum = totalVagas[0]?.total || 0;
      const vagasDisponiveis = totalVagasNum - vagasOcupadas;

      return {
        total_horarios: totalHorarios[0]?.total || 0,
        total_alunos: vagasOcupadas,
        total_vagas: totalVagasNum,
        total_vagas_ocupadas: vagasOcupadas,
        total_vagas_disponiveis: vagasDisponiveis,
      };
    } catch (error) {
      console.error('❌ Error getting estatisticas:', error);
      return {
        total_horarios: 0,
        total_alunos: 0,
        total_vagas: 0,
        total_vagas_ocupadas: 0,
        total_vagas_disponiveis: 0,
      };
    }
  }

  /**
   * Busca lista de todas as instrutoras com estatísticas
   */
  async getInstrutoras() {
    try {
      const instrutoras = await databaseService.findWhere(
        'usuarios',
        'tipo = ?',
        ['instrutora'],
        'first_name ASC'
      );

      // Buscar estatísticas para cada instrutora
      const instrutorasComStats = await Promise.all(
        instrutoras.map(async (inst) => {
          const stats = await this.getEstatisticas(inst.id);
          return {
            id: inst.id,
            email: inst.email,
            first_name: inst.first_name,
            last_name: inst.last_name,
            foto_perfil_url: inst.foto_perfil_url,
            total_horarios: stats.total_horarios,
            total_alunos: stats.total_alunos,
          };
        })
      );

      return instrutorasComStats;
    } catch (error) {
      console.error('❌ Error getting instrutoras:', error);
      return [];
    }
  }

  /**
   * Busca dias de funcionamento do estúdio
   */
  async getDiasEstudio() {
    try {
      const dias = await databaseService.findWhere(
        'dias_disponiveis',
        'ativo = 1',
        [],
        'dia_semana ASC'
      );

      return dias;
    } catch (error) {
      console.error('❌ Error getting dias estudio:', error);
      return [];
    }
  }

  /**
   * Busca aulas ministradas de um aluno em um horário específico
   * Útil para mostrar histórico de presença
   * @param {number} matriculaPlanoId - ID da matrícula do plano
   * @param {number} atribuicaoId - ID da atribuição (horário)
   */
  async getAulasAluno(matriculaPlanoId, atribuicaoId = null) {
    try {
      let query = `
        SELECT * FROM aulas_ministradas
        WHERE matricula_plano_id = ?
      `;
      const params = [matriculaPlanoId];

      if (atribuicaoId) {
        query += ` AND atribuicao_id = ?`;
        params.push(atribuicaoId);
      }

      query += ` ORDER BY data_aula DESC LIMIT 10`;

      const aulas = await databaseService.query(query, params);
      return aulas;
    } catch (error) {
      console.error('❌ Error getting aulas aluno:', error);
      return [];
    }
  }
}

// Singleton instance
const agendaHelper = new AgendaHelper();

export default agendaHelper;
