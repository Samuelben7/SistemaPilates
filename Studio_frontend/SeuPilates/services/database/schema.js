/**
 * ==========================================
 * DATABASE SCHEMA - EXPO SQLITE
 * ==========================================
 *
 * Define todas as tabelas do banco local
 * Sincroniza com a API Django
 */

export const DATABASE_NAME = 'pilates.db';
export const DATABASE_VERSION = 1;

/**
 * Script SQL para criação de todas as tabelas
 */
export const CREATE_TABLES = `
  -- ==========================================
  -- TABELA: usuarios (base para alunos e instrutoras)
  -- ==========================================
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    first_name TEXT,
    last_name TEXT,
    telefone TEXT,
    tipo TEXT CHECK(tipo IN ('aluno', 'instrutora', 'estudio')),
    foto_perfil_url TEXT,
    data_nascimento TEXT,
    cpf TEXT,
    endereco TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_usuarios_tipo ON usuarios(tipo);
  CREATE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios(email);

  -- ==========================================
  -- TABELA: estudios
  -- ==========================================
  CREATE TABLE IF NOT EXISTS estudios (
    id INTEGER PRIMARY KEY,
    nome TEXT NOT NULL,
    cnpj TEXT,
    endereco TEXT,
    logo_url TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  -- ==========================================
  -- TABELA: dias_disponiveis
  -- ==========================================
  CREATE TABLE IF NOT EXISTS dias_disponiveis (
    id INTEGER PRIMARY KEY,
    estudio_id INTEGER NOT NULL,
    dia_semana INTEGER CHECK(dia_semana >= 0 AND dia_semana <= 6),
    dia_nome TEXT,
    ativo INTEGER DEFAULT 1,
    FOREIGN KEY (estudio_id) REFERENCES estudios(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_dias_estudio ON dias_disponiveis(estudio_id);
  CREATE INDEX IF NOT EXISTS idx_dias_semana ON dias_disponiveis(dia_semana);

  -- ==========================================
  -- TABELA: horarios_disponiveis
  -- ==========================================
  CREATE TABLE IF NOT EXISTS horarios_disponiveis (
    id INTEGER PRIMARY KEY,
    dia_id INTEGER NOT NULL,
    inicio TEXT NOT NULL,
    fim TEXT NOT NULL,
    capacidade_por_instrutora INTEGER DEFAULT 5,
    ativo INTEGER DEFAULT 1,
    FOREIGN KEY (dia_id) REFERENCES dias_disponiveis(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_horarios_dia ON horarios_disponiveis(dia_id);

  -- ==========================================
  -- TABELA: atribuicoes_instrutoras
  -- ==========================================
  CREATE TABLE IF NOT EXISTS atribuicoes_instrutoras (
    id INTEGER PRIMARY KEY,
    instrutora_id INTEGER NOT NULL,
    horario_id INTEGER NOT NULL,
    dia_id INTEGER NOT NULL,
    dia_nome TEXT,
    horario_str TEXT,
    vagas_ocupadas INTEGER DEFAULT 0,
    vagas_disponiveis INTEGER DEFAULT 5,
    capacidade INTEGER DEFAULT 5,
    FOREIGN KEY (instrutora_id) REFERENCES usuarios(id) ON DELETE CASCADE,
    FOREIGN KEY (horario_id) REFERENCES horarios_disponiveis(id) ON DELETE CASCADE,
    FOREIGN KEY (dia_id) REFERENCES dias_disponiveis(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_atribuicoes_instrutora ON atribuicoes_instrutoras(instrutora_id);
  CREATE INDEX IF NOT EXISTS idx_atribuicoes_horario ON atribuicoes_instrutoras(horario_id);

  -- ==========================================
  -- TABELA: planos
  -- ==========================================
  CREATE TABLE IF NOT EXISTS planos (
    id INTEGER PRIMARY KEY,
    estudio_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    tipo TEXT CHECK(tipo IN ('fixo', 'rotativo')),
    valor_total REAL,
    valor_por_aula REAL,
    periodicidade TEXT,
    vezes_por_semana INTEGER,
    total_aulas INTEGER,
    descricao TEXT,
    ativo INTEGER DEFAULT 1,
    FOREIGN KEY (estudio_id) REFERENCES estudios(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_planos_estudio ON planos(estudio_id);
  CREATE INDEX IF NOT EXISTS idx_planos_tipo ON planos(tipo);

  -- ==========================================
  -- TABELA: matriculas_plano
  -- ==========================================
  CREATE TABLE IF NOT EXISTS matriculas_plano (
    id INTEGER PRIMARY KEY,
    aluno_id INTEGER NOT NULL,
    plano_id INTEGER NOT NULL,
    data_inicio TEXT NOT NULL,
    data_fim TEXT NOT NULL,
    status TEXT CHECK(status IN ('ativo', 'suspenso', 'cancelado', 'finalizado')),
    valor_pago REAL,
    aulas_restantes INTEGER,
    total_aulas_realizadas INTEGER DEFAULT 0,
    observacoes TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,

    -- Dados desnormalizados para performance
    aluno_nome TEXT,
    aluno_email TEXT,
    aluno_foto_url TEXT,
    plano_nome TEXT,
    plano_tipo TEXT,
    plano_valor REAL,

    FOREIGN KEY (aluno_id) REFERENCES usuarios(id) ON DELETE CASCADE,
    FOREIGN KEY (plano_id) REFERENCES planos(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_matriculas_plano_aluno ON matriculas_plano(aluno_id);
  CREATE INDEX IF NOT EXISTS idx_matriculas_plano_status ON matriculas_plano(status);
  CREATE INDEX IF NOT EXISTS idx_matriculas_plano_data_fim ON matriculas_plano(data_fim);

  -- ==========================================
  -- TABELA: matriculas (horários vinculados)
  -- ==========================================
  CREATE TABLE IF NOT EXISTS matriculas (
    id INTEGER PRIMARY KEY,
    aluno_id INTEGER NOT NULL,
    atribuicao_id INTEGER NOT NULL,
    matricula_plano_id INTEGER, -- Vínculo com a matrícula do plano

    -- Dados desnormalizados para performance
    instrutora_id INTEGER,
    instrutora_nome TEXT,
    dia_nome TEXT,
    horario_str TEXT,

    FOREIGN KEY (aluno_id) REFERENCES usuarios(id) ON DELETE CASCADE,
    FOREIGN KEY (atribuicao_id) REFERENCES atribuicoes_instrutoras(id) ON DELETE CASCADE,
    FOREIGN KEY (matricula_plano_id) REFERENCES matriculas_plano(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_matriculas_aluno ON matriculas(aluno_id);
  CREATE INDEX IF NOT EXISTS idx_matriculas_atribuicao ON matriculas(atribuicao_id);
  CREATE INDEX IF NOT EXISTS idx_matriculas_plano ON matriculas(matricula_plano_id);

  -- ==========================================
  -- TABELA: aulas_ministradas
  -- ==========================================
  CREATE TABLE IF NOT EXISTS aulas_ministradas (
    id INTEGER PRIMARY KEY,
    matricula_plano_id INTEGER NOT NULL,
    instrutora_id INTEGER NOT NULL,
    atribuicao_id INTEGER,
    data_aula TEXT NOT NULL,
    horario_inicio TEXT NOT NULL,
    horario_fim TEXT NOT NULL,
    status TEXT CHECK(status IN ('aguardando', 'finalizada', 'nao_compareceu', 'ausencia_justificada', 'ausencia_profissional')),
    presente INTEGER DEFAULT 0,
    aula_dada INTEGER DEFAULT 0,
    valor_aula REAL DEFAULT 0,
    percentual_aplicado REAL DEFAULT 0,
    valor_instrutora REAL DEFAULT 0,
    permite_reposicao INTEGER DEFAULT 0,
    observacoes TEXT,

    -- Dados desnormalizados
    aluno_nome TEXT,
    instrutora_nome TEXT,

    FOREIGN KEY (matricula_plano_id) REFERENCES matriculas_plano(id) ON DELETE CASCADE,
    FOREIGN KEY (instrutora_id) REFERENCES usuarios(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_aulas_data ON aulas_ministradas(data_aula);
  CREATE INDEX IF NOT EXISTS idx_aulas_instrutora ON aulas_ministradas(instrutora_id);
  CREATE INDEX IF NOT EXISTS idx_aulas_matricula ON aulas_ministradas(matricula_plano_id);
  CREATE INDEX IF NOT EXISTS idx_aulas_status ON aulas_ministradas(status);

  -- ==========================================
  -- TABELA: contratos_instrutoras
  -- ==========================================
  CREATE TABLE IF NOT EXISTS contratos_instrutoras (
    id INTEGER PRIMARY KEY,
    instrutora_id INTEGER NOT NULL,
    estudio_id INTEGER NOT NULL,
    percentual_pagamento REAL NOT NULL,
    data_inicio TEXT NOT NULL,
    data_fim TEXT,
    ativo INTEGER DEFAULT 1,
    FOREIGN KEY (instrutora_id) REFERENCES usuarios(id) ON DELETE CASCADE,
    FOREIGN KEY (estudio_id) REFERENCES estudios(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_contratos_instrutora ON contratos_instrutoras(instrutora_id);
  CREATE INDEX IF NOT EXISTS idx_contratos_ativo ON contratos_instrutoras(ativo);

  -- ==========================================
  -- TABELA: pagamentos_instrutoras
  -- ==========================================
  CREATE TABLE IF NOT EXISTS pagamentos_instrutoras (
    id INTEGER PRIMARY KEY,
    instrutora_id INTEGER NOT NULL,
    estudio_id INTEGER NOT NULL,
    mes INTEGER NOT NULL,
    ano INTEGER NOT NULL,
    total_aulas INTEGER DEFAULT 0,
    total_valor REAL DEFAULT 0,
    status TEXT CHECK(status IN ('pendente', 'pago', 'cancelado')),
    data_pagamento TEXT,
    observacoes TEXT,
    FOREIGN KEY (instrutora_id) REFERENCES usuarios(id) ON DELETE CASCADE,
    FOREIGN KEY (estudio_id) REFERENCES estudios(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_pagamentos_instrutora ON pagamentos_instrutoras(instrutora_id);
  CREATE INDEX IF NOT EXISTS idx_pagamentos_mes_ano ON pagamentos_instrutoras(mes, ano);

  -- ==========================================
  -- TABELA: sync_metadata
  -- ==========================================
  CREATE TABLE IF NOT EXISTS sync_metadata (
    entity TEXT PRIMARY KEY,
    last_sync_at TEXT,
    sync_count INTEGER DEFAULT 0
  );
`;

/**
 * Script SQL para dropar todas as tabelas
 */
export const DROP_TABLES = `
  DROP TABLE IF EXISTS pagamentos_instrutoras;
  DROP TABLE IF EXISTS contratos_instrutoras;
  DROP TABLE IF EXISTS aulas_ministradas;
  DROP TABLE IF EXISTS matriculas;
  DROP TABLE IF EXISTS matriculas_plano;
  DROP TABLE IF EXISTS planos;
  DROP TABLE IF EXISTS atribuicoes_instrutoras;
  DROP TABLE IF EXISTS horarios_disponiveis;
  DROP TABLE IF EXISTS dias_disponiveis;
  DROP TABLE IF EXISTS estudios;
  DROP TABLE IF EXISTS usuarios;
  DROP TABLE IF EXISTS sync_metadata;
`;

/**
 * Entidades que podem ser sincronizadas
 */
export const SYNC_ENTITIES = {
  USUARIOS: 'usuarios',
  ESTUDIOS: 'estudios',
  DIAS: 'dias_disponiveis',
  HORARIOS: 'horarios_disponiveis',
  ATRIBUICOES: 'atribuicoes_instrutoras',
  PLANOS: 'planos',
  MATRICULAS_PLANO: 'matriculas_plano',
  MATRICULAS: 'matriculas',
  AULAS: 'aulas_ministradas',
  CONTRATOS: 'contratos_instrutoras',
  PAGAMENTOS: 'pagamentos_instrutoras',
};
