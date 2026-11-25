-- Comissões RECEBIDAS (usuário, 12/11/2026: "a comissão estimada por mês (o gráfico), ajuste para
-- comissão recebida"). Cópia do relatório RptComissaoReceb do Quiver, uma linha por parcela recebida.
-- Cópia de relatório: sem auditoria; a carga (npm run importar:comissoes-recebidas) substitui o
-- período de recebimento do arquivo.
BEGIN;

CREATE TABLE "app"."comissao_recebida" (
    "id" SERIAL NOT NULL,
    "data_recebimento" DATE NOT NULL,
    "data_vencimento" DATE,
    "data_recibo" DATE,
    "seguradora" TEXT NOT NULL,
    "cliente" TEXT,
    "cliente_documento" TEXT,
    "apolice" TEXT,
    "endosso" TEXT,
    "proposta" TEXT,
    "produto" TEXT,
    "ramo" TEXT,
    "parcela" TEXT,
    "tipo_parcela" TEXT,
    "tipo_documento" TEXT,
    "recibo" TEXT,
    "premio" DECIMAL(14,2),
    "percentual" DECIMAL(9,4),
    "valor" DECIMAL(14,2) NOT NULL,
    "importado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comissao_recebida_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "comissao_recebida_data_ix" ON "app"."comissao_recebida"("data_recebimento");
CREATE INDEX "comissao_recebida_proposta_ix" ON "app"."comissao_recebida"("proposta");

COMMENT ON TABLE app.comissao_recebida IS 'Comissões recebidas (cópia do RptComissaoReceb do Quiver, uma linha por parcela). Carga: npm run importar:comissoes-recebidas';
COMMENT ON COLUMN app.comissao_recebida.cliente_documento IS 'CPF (11) ou CNPJ (14), só dígitos';
COMMENT ON COLUMN app.comissao_recebida.proposta IS 'Proposta do Quiver (casa com a coluna Proposta do RptAnaliseProducao)';

COMMIT;
