-- Cadastro de cliente em abas (usuário, 06/11/2026):
-- Ramos = ramos de interesse do cliente; Cotação = abre, já no cadastro,
-- uma cotação por ramo (do usuário logado), com tipo (Novo/Renovação).
-- Não há cotações gravadas ainda, então ramo e tipo entram como obrigatórios.
BEGIN;

ALTER TABLE "app"."cotacao" ADD COLUMN     "observacao" TEXT,
ADD COLUMN     "ramo_id" INTEGER NOT NULL,
ADD COLUMN     "tipo_seguro_id" INTEGER NOT NULL;

CREATE TABLE "app"."pessoa_ramo" (
    "id" SERIAL NOT NULL,
    "pessoa_id" INTEGER NOT NULL,
    "ramo_id" INTEGER NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pessoa_ramo_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pessoa_ramo_ramo_ix" ON "app"."pessoa_ramo"("ramo_id");
CREATE UNIQUE INDEX "pessoa_ramo_uk" ON "app"."pessoa_ramo"("pessoa_id", "ramo_id");
CREATE INDEX "cotacao_ramo_ix" ON "app"."cotacao"("ramo_id");
CREATE INDEX "cotacao_tipo_seguro_ix" ON "app"."cotacao"("tipo_seguro_id");

ALTER TABLE "app"."pessoa_ramo" ADD CONSTRAINT "pessoa_ramo_pessoa_fk" FOREIGN KEY ("pessoa_id") REFERENCES "app"."pessoa"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa_ramo" ADD CONSTRAINT "pessoa_ramo_ramo_fk" FOREIGN KEY ("ramo_id") REFERENCES "app"."ramo"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."cotacao" ADD CONSTRAINT "cotacao_ramo_fk" FOREIGN KEY ("ramo_id") REFERENCES "app"."ramo"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."cotacao" ADD CONSTRAINT "cotacao_tipo_seguro_fk" FOREIGN KEY ("tipo_seguro_id") REFERENCES "app"."tipo_seguro"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

SELECT auditoria.fn_habilitar_auditoria('app.pessoa_ramo');
GRANT SELECT, INSERT, UPDATE, DELETE ON app.pessoa_ramo TO minhacorretora_app;
GRANT USAGE, SELECT ON SEQUENCE app.pessoa_ramo_id_seq TO minhacorretora_app;

COMMIT;
