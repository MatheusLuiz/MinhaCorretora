-- Modelo de comissão da Mapfre configurado (usuário, 09/12/2026). O portal baixa um .xlsx consolidado do período
-- ("ExtratoComissoes_Consolidado_<data>.xlsx"), uma linha por parcela, vários extratos no mesmo arquivo.
-- Leitor: services/extratos-comissao/mapfre.ts (lerMapfre).
UPDATE app.importacao_modelo m
   SET coluna_chave = 'apolice', coluna_data = 'data_pagamento',
       descricao = 'Extrato de comissões consolidado do portal da Mapfre: envie o .xlsx (um por período; seguros e previdência no mesmo arquivo).'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Mapfre';
