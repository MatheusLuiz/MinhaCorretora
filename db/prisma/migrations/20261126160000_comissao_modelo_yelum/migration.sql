-- Modelo de comissão da YELUM configurado (usuário, 26/11/2026: pasta "11 - Yelum\comissoes"). O portal baixa um CSV por
-- DEMONSTRATIVO ("DetalheDemonstrativo_<n>.csv"); o leitor é lib/importacao-comissao.ts (lerYelum). O
-- "Demonstrativo de Comissão.xlsx" é só a lista dos demonstrativos, sem apólice.
UPDATE app.importacao_modelo m
   SET coluna_chave = 'Nr. Demonstrativo', coluna_data = 'Data de Pagto',
       descricao = 'Detalhe de cada demonstrativo do portal da Yelum ("DetalheDemonstrativo_<n>.csv", um por demonstrativo; envie o mês inteiro de uma vez, até 100 arquivos). Aliro e Indiana vêm junto. O "Demonstrativo de Comissão.xlsx" é só a lista e não serve.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Yelum';

-- ALIRO e INDIANA vêm no demonstrativo da Yelum (marcas ALIRO / INDIANA): entram como um só (igual ao grupo Porto).
UPDATE app.seguradora
   SET comissao_por_id = (SELECT id FROM app.seguradora WHERE nome = 'Yelum')
 WHERE nome IN ('Aliro', 'Indiana');
