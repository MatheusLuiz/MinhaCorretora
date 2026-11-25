-- Comissão na cotação, como no Quiver (usuário, 24/11/2026: prints do Quiver — "% comissão do negócio",
-- "% comissão co-corretor", "% comissão da corretora", "Forma de recebimento da comissão", "Qtde parcelas";
-- "os valores são fixos em alguns casos e devem ser feitos na tela de configuração ... de cada seguradora").
--
-- 1) Formas de recebimento da comissão: cadastro em Configurações (o usuário preenche as opções do Quiver).
-- 2) Configuração por seguradora E ramo (app.seguradora_ramo, a mesma linha de "Ramos que opera"):
--    comissão padrão (e se é fixa), agenciamento padrão (e se é fixo; ex.: Porto Pet 150%) e forma de recebimento padrão.
-- 3) Cotação por seguradora: parcelas do prêmio, forma de recebimento, % do co-corretor e % de agenciamento.
--    A comissão da corretora = comissão do negócio − co-corretor (calculada; não é gravada).
BEGIN;

-- 1) Formas de recebimento
CREATE TABLE "app"."forma_recebimento" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "forma_recebimento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT forma_recebimento_nome_ck CHECK (btrim(nome::text) <> '')
);
CREATE UNIQUE INDEX "forma_recebimento_nome_uk" ON "app"."forma_recebimento"("nome");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.forma_recebimento FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.forma_recebimento');
COMMENT ON TABLE app.forma_recebimento IS 'Formas de recebimento da comissão (como no Quiver). Padrão por seguradora/ramo em seguradora_ramo; escolhida por seguradora na cotação';

-- 2) Configuração de comissão por seguradora e ramo
ALTER TABLE "app"."seguradora_ramo"
  ADD COLUMN "comissao_padrao" DECIMAL(5,2),
  ADD COLUMN "comissao_fixa" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "agenciamento_padrao" DECIMAL(6,2),
  ADD COLUMN "agenciamento_fixo" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "forma_recebimento_id" INTEGER;
ALTER TABLE "app"."seguradora_ramo"
  ADD CONSTRAINT seguradora_ramo_comissao_ck CHECK (comissao_padrao IS NULL OR comissao_padrao BETWEEN 0 AND 100),
  ADD CONSTRAINT seguradora_ramo_comissao_fixa_ck CHECK (NOT comissao_fixa OR comissao_padrao IS NOT NULL),
  ADD CONSTRAINT seguradora_ramo_agenciamento_ck CHECK (agenciamento_padrao IS NULL OR agenciamento_padrao BETWEEN 0 AND 1000),
  ADD CONSTRAINT seguradora_ramo_agenciamento_fixo_ck CHECK (NOT agenciamento_fixo OR agenciamento_padrao IS NOT NULL),
  ADD CONSTRAINT "seguradora_ramo_forma_recebimento_fk" FOREIGN KEY ("forma_recebimento_id") REFERENCES "app"."forma_recebimento"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "seguradora_ramo_forma_recebimento_ix" ON "app"."seguradora_ramo"("forma_recebimento_id");
COMMENT ON COLUMN app.seguradora_ramo.comissao_padrao IS 'Comissão % que a cotação deste ramo já traz para a seguradora';
COMMENT ON COLUMN app.seguradora_ramo.comissao_fixa IS 'Comissão fixa: a cotação usa sempre a comissão padrão (não deixa mudar)';
COMMENT ON COLUMN app.seguradora_ramo.agenciamento_padrao IS 'Agenciamento % padrão (Vida, Saúde, Pet...; pode passar de 100%, ex.: Porto Pet 150%)';
COMMENT ON COLUMN app.seguradora_ramo.agenciamento_fixo IS 'Agenciamento fixo: a cotação usa sempre o agenciamento padrão';
COMMENT ON COLUMN app.seguradora_ramo.forma_recebimento_id IS 'Forma de recebimento da comissão que a cotação já traz';

-- 3) Cotação por seguradora
ALTER TABLE "app"."cotacao_seguradora"
  ADD COLUMN "parcelas" SMALLINT,
  ADD COLUMN "forma_recebimento_id" INTEGER,
  ADD COLUMN "comissao_cocorretor" DECIMAL(5,2),
  ADD COLUMN "agenciamento_percentual" DECIMAL(6,2);
ALTER TABLE "app"."cotacao_seguradora"
  ADD CONSTRAINT cotacao_seguradora_parcelas_ck CHECK (parcelas IS NULL OR parcelas BETWEEN 1 AND 48),
  ADD CONSTRAINT cotacao_seguradora_cocorretor_ck CHECK (comissao_cocorretor IS NULL OR (comissao_cocorretor >= 0 AND comissao_cocorretor <= coalesce(comissao_percentual, 0))),
  ADD CONSTRAINT cotacao_seguradora_agenciamento_ck CHECK (agenciamento_percentual IS NULL OR agenciamento_percentual BETWEEN 0 AND 1000),
  ADD CONSTRAINT "cotacao_seguradora_forma_recebimento_fk" FOREIGN KEY ("forma_recebimento_id") REFERENCES "app"."forma_recebimento"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "cotacao_seguradora_forma_recebimento_ix" ON "app"."cotacao_seguradora"("forma_recebimento_id");
COMMENT ON COLUMN app.cotacao_seguradora.parcelas IS 'Quantidade de parcelas do prêmio (à vista = 1): decide a faixa do repasse ao produtor';
COMMENT ON COLUMN app.cotacao_seguradora.forma_recebimento_id IS 'Forma de recebimento da comissão';
COMMENT ON COLUMN app.cotacao_seguradora.comissao_cocorretor IS '% da comissão do negócio que vai para o co-corretor; comissão da corretora = comissao_percentual − esta';
COMMENT ON COLUMN app.cotacao_seguradora.agenciamento_percentual IS 'Agenciamento % (Vida, Saúde, Pet...)';

-- Tela do cadastro (Configurações › Seguradoras › Formas de recebimento)
INSERT INTO acesso.tela (codigo, nome) VALUES ('forma_recebimento', 'Formas de recebimento') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo = 'forma_recebimento'
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

COMMIT;
