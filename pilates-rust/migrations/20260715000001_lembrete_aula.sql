-- Antecedência (horas) do lembrete de aula enviado ao aluno. Configurável por estúdio.
ALTER TABLE estudio
    ADD COLUMN IF NOT EXISTS lembrete_aula_horas INT NOT NULL DEFAULT 3;
