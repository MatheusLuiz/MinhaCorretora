-- Modelo de comissão da SUHAI configurado (usuário, 30/11/2026: pasta "12 - Suhai\comissoes"). O portal baixa um .xlsx por
-- PAGAMENTO ("Demonstrativo de Comissão", nome = número "6393164….xlsx"), com as apólices; o leitor é
-- lib/importacao-comissao.ts (lerSuhai). O relatório ID0040 (.xls) é só a lista dos recibos, sem apólice, e não serve.
UPDATE app.importacao_modelo m
   SET coluna_chave = 'cd_apolice', coluna_data = 'dt_pagto',
       descricao = 'Demonstrativo de Comissão do portal da Suhai (um .xlsx por pagamento, com as apólices; envie o mês inteiro de uma vez, até 100 arquivos). O relatório ID0040 (.xls) é só a lista dos recibos e não serve.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Suhai';