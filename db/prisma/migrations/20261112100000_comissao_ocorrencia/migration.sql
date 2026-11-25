-- Créditos de comissão recebidos que o Quiver NÃO conseguiu baixar (usuário, 12/11/2026: relatório
-- "ocorrências da baixa de comissão", RptRecComOcorrenciasDet). É dinheiro que entrou (Valor recebido,
-- Data do crédito), por isso entra no gráfico "Comissão recebida por mês" junto com as baixas.
-- Ficam de fora da carga as ocorrências que seriam contadas duas vezes: PARCELA JÁ BAIXADA e
-- BAIXA PARA DOCUMENTO COM COMISSÃO QUITADA. Carga: npm run importar:comissoes-ocorrencias.
BEGIN;

ALTER TABLE app.comissao_recebida
  ADD COLUMN origem TEXT NOT NULL DEFAULT 'baixa',
  ADD COLUMN ocorrencia TEXT,
  ADD CONSTRAINT comissao_recebida_origem_ck CHECK (origem IN ('baixa', 'ocorrencia'));

COMMENT ON COLUMN app.comissao_recebida.origem IS 'baixa = parcela baixada (RptComissaoReceb); ocorrencia = crédito recebido que o Quiver não baixou (RptRecComOcorrenciasDet)';
COMMENT ON COLUMN app.comissao_recebida.ocorrencia IS 'Ocorrência do Quiver (ex.: DOCUMENTO NÃO ENCONTRADO) quando origem = ocorrencia';

COMMIT;
