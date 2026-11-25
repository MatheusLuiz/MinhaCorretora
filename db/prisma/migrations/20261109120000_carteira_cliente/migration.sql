-- Carteira do cliente (usuário, 09/11/2026): no Quiver o grupo de produção
-- ficava no cliente E na apólice (informação duplicada). Agora:
--   * cliente (pessoa)  -> CARTEIRA: Teleport ou Corretora (cadastro em
--     Configurações › Clientes › Carteiras de cliente);
--   * apólice           -> GRUPO DE PRODUÇÃO (Escritório, Teleport - Loja...),
--     escolhido ao criar a apólice; todos os grupos ficam disponíveis,
--     sem depender da carteira do cliente.
-- pessoa.grupo_producao_id é REMOVIDA (decisão do usuário; não havia nenhuma
-- pessoa nem apólice cadastrada, então nada se perde).
BEGIN;

-- 1) Cadastro de carteiras
CREATE TABLE "app"."carteira_cliente" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "carteira_cliente_pkey" PRIMARY KEY ("id"),
    CONSTRAINT carteira_cliente_nome_ck CHECK (btrim(nome::text) <> '')
);
CREATE UNIQUE INDEX "carteira_cliente_nome_uk" ON "app"."carteira_cliente"("nome");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.carteira_cliente FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.carteira_cliente');

COMMENT ON TABLE app.carteira_cliente IS 'Carteira a que o cliente pertence (Teleport, Corretora). O grupo de produção fica na apólice.';
COMMENT ON COLUMN app.carteira_cliente.ativo IS 'Inativa = não aparece para novos clientes, mas mantém o histórico';

INSERT INTO app.carteira_cliente (nome, descricao) VALUES
  ('Teleport',  'Clientes de seguro Teleport (lojas e escritório)'),
  ('Corretora', 'Clientes da corretora');

-- 2) Cliente: sai o grupo de produção, entra a carteira (obrigatória)
ALTER TABLE "app"."pessoa" DROP CONSTRAINT "pessoa_grupo_producao_fk";
DROP INDEX "app"."pessoa_grupo_producao_ix";
ALTER TABLE "app"."pessoa" DROP COLUMN "grupo_producao_id";

ALTER TABLE "app"."pessoa" ADD COLUMN "carteira_cliente_id" INTEGER NOT NULL;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT "pessoa_carteira_cliente_fk" FOREIGN KEY ("carteira_cliente_id") REFERENCES "app"."carteira_cliente"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "pessoa_carteira_cliente_ix" ON "app"."pessoa"("carteira_cliente_id");
COMMENT ON COLUMN app.pessoa.carteira_cliente_id IS 'Carteira do cliente (Teleport, Corretora). O grupo de produção fica na apólice.';

-- 3) Apólice: grupo de produção (obrigatório)
ALTER TABLE "app"."apolice" ADD COLUMN "grupo_producao_id" INTEGER NOT NULL;
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_grupo_producao_fk" FOREIGN KEY ("grupo_producao_id") REFERENCES "app"."grupo_producao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "apolice_grupo_producao_ix" ON "app"."apolice"("grupo_producao_id");
COMMENT ON COLUMN app.apolice.grupo_producao_id IS 'Grupo de produção da apólice (Escritório, Teleport - Loja...): diferencia a produção no momento de criar a apólice.';
COMMENT ON TABLE app.grupo_producao IS 'Grupo de produção atribuído à APÓLICE (antes ficava no cliente)';
COMMENT ON COLUMN app.grupo_producao.ativo IS 'Inativo = não aparece para novas apólices, mas mantém o histórico';

-- 4) Tela (permissão) de Carteiras de cliente: Administrador com tudo
INSERT INTO acesso.tela (codigo, nome) VALUES ('carteira_cliente', 'Carteiras de cliente') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo = 'carteira_cliente'
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

COMMIT;
