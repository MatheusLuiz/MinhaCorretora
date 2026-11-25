-- Atendimentos do cliente (usuário, 11/11/2026): a ficha do cliente ganha as abas Apólices,
-- Atendimento e Sinistros. Atendimento = cada contato registrado (canal, assunto, descrição, quem
-- atendeu), mostrado junto com as cotações e as ocorrências.
BEGIN;

CREATE TABLE "app"."atendimento" (
    "id" SERIAL NOT NULL,
    "pessoa_id" INTEGER NOT NULL,
    "data_hora" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "canal" TEXT NOT NULL,
    "assunto" TEXT NOT NULL,
    "descricao" TEXT,
    "usuario_id" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "atendimento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT atendimento_canal_ck CHECK (canal IN ('telefone', 'whatsapp', 'email', 'presencial', 'outro')),
    CONSTRAINT atendimento_assunto_ck CHECK (btrim(assunto) <> '')
);
ALTER TABLE "app"."atendimento" ADD CONSTRAINT "atendimento_pessoa_fk" FOREIGN KEY ("pessoa_id") REFERENCES "app"."pessoa"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "app"."atendimento" ADD CONSTRAINT "atendimento_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "atendimento_pessoa_ix" ON "app"."atendimento"("pessoa_id", "data_hora" DESC);
CREATE INDEX "atendimento_usuario_ix" ON "app"."atendimento"("usuario_id");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.atendimento FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.atendimento');
COMMENT ON TABLE app.atendimento IS 'Atendimentos do cliente: cada contato registrado na ficha (aba Atendimento)';
COMMENT ON COLUMN app.atendimento.canal IS 'telefone, whatsapp, email, presencial, outro';
COMMENT ON COLUMN app.atendimento.usuario_id IS 'Quem atendeu/registrou (usuário logado)';

COMMIT;
