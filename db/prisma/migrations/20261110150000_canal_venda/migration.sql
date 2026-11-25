-- Canal de venda e unidade (usuário, 10/11/2026: padronizar o "grupo de produção"
-- do Quiver, que juntava num texto só produtor, tipo, canal, unidade e Teleport;
-- ex.: "FULANA/REN.CENTRAL RENOVAÇÃO/TELEPORT").
-- Agora cada pedaço tem seu campo:
--   produtor          -> apolice.funcionario_id / funcionario_loja_id (já existia)
--   REN/NOVOS/PROS    -> apolice.tipo_seguro_id (já existia)
--   canal             -> apolice.canal_venda_id   (NOVO: Central de Renovação, Credi, Porto Atendimento...)
--   unidade / loja    -> apolice.unidade_venda_id (NOVO: Credi/Capinzal, concessionária, loja do Teleport...)
--   .N / .U           -> apolice.veiculo_zero_km  (NOVO: carro novo ou usado)
--   /TELEPORT         -> apolice.grupo_producao_id (já existia)
-- A cotação também ganha canal e unidade (a apólice herda da cotação).
BEGIN;

-- 1) Canais de venda
CREATE TABLE "app"."canal_venda" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "exige_unidade" BOOLEAN NOT NULL DEFAULT false,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "canal_venda_pkey" PRIMARY KEY ("id"),
    CONSTRAINT canal_venda_nome_ck CHECK (btrim(nome::text) <> '')
);
CREATE UNIQUE INDEX "canal_venda_nome_uk" ON "app"."canal_venda"("nome");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.canal_venda FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.canal_venda');
COMMENT ON TABLE app.canal_venda IS 'Por onde o negócio veio (Central de Renovação, Central de Venda, Credi, Porto Atendimento...). Substitui o meio do texto "grupo de produção" do Quiver.';
COMMENT ON COLUMN app.canal_venda.exige_unidade IS 'A apólice/cotação deste canal precisa informar a unidade (ex.: Credi: qual loja/local)';
COMMENT ON COLUMN app.canal_venda.ativo IS 'Inativo = não aparece para novas apólices, mas mantém o histórico';

-- 2) Unidades (local/loja) de cada canal
CREATE TABLE "app"."unidade_venda" (
    "id" SERIAL NOT NULL,
    "canal_venda_id" INTEGER NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "unidade_venda_pkey" PRIMARY KEY ("id"),
    CONSTRAINT unidade_venda_nome_ck CHECK (btrim(nome::text) <> ''),
    CONSTRAINT "unidade_venda_canal_venda_fk" FOREIGN KEY ("canal_venda_id") REFERENCES "app"."canal_venda"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    -- para a FK composta (a unidade tem que ser do mesmo canal da apólice/cotação)
    CONSTRAINT "unidade_venda_id_canal_uk" UNIQUE ("id", "canal_venda_id")
);
CREATE UNIQUE INDEX "unidade_venda_canal_nome_uk" ON "app"."unidade_venda"("canal_venda_id", "nome");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.unidade_venda FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.unidade_venda');
COMMENT ON TABLE app.unidade_venda IS 'Local/loja dentro do canal (Credi: Capinzal, Capinzal - Diretoria...; Concessionária: Curitiba - BYD Portão; Teleport: loja)';

-- 3) Apólice: canal, unidade e carro 0 km
ALTER TABLE "app"."apolice" ADD COLUMN "canal_venda_id" INTEGER;
ALTER TABLE "app"."apolice" ADD COLUMN "unidade_venda_id" INTEGER;
ALTER TABLE "app"."apolice" ADD COLUMN "veiculo_zero_km" BOOLEAN;
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_canal_venda_fk" FOREIGN KEY ("canal_venda_id") REFERENCES "app"."canal_venda"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_unidade_venda_fk" FOREIGN KEY ("unidade_venda_id", "canal_venda_id") REFERENCES "app"."unidade_venda"("id", "canal_venda_id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."apolice" ADD CONSTRAINT apolice_unidade_com_canal_ck CHECK (unidade_venda_id IS NULL OR canal_venda_id IS NOT NULL);
CREATE INDEX "apolice_canal_venda_ix" ON "app"."apolice"("canal_venda_id");
CREATE INDEX "apolice_unidade_venda_ix" ON "app"."apolice"("unidade_venda_id");
COMMENT ON COLUMN app.apolice.canal_venda_id IS 'Canal de venda (app.canal_venda)';
COMMENT ON COLUMN app.apolice.unidade_venda_id IS 'Unidade/loja do canal (app.unidade_venda; tem que ser do mesmo canal)';
COMMENT ON COLUMN app.apolice.veiculo_zero_km IS 'Carro novo (true) ou usado (false); NULL = não informado. Do Quiver: final .N / .U do grupo de produção';

-- 4) Cotação: canal e unidade (a apólice herda)
ALTER TABLE "app"."cotacao" ADD COLUMN "canal_venda_id" INTEGER;
ALTER TABLE "app"."cotacao" ADD COLUMN "unidade_venda_id" INTEGER;
ALTER TABLE "app"."cotacao" ADD CONSTRAINT "cotacao_canal_venda_fk" FOREIGN KEY ("canal_venda_id") REFERENCES "app"."canal_venda"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."cotacao" ADD CONSTRAINT "cotacao_unidade_venda_fk" FOREIGN KEY ("unidade_venda_id", "canal_venda_id") REFERENCES "app"."unidade_venda"("id", "canal_venda_id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."cotacao" ADD CONSTRAINT cotacao_unidade_com_canal_ck CHECK (unidade_venda_id IS NULL OR canal_venda_id IS NOT NULL);
CREATE INDEX "cotacao_canal_venda_ix" ON "app"."cotacao"("canal_venda_id");
CREATE INDEX "cotacao_unidade_venda_ix" ON "app"."cotacao"("unidade_venda_id");

-- 5) Telas de permissão (Configurações › Apólices): Administrador com tudo
INSERT INTO acesso.tela (codigo, nome) VALUES ('canal_venda', 'Canais de venda'), ('unidade_venda', 'Unidades de venda') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo IN ('canal_venda', 'unidade_venda')
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

COMMIT;
