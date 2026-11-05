-- Adiciona a coluna notif_substituicao na tabela estudio.
-- O handler patch_notif_config sempre referencia esta coluna no UPDATE (COALESCE),
-- mas ela nunca foi criada por nenhuma migration — causava 500 ao salvar qualquer toggle.

ALTER TABLE estudio
  ADD COLUMN IF NOT EXISTS notif_substituicao BOOLEAN NOT NULL DEFAULT TRUE;
