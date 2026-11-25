-- Funcionários de loja x Produtores de loja (usuário, 10/11/2026).
--   funcionario_loja = os vendedores das concessionárias (carga do DTWH: CPF, nome, loja, departamento).
--   produtor_loja    = cadastro SEPARADO de quem produz seguro pelas lojas (Teleport). É ele que
--                      aparece como produtor na cotação e no fechamento da apólice.
-- A apólice e a cotação passam a apontar para produtor_loja (o banco estava vazio).
BEGIN;

-- 1) Funcionário de loja: CPF (chave da carga) e departamento
ALTER TABLE "app"."funcionario_loja" ADD COLUMN "cpf" TEXT;
ALTER TABLE "app"."funcionario_loja" ADD COLUMN "departamento" TEXT;
ALTER TABLE "app"."funcionario_loja" ADD CONSTRAINT funcionario_loja_cpf_ck CHECK (cpf IS NULL OR app.cpf_cnpj_valido(cpf, 'PF'));
CREATE UNIQUE INDEX "funcionario_loja_cpf_uk" ON "app"."funcionario_loja"("cpf");
COMMENT ON TABLE app.funcionario_loja IS 'Vendedores das concessionárias (carga do DTWH: backend/scripts/importar-funcionarios-loja-dtwh.ts)';
COMMENT ON COLUMN app.funcionario_loja.cpf IS 'CPF (11 dígitos; o DTWH manda sem os zeros da frente). Chave da carga';
COMMENT ON COLUMN app.funcionario_loja.departamento IS 'DEPARTAMENTO_VENDEDOR do DTWH: NOVOS, USADOS, FROTA, REPASSE';

-- 2) Produtores de loja
CREATE TABLE "app"."produtor_loja" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,
    "cpf" TEXT,
    "loja_id" INTEGER,
    "email" CITEXT,
    "telefone" TEXT,
    "observacao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "produtor_loja_pkey" PRIMARY KEY ("id"),
    CONSTRAINT produtor_loja_nome_ck CHECK (btrim(nome) <> ''),
    CONSTRAINT produtor_loja_cpf_ck CHECK (cpf IS NULL OR app.cpf_cnpj_valido(cpf, 'PF')),
    CONSTRAINT produtor_loja_email_ck CHECK (email IS NULL OR email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    CONSTRAINT "produtor_loja_loja_fk" FOREIGN KEY ("loja_id") REFERENCES "app"."loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "produtor_loja_cpf_uk" ON "app"."produtor_loja"("cpf");
CREATE UNIQUE INDEX "produtor_loja_email_uk" ON "app"."produtor_loja"("email");
CREATE INDEX "produtor_loja_loja_ix" ON "app"."produtor_loja"("loja_id");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.produtor_loja FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.produtor_loja');
COMMENT ON TABLE app.produtor_loja IS 'Quem produz seguro pelas lojas (Teleport). Cadastro separado dos vendedores do DTWH. Produtor da cotação/apólice';

-- 3) Apólice e cotação: produtor de loja
ALTER TABLE "app"."apolice" DROP CONSTRAINT "apolice_funcionario_loja_fk";
ALTER TABLE "app"."apolice" RENAME COLUMN "funcionario_loja_id" TO "produtor_loja_id";
ALTER INDEX "app"."apolice_funcionario_loja_ix" RENAME TO "apolice_produtor_loja_ix";
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_produtor_loja_fk" FOREIGN KEY ("produtor_loja_id") REFERENCES "app"."produtor_loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
COMMENT ON COLUMN app.apolice.produtor_loja_id IS 'Produtor de loja que fechou (app.produtor_loja); no máximo um entre funcionario_id e produtor_loja_id';

ALTER TABLE "app"."cotacao_produtor" DROP CONSTRAINT "cotacao_produtor_funcionario_loja_fk";
ALTER TABLE "app"."cotacao_produtor" RENAME COLUMN "funcionario_loja_id" TO "produtor_loja_id";
ALTER INDEX "app"."cotacao_produtor_funcionario_loja_uk" RENAME TO "cotacao_produtor_produtor_loja_uk";
ALTER INDEX "app"."cotacao_produtor_funcionario_loja_ix" RENAME TO "cotacao_produtor_produtor_loja_ix";
ALTER TABLE "app"."cotacao_produtor" ADD CONSTRAINT "cotacao_produtor_produtor_loja_fk" FOREIGN KEY ("produtor_loja_id") REFERENCES "app"."produtor_loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- 4) Tela (Configurações › Lojas): Administrador com tudo
INSERT INTO acesso.tela (codigo, nome) VALUES ('produtor_loja', 'Produtores de loja') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo = 'produtor_loja'
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

COMMIT;
