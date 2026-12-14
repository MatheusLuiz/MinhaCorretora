-- Modelo de comissão da Zurich configurado (usuário, 03/12/2026; pasta "15 - Zurich\Comissoes\2026\<mês>"). A tela do
-- portal mostra só o resumo do extrato; o detalhe por apólice sai em .txt de layout fixo ("_00000.txt"), um por
-- pagamento. Leitor: services/extratos-comissao/zurich.ts (lerZurich).
UPDATE app.importacao_modelo m
   SET coluna_chave = 'apolice', coluna_data = 'data_pagamento',
       descricao = 'Detalhamento do extrato de comissão do portal da Zurich: envie os arquivos .txt (um por pagamento; o resumo da tela não traz as apólices).'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Zurich';
