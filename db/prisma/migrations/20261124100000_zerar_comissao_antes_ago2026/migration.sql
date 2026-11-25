-- Zera a comissão de antes de agosto/2026 (usuário, 24/11/2026: "zerar ... de antes de agosto de 2026
-- para trás ... para ter uma nova métrica e acompanhamento a partir de agora"; escolheu "apagar de vez").
-- Só dados. Backups: db/backup/minhacorretora*_antes_zerar_comissao_ago2026_20261124_095638.dump
--   * apólices com início de vigência antes de 01/08/2026: comissão lançada, original do Quiver e correção
--   * comissão recebida (baixas e créditos sem baixa) com recebimento antes de 01/08/2026: apagada
-- O Comparativo também não estima comissão antes dessa data (INICIO_COMISSAO em dashboard-comparativo.ts).

UPDATE app.apolice
   SET comissao = NULL, comissao_quiver = NULL, comissao_correcao = NULL
 WHERE inicio_vigencia < DATE '2026-08-01'
   AND (comissao IS NOT NULL OR comissao_quiver IS NOT NULL OR comissao_correcao IS NOT NULL);

DELETE FROM app.comissao_recebida WHERE data_recebimento < DATE '2026-08-01';
