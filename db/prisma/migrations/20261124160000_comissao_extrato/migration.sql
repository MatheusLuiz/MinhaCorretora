-- Comissão recebida pelo EXTRATO DA SEGURADORA (usuário, 24/11/2026: extrato Sancor jan–nov/2026, "importe").
-- O Prestamista da Sancor não foi baixado no Quiver em 2026 (R$ 5 mi pagos, R$ 0 no sistema): o extrato
-- da seguradora passa a ser a fonte da comissão recebida dela no período que ele cobre.
--   origem 'extrato'      = linha do extrato da seguradora (app.comissao_arquivo importado)
--   arquivo_id            = de qual arquivo veio
--   valor                 = comissão BRUTA (igual ao Quiver); valor_liquido = depois de IRRF/ISS
--   comissao_arquivo.periodo_de/periodo_ate = datas de pagamento cobertas pelo arquivo
-- No período coberto, as baixas/ocorrências do Quiver da mesma seguradora (e das que vêm no extrato dela,
-- comissao_por_id) saem: senão a mesma comissão contaria duas vezes. A recarga do Quiver chama a mesma função.
BEGIN;

ALTER TABLE app.comissao_recebida DROP CONSTRAINT comissao_recebida_origem_ck;
ALTER TABLE app.comissao_recebida ADD CONSTRAINT comissao_recebida_origem_ck
  CHECK (origem = ANY (ARRAY['baixa'::text, 'ocorrencia'::text, 'extrato'::text]));

ALTER TABLE app.comissao_recebida ADD COLUMN arquivo_id INTEGER;
ALTER TABLE app.comissao_recebida ADD COLUMN valor_liquido NUMERIC(14,2);
ALTER TABLE app.comissao_recebida ADD CONSTRAINT comissao_recebida_arquivo_fk
  FOREIGN KEY (arquivo_id) REFERENCES app.comissao_arquivo(id) ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE app.comissao_recebida ADD CONSTRAINT comissao_recebida_extrato_ck
  CHECK ((origem = 'extrato') = (arquivo_id IS NOT NULL));
CREATE INDEX comissao_recebida_arquivo_ix ON app.comissao_recebida (arquivo_id);
COMMENT ON COLUMN app.comissao_recebida.arquivo_id IS 'Arquivo do extrato da seguradora (origem = extrato)';
COMMENT ON COLUMN app.comissao_recebida.valor_liquido IS 'Comissão líquida (após IRRF/ISS) quando o extrato da seguradora informa';

ALTER TABLE app.comissao_arquivo ADD COLUMN periodo_de DATE;
ALTER TABLE app.comissao_arquivo ADD COLUMN periodo_ate DATE;
ALTER TABLE app.comissao_arquivo ADD CONSTRAINT comissao_arquivo_periodo_ck
  CHECK ((periodo_de IS NULL) = (periodo_ate IS NULL) AND periodo_de <= periodo_ate);
COMMENT ON COLUMN app.comissao_arquivo.periodo_de IS 'Primeira data de pagamento do arquivo importado';
COMMENT ON COLUMN app.comissao_arquivo.periodo_ate IS 'Última data de pagamento do arquivo importado';

-- Tira as baixas/ocorrências do Quiver que um extrato importado já cobre. Devolve quantas saíram.
CREATE OR REPLACE FUNCTION app.fn_comissao_remover_cobertas_por_extrato() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  DELETE FROM app.comissao_recebida c
   USING (SELECT DISTINCT upper(s.nome::text) AS seguradora, a.periodo_de, a.periodo_ate
            FROM app.comissao_arquivo a
            JOIN app.seguradora s ON s.id = a.seguradora_id OR s.comissao_por_id = a.seguradora_id
           WHERE a.situacao = 'importado' AND a.periodo_de IS NOT NULL) x
   WHERE c.origem IN ('baixa', 'ocorrencia')
     AND upper(c.seguradora) = x.seguradora
     AND c.data_recebimento BETWEEN x.periodo_de AND x.periodo_ate;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- O modelo de comissão da Sancor fica configurado (cabeçalho do extrato do portal).
UPDATE app.importacao_modelo m
   SET coluna_chave = 'Data de Pagamento', coluna_data = 'Data de Pagamento',
       descricao = 'Extrato de comissões do portal da Sancor (.xlsx, aba Commissions). Valor = Valor Bruto; IRRF/ISS ficam no líquido.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Sancor';

COMMIT;
