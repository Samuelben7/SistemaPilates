-- Cor primária do estudio (white-label). Default = roxo mova (#8b3dff).
ALTER TABLE estudio
  ADD COLUMN IF NOT EXISTS cor_primaria VARCHAR(9) NOT NULL DEFAULT '#8b3dff'
    CHECK (cor_primaria ~ '^#[0-9A-Fa-f]{6}$');
