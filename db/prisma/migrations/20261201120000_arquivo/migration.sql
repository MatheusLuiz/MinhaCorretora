-- Arquivos importados guardados em DISCO, não mais no banco (01/12/2026).
-- Antes: os bytes ficavam em importacao_arquivo.conteudo e comissao_arquivo.conteudo (BYTEA, ~250 MB),
-- e cada pg_dump levava tudo junto. Agora o arquivo fica em ARQUIVOS_DIR (.env), numa pasta pelo hash
-- SHA-256 (o mesmo conteúdo enviado duas vezes ocupa o disco uma vez só), e esta tabela guarda os dados.
-- Passo 1 de 2: cria app.arquivo e liga as duas tabelas; o conteúdo antigo é copiado para o disco pelo
-- script backend/scripts/migrar-arquivos-para-disco.ts. O passo 2 apaga as colunas "conteudo".
-- Não é auditada (é log, como app.importacao).

BEGIN;

CREATE TABLE "app"."arquivo" (
    "id" SERIAL NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "nome" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "tipo" VARCHAR(100),
    "origem" VARCHAR(30) NOT NULL,
    "importacao_id" INTEGER,
    "usuario_id" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "arquivo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT arquivo_sha256_ck CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT arquivo_tamanho_ck CHECK (tamanho >= 0),
    CONSTRAINT arquivo_origem_ck CHECK (origem IN ('importacao_producao', 'importacao_simulacao', 'comissao_extrato', 'script')),
    CONSTRAINT "arquivo_importacao_fk" FOREIGN KEY ("importacao_id") REFERENCES "app"."importacao"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT "arquivo_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);

CREATE INDEX "arquivo_sha256_ix" ON "app"."arquivo"("sha256");
CREATE INDEX "arquivo_criado_ix" ON "app"."arquivo"("criado_em" DESC);
CREATE INDEX "arquivo_importacao_ix" ON "app"."arquivo"("importacao_id");

COMMENT ON TABLE app.arquivo IS 'Arquivos enviados (importações, extratos de comissão, scripts). O conteúdo fica em disco: ARQUIVOS_DIR/<sha256[0..2]>/<sha256>';
COMMENT ON COLUMN app.arquivo.sha256 IS 'Hash do conteúdo: nome do arquivo em disco e detector de arquivo repetido';
COMMENT ON COLUMN app.arquivo.origem IS 'importacao_producao | importacao_simulacao | comissao_extrato | script';

ALTER TABLE "app"."importacao_arquivo" ADD COLUMN "arquivo_id" INTEGER,
  ALTER COLUMN "conteudo" DROP NOT NULL,
  ADD CONSTRAINT "importacao_arquivo_arquivo_fk" FOREIGN KEY ("arquivo_id") REFERENCES "app"."arquivo"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "importacao_arquivo_arquivo_ix" ON "app"."importacao_arquivo"("arquivo_id");

ALTER TABLE "app"."comissao_arquivo" ADD COLUMN "arquivo_id" INTEGER,
  ALTER COLUMN "conteudo" DROP NOT NULL,
  ADD CONSTRAINT "comissao_arquivo_arquivo_fk" FOREIGN KEY ("arquivo_id") REFERENCES "app"."arquivo"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "comissao_arquivo_arquivo_ix" ON "app"."comissao_arquivo"("arquivo_id");

COMMIT;
