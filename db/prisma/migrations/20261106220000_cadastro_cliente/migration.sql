-- Cadastro de cliente (usuário, 06/11/2026): dados de PF/PJ, grupo de produção,
-- observação, vários telefones e e-mails (um principal de cada) e endereço.
BEGIN;

-- ─────────── pessoa: novos campos ───────────
ALTER TABLE "app"."pessoa" ADD COLUMN     "data_nascimento" DATE,
ADD COLUMN     "estado_civil" TEXT,
ADD COLUMN     "grupo_producao_id" INTEGER,
ADD COLUMN     "inscricao_estadual" TEXT,
ADD COLUMN     "nome_fantasia" TEXT,
ADD COLUMN     "observacao" TEXT,
ADD COLUMN     "profissao" TEXT,
ADD COLUMN     "responsavel" TEXT,
ADD COLUMN     "rg" TEXT,
ADD COLUMN     "sexo" CHAR(1);

ALTER TABLE app.pessoa
  ADD CONSTRAINT pessoa_sexo_ck CHECK (sexo IN ('M', 'F')),
  ADD CONSTRAINT pessoa_estado_civil_ck CHECK (estado_civil IN ('solteiro', 'casado', 'uniao_estavel', 'divorciado', 'separado', 'viuvo')),
  ADD CONSTRAINT pessoa_nascimento_ck CHECK (data_nascimento BETWEEN DATE '1900-01-01' AND CURRENT_DATE),
  -- Dados de PF só em PF; de PJ só em PJ.
  ADD CONSTRAINT pessoa_dados_pf_ck CHECK (tipo_pessoa = 'PF' OR (data_nascimento IS NULL AND sexo IS NULL AND estado_civil IS NULL AND rg IS NULL AND profissao IS NULL)),
  ADD CONSTRAINT pessoa_dados_pj_ck CHECK (tipo_pessoa = 'PJ' OR (nome_fantasia IS NULL AND inscricao_estadual IS NULL AND responsavel IS NULL));

-- ─────────── telefones ───────────
CREATE TABLE "app"."pessoa_telefone" (
    "id" SERIAL NOT NULL,
    "pessoa_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "whatsapp" BOOLEAN NOT NULL DEFAULT false,
    "principal" BOOLEAN NOT NULL DEFAULT false,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pessoa_telefone_pkey" PRIMARY KEY ("id"),
    CONSTRAINT pessoa_telefone_tipo_ck CHECK (tipo IN ('celular', 'fixo', 'comercial')),
    CONSTRAINT pessoa_telefone_numero_ck CHECK (numero ~ '^[1-9][0-9][0-9]{8,9}$')
);

-- ─────────── e-mails ───────────
CREATE TABLE "app"."pessoa_email" (
    "id" SERIAL NOT NULL,
    "pessoa_id" INTEGER NOT NULL,
    "email" CITEXT NOT NULL,
    "principal" BOOLEAN NOT NULL DEFAULT false,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pessoa_email_pkey" PRIMARY KEY ("id"),
    CONSTRAINT pessoa_email_formato_ck CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);

-- ─────────── endereço ───────────
CREATE TABLE "app"."pessoa_endereco" (
    "id" SERIAL NOT NULL,
    "pessoa_id" INTEGER NOT NULL,
    "logradouro_id" INTEGER NOT NULL,
    "cep" CHAR(8),
    "numero" TEXT,
    "complemento" TEXT,
    "principal" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pessoa_endereco_pkey" PRIMARY KEY ("id"),
    CONSTRAINT pessoa_endereco_cep_ck CHECK (cep ~ '^[0-9]{8}$')
);

CREATE UNIQUE INDEX "pessoa_telefone_uk" ON "app"."pessoa_telefone"("pessoa_id", "numero");
CREATE UNIQUE INDEX "pessoa_telefone_principal_uk" ON "app"."pessoa_telefone"("pessoa_id") WHERE (principal);
CREATE UNIQUE INDEX "pessoa_email_uk" ON "app"."pessoa_email"("pessoa_id", "email");
CREATE UNIQUE INDEX "pessoa_email_principal_uk" ON "app"."pessoa_email"("pessoa_id") WHERE (principal);
CREATE INDEX "pessoa_endereco_logradouro_ix" ON "app"."pessoa_endereco"("logradouro_id");
CREATE UNIQUE INDEX "pessoa_endereco_principal_uk" ON "app"."pessoa_endereco"("pessoa_id") WHERE (principal);

ALTER TABLE "app"."pessoa_telefone" ADD CONSTRAINT "pessoa_telefone_pessoa_fk" FOREIGN KEY ("pessoa_id") REFERENCES "app"."pessoa"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa_email" ADD CONSTRAINT "pessoa_email_pessoa_fk" FOREIGN KEY ("pessoa_id") REFERENCES "app"."pessoa"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa_endereco" ADD CONSTRAINT "pessoa_endereco_pessoa_fk" FOREIGN KEY ("pessoa_id") REFERENCES "app"."pessoa"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa_endereco" ADD CONSTRAINT "pessoa_endereco_logradouro_fk" FOREIGN KEY ("logradouro_id") REFERENCES "app"."logradouro"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT "pessoa_grupo_producao_fk" FOREIGN KEY ("grupo_producao_id") REFERENCES "app"."grupo_producao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

CREATE INDEX pessoa_grupo_producao_ix ON app.pessoa (grupo_producao_id);

-- atualizado_em automático e auditoria (o app grava com minhacorretora_app)
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.pessoa_telefone FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.pessoa_email FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.pessoa_endereco FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.pessoa_telefone');
SELECT auditoria.fn_habilitar_auditoria('app.pessoa_email');
SELECT auditoria.fn_habilitar_auditoria('app.pessoa_endereco');

GRANT SELECT, INSERT, UPDATE, DELETE ON app.pessoa_telefone, app.pessoa_email, app.pessoa_endereco TO minhacorretora_app;
GRANT USAGE, SELECT ON SEQUENCE app.pessoa_telefone_id_seq, app.pessoa_email_id_seq, app.pessoa_endereco_id_seq TO minhacorretora_app;

COMMIT;
