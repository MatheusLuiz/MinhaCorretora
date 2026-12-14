-- Modelo de comissão da AXA configurado (usuário, 02/12/2026: "só do pdf mesmo"; pasta "14 - Axa\comissoes"). O portal
-- exporta "Minhas comissões" em .xlsx e .pdf com o mesmo conteúdo; o PDF traz também a parcela, e é ele que se envia.
-- Leitor: services/extratos-comissao/axa.ts (lerAxa).
UPDATE app.importacao_modelo m
   SET coluna_chave = 'apolice', coluna_data = 'data_pagamento',
       descricao = 'Extrato "Minhas comissões" do portal da AXA: envie o PDF (o .xlsx do mesmo extrato não traz a parcela).'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Axa Seguros';

