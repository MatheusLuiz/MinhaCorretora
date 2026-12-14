-- Modelo de comissão da Bradesco configurado (usuário, 10/12/2026). Portal "Extrato massivo": .zip com um .xls, uma
-- aba por fatura (Auto, RE, Vida, Saúde). Leitor: services/extratos-comissao/bradesco.ts.
UPDATE app.importacao_modelo m
   SET coluna_chave = 'APÓLICE / SUBFATURA', coluna_data = 'Data da Fatura',
       descricao = 'Extrato massivo do portal da Bradesco (o .zip como o portal entrega, ou o .xls de dentro; pode enviar vários de uma vez). Traz as faturas de Auto, RE, Vida e Saúde; cada fatura entra na data dela.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Bradesco Seguros';

-- O extrato massivo da Bradesco Seguros paga também Vida e Prev e Saúde (como já paga a Auto/RE).
UPDATE app.seguradora SET comissao_por_id = (SELECT id FROM app.seguradora WHERE nome = 'Bradesco Seguros')
 WHERE nome IN ('Bradesco Vida e Prev', 'Bradesco Saúde e Den') AND comissao_por_id IS NULL;

-- "BONUS CESP" é bônus (sem apólice de origem certa).
INSERT INTO app.comissao_tipo_bonus (seguradora_id, tipo_parcela)
SELECT id, 'BONUS CESP' FROM app.seguradora WHERE nome = 'Bradesco Seguros';
