-- Relatórios de comissão das seguradoras enviados pela tela Importar dados (usuário, 24/11/2026: as
-- seguradoras não apareciam em Importar dados). O arquivo fica guardado (aguardando) até o modelo daquela
-- seguradora ser configurado; depois a importação lê daqui. Não auditada (é arquivo/log).
BEGIN;

CREATE TABLE "app"."comissao_arquivo" (
    "id" SERIAL NOT NULL,
    "seguradora_id" INTEGER NOT NULL,
    "modelo_id" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "conteudo" BYTEA NOT NULL,
    "situacao" VARCHAR(12) NOT NULL DEFAULT 'aguardando',
    "observacao" TEXT,
    "usuario_id" TEXT NOT NULL,
    "enviado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "comissao_arquivo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "comissao_arquivo_situacao_ck" CHECK ("situacao" IN ('aguardando', 'importado', 'descartado'))
);

CREATE INDEX "comissao_arquivo_seguradora_ix" ON "app"."comissao_arquivo"("seguradora_id", "enviado_em" DESC);

ALTER TABLE "app"."comissao_arquivo" ADD CONSTRAINT "comissao_arquivo_seguradora_fk" FOREIGN KEY ("seguradora_id") REFERENCES "app"."seguradora"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."comissao_arquivo" ADD CONSTRAINT "comissao_arquivo_modelo_fk" FOREIGN KEY ("modelo_id") REFERENCES "app"."importacao_modelo"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."comissao_arquivo" ADD CONSTRAINT "comissao_arquivo_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

COMMENT ON TABLE app.comissao_arquivo IS 'Relatórios de comissão enviados por seguradora (aguardando | importado | descartado)';

COMMIT;
