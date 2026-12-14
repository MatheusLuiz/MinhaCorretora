-- Proposta que SUMIU do relatório do Quiver (usuário, 08/12/2026): refeita com código novo ou excluída no Quiver.
-- A importação do relatório do mês (enviado, cobrindo o mês todo) marca as do Quiver daquele mês que não vieram;
-- se o código voltar num relatório, desmarca. Marcada = não conta em nenhum número (como a do extrato); nada é apagado.
ALTER TABLE app.apolice ADD COLUMN excluida_quiver_em timestamptz;
COMMENT ON COLUMN app.apolice.excluida_quiver_em IS 'Quando sumiu do relatório do Quiver (refeita com código novo ou excluída lá); não conta na produção.';
