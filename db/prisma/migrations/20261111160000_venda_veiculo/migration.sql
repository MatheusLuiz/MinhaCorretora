-- Vendas de carros das lojas (usuário, 11/11/2026: "dashboard de vendas de carros x seguros emitidos";
-- trazer do banco do grupo — DTWH, dealers."UNION_VIEW_VENDA_VEICULOS" — e gravar aqui, com os vendedores).
-- Uma linha por nota fiscal do DTWH (inclusive devolução, sinal -1). Cópia do BI: sem auditoria; a carga
-- (npm run importar:vendas) substitui o mês inteiro.
BEGIN;

CREATE TABLE "app"."venda_veiculo" (
    "id" SERIAL NOT NULL,
    "id_origem" UUID NOT NULL,
    "data" DATE NOT NULL,
    "loja_id" INTEGER,
    "loja_origem" TEXT NOT NULL,
    "funcionario_loja_id" INTEGER,
    "vendedor_nome" TEXT,
    "vendedor_cpf" VARCHAR(11),
    "cliente_nome" TEXT,
    "cliente_documento" TEXT,
    "tipo_pessoa" CHAR(1),
    "tipo_venda" VARCHAR(2) NOT NULL,
    "sinal" SMALLINT NOT NULL,
    "transacao" TEXT,
    "departamento_veiculo" TEXT,
    "nota_fiscal" TEXT,
    "chassi" TEXT,
    "placa" TEXT,
    "marca" TEXT,
    "modelo" TEXT,
    "ano_modelo" SMALLINT,
    "valor_venda" DECIMAL(14,2),
    "importado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "venda_veiculo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT venda_veiculo_tipo_ck CHECK (tipo_venda IN ('VN', 'VU', 'VD')),
    CONSTRAINT venda_veiculo_sinal_ck CHECK (sinal IN (1, -1)),
    CONSTRAINT venda_veiculo_pessoa_ck CHECK (tipo_pessoa IS NULL OR tipo_pessoa IN ('F', 'J', 'O'))
);
CREATE UNIQUE INDEX "venda_veiculo_origem_uk" ON "app"."venda_veiculo"("id_origem");
CREATE INDEX "venda_veiculo_data_ix" ON "app"."venda_veiculo"("data");
CREATE INDEX "venda_veiculo_loja_ix" ON "app"."venda_veiculo"("loja_id");
CREATE INDEX "venda_veiculo_vendedor_ix" ON "app"."venda_veiculo"("funcionario_loja_id");
CREATE INDEX "venda_veiculo_cliente_ix" ON "app"."venda_veiculo"("cliente_documento");
ALTER TABLE "app"."venda_veiculo" ADD CONSTRAINT "venda_veiculo_loja_fk" FOREIGN KEY ("loja_id") REFERENCES "app"."loja"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "app"."venda_veiculo" ADD CONSTRAINT "venda_veiculo_vendedor_fk" FOREIGN KEY ("funcionario_loja_id") REFERENCES "app"."funcionario_loja"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

COMMENT ON TABLE app.venda_veiculo IS 'Vendas de veículos das lojas (cópia do DTWH, uma linha por nota; devolução = sinal -1). Carga: npm run importar:vendas';
COMMENT ON COLUMN app.venda_veiculo.tipo_venda IS 'VN = novo, VU = usado, VD = venda direta (frotista)';
COMMENT ON COLUMN app.venda_veiculo.cliente_documento IS 'CPF (11) ou CNPJ (14) do comprador, só dígitos: casa com pessoa.cpf_cnpj';

COMMIT;
