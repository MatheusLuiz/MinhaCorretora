-- Cotação: comissão e produtores (usuário, 09/11/2026).
--  * app.cotacao_seguradora ganha, por seguradora: comissão % (escolhida no
--    cálculo da seguradora — muda o prêmio), prêmio líquido, franquia (ramos
--    com veículo) e importância segurada (demais ramos). "premio" continua
--    sendo o prêmio TOTAL (é por ele que saem as 3 melhores).
--  * app.cotacao_produtor: quem produz a cotação (funcionário da corretora OU
--    vendedor de loja) e a % de participação de cada um na comissão
--    (a soma é 100% — conferido na API, que grava todos juntos).
BEGIN;

-- 1) Valores por seguradora
ALTER TABLE app.cotacao_seguradora
  ADD COLUMN premio_liquido numeric(14,2),
  ADD COLUMN comissao_percentual numeric(5,2),
  ADD COLUMN franquia numeric(14,2),
  ADD COLUMN importancia_segurada numeric(14,2),
  ADD CONSTRAINT cotacao_seguradora_premio_liquido_ck CHECK (premio_liquido >= 0),
  ADD CONSTRAINT cotacao_seguradora_comissao_ck CHECK (comissao_percentual >= 0 AND comissao_percentual <= 100),
  ADD CONSTRAINT cotacao_seguradora_franquia_ck CHECK (franquia >= 0),
  ADD CONSTRAINT cotacao_seguradora_is_ck CHECK (importancia_segurada >= 0);
COMMENT ON COLUMN app.cotacao_seguradora.premio IS 'Prêmio TOTAL (com IOF): as 3 melhores saem do menor';
COMMENT ON COLUMN app.cotacao_seguradora.premio_liquido IS 'Prêmio líquido (sem IOF): base da comissão';
COMMENT ON COLUMN app.cotacao_seguradora.comissao_percentual IS 'Comissão % da corretora escolhida no cálculo da seguradora (muda o prêmio)';
COMMENT ON COLUMN app.cotacao_seguradora.franquia IS 'Franquia (ramos com veículo)';
COMMENT ON COLUMN app.cotacao_seguradora.importancia_segurada IS 'Importância segurada / LMI (ramos sem veículo)';

-- 2) Produtores da cotação
CREATE TABLE "app"."cotacao_produtor" (
    "id" SERIAL NOT NULL,
    "cotacao_id" INTEGER NOT NULL,
    "funcionario_id" INTEGER,
    "funcionario_loja_id" INTEGER,
    "percentual" NUMERIC(5,2) NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cotacao_produtor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT cotacao_produtor_cotacao_fk FOREIGN KEY (cotacao_id) REFERENCES app.cotacao(id) ON DELETE CASCADE,
    CONSTRAINT cotacao_produtor_funcionario_fk FOREIGN KEY (funcionario_id) REFERENCES app.funcionario(id) ON DELETE RESTRICT,
    CONSTRAINT cotacao_produtor_funcionario_loja_fk FOREIGN KEY (funcionario_loja_id) REFERENCES app.funcionario_loja(id) ON DELETE RESTRICT,
    CONSTRAINT cotacao_produtor_um_ck CHECK (num_nonnulls(funcionario_id, funcionario_loja_id) = 1),
    CONSTRAINT cotacao_produtor_percentual_ck CHECK (percentual > 0 AND percentual <= 100)
);
CREATE INDEX "cotacao_produtor_cotacao_ix" ON "app"."cotacao_produtor"("cotacao_id");
CREATE UNIQUE INDEX "cotacao_produtor_funcionario_uk" ON "app"."cotacao_produtor"("cotacao_id", "funcionario_id");
CREATE UNIQUE INDEX "cotacao_produtor_funcionario_loja_uk" ON "app"."cotacao_produtor"("cotacao_id", "funcionario_loja_id");
CREATE INDEX "cotacao_produtor_funcionario_ix" ON "app"."cotacao_produtor"("funcionario_id");
CREATE INDEX "cotacao_produtor_funcionario_loja_ix" ON "app"."cotacao_produtor"("funcionario_loja_id");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.cotacao_produtor FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.cotacao_produtor');
COMMENT ON TABLE app.cotacao_produtor IS 'Produtores da cotação (funcionário OU vendedor de loja) e a % de cada um na comissão; soma 100%.';

COMMIT;
