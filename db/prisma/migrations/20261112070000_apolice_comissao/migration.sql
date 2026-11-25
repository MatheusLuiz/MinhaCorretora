-- Comissão da corretora na apólice (usuário, 12/11/2026: dashboard Comparativo — "comissão por mês").
-- Vem da coluna "Comissão" do relatório de produção do Quiver (RptAnaliseProducao); as apólices que
-- já estão no banco são preenchidas pelo script backend/scripts/preencher-comissao.ts.
ALTER TABLE app.apolice ADD COLUMN comissao DECIMAL(14,2);

COMMENT ON COLUMN app.apolice.comissao IS 'Comissão da corretora (coluna "Comissão" do RptAnaliseProducao do Quiver).';
