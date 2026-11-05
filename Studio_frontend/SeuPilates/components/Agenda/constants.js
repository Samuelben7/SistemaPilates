// Constantes da Agenda
export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
export const DIAS_SEMANA_COMPLETO = ['Domingo', 'Segunda', 'Terca', 'Quarta', 'Quinta', 'Sexta', 'Sabado'];
export const MESES = [
  'Janeiro', 'Fevereiro', 'Marco', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

// Mapeamento de dia da semana do backend para JS
export const BACKEND_DIA_MAP = {
  0: 1, // Segunda -> Monday (1)
  1: 2, // Terca -> Tuesday (2)
  2: 3, // Quarta -> Wednesday (3)
  3: 4, // Quinta -> Thursday (4)
  4: 5, // Sexta -> Friday (5)
  5: 6, // Sabado -> Saturday (6)
  6: 0, // Domingo -> Sunday (0)
};

// Status das aulas
export const STATUS_CONFIG = {
  aguardando: { sigla: 'A', label: 'Aguardando', colorKey: 'warning' },
  confirmado: { sigla: 'C', label: 'Presença confirmada', colorKey: 'success' },
  finalizada: { sigla: 'F', label: 'Finalizada', colorKey: 'success' },
  nao_compareceu: { sigla: 'N', label: 'Nao Compareceu', colorKey: 'danger' },
  ausencia_justificada: { sigla: 'AJ', label: 'Ausencia Justificada', colorKey: 'info' },
  ausencia_profissional: { sigla: 'AP', label: 'Ausencia Profissional', colorKey: 'purple' },
};

// Mensagens de sucesso
export const MENSAGENS_STATUS = {
  aguardando: 'Status alterado para Aguardando',
  confirmado: 'Presença confirmada. A instrutora ou a dona finaliza a aula.',
  finalizada: 'Aula finalizada com sucesso! Valor registrado.',
  nao_compareceu: 'Aluno marcado como nao compareceu. Aula contabilizada.',
  ausencia_justificada: 'Ausencia justificada registrada. Reposicao permitida.',
  ausencia_profissional: 'Ausencia do profissional registrada. Reposicao permitida.',
};

// Cache keys
export const CACHE_KEYS = {
  AGENDA_DATA: '@agenda_data_',
  MATRICULAS: '@matriculas_plano',
  DIAS_ESTUDIO: '@dias_estudio',
  INSTRUTORAS: '@instrutoras_list',
  AULAS_STATUS: '@aulas_status_',
};

// Tempo de cache em milissegundos (5 minutos)
export const CACHE_DURATION = 5 * 60 * 1000;
