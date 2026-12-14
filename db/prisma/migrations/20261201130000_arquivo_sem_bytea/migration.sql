-- Arquivos em disco, passo 2 de 2 (01/12/2026). Os 796 arquivos que estavam em BYTEA foram copiados para
-- ARQUIVOS_DIR (script migrar-arquivos-para-disco.ts, hash conferido um a um; removido depois de usado) e ligados por
-- arquivo_id. Apaga as colunas antigas e torna o arquivo_id obrigatório.
-- Backup antes: db/backup/minhacorretora_antes_arquivos_em_disco_20261201_091808.dump

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.importacao_arquivo WHERE arquivo_id IS NULL)
  OR EXISTS (SELECT 1 FROM app.comissao_arquivo WHERE arquivo_id IS NULL) THEN
    RAISE EXCEPTION 'Há linhas sem arquivo_id: rode antes o script migrar-arquivos-para-disco.ts (está no histórico do git, commit da migration 20261201120000_arquivo)';
  END IF;
END $$;

ALTER TABLE "app"."importacao_arquivo" DROP COLUMN "conteudo", ALTER COLUMN "arquivo_id" SET NOT NULL;
ALTER TABLE "app"."comissao_arquivo" DROP COLUMN "conteudo", ALTER COLUMN "arquivo_id" SET NOT NULL;

COMMIT;
