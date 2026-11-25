-- PARCELAS DE COMISSÃO PENDENTES (usuário, 13/11/2026: "Financeiro pode colocar a de parcelas
-- pendentes"). Fotografia do relatório RptComissaoPend do Quiver (Comissões › Pendentes): cada carga
-- SUBSTITUI a anterior inteira (o que está em aberto hoje). Tela Financeiro (/financeiro, tela
-- "financeiro"): envia o arquivo, vê o total em aberto, vencidas, agrupado, e baixa em Excel.
BEGIN;

CREATE TABLE app.comissao_pendente (
  id                  SERIAL PRIMARY KEY,
  documento           BIGINT,                 -- "Documento" do Quiver (= apolice.id_origem das apólices quiver_relatorio)
  apolice_id          INTEGER REFERENCES app.apolice(id) ON DELETE SET NULL,
  ramo_id             INTEGER REFERENCES app.ramo(id) ON DELETE SET NULL,
  seguradora          TEXT NOT NULL,
  segurado            TEXT,
  apolice             TEXT,
  endosso             TEXT,
  proposta            TEXT,
  produto             TEXT,
  parcela             TEXT,                   -- "Parcelas" (ex.: 4/7)
  tipo_parcela        TEXT,                   -- "Descrição tipo de parcela" (Comissão, Estorno...)
  vencimento          DATE,
  previsao_pagamento  DATE,                   -- "Prev Pagto"
  valor               NUMERIC(14,2) NOT NULL,
  grupo_producao      TEXT,                   -- "Grupo de produção" do Quiver (produtor)
  tipo_negocio        TEXT,
  inadimplente        BOOLEAN NOT NULL DEFAULT false,
  data_cancelamento   DATE,
  motivo_cancelamento TEXT,
  data_emissao        DATE,
  arquivo             TEXT,                   -- nome do arquivo da carga
  importado_em        TIMESTAMPTZ NOT NULL DEFAULT now(),
  importado_por       TEXT REFERENCES auth."user"(id) ON DELETE SET NULL
);
CREATE INDEX comissao_pendente_prev_ix ON app.comissao_pendente (previsao_pagamento);
CREATE INDEX comissao_pendente_ramo_ix ON app.comissao_pendente (ramo_id);
CREATE INDEX comissao_pendente_apolice_ix ON app.comissao_pendente (apolice_id);

COMMENT ON TABLE app.comissao_pendente IS 'Parcelas de comissão em aberto (RptComissaoPend do Quiver); cada carga substitui a anterior';

-- Financeiro com rota própria (já existia a tela "financeiro", ainda sem página).
UPDATE acesso.tela SET nome = 'Financeiro (parcelas pendentes)' WHERE codigo = 'financeiro';

COMMIT;
