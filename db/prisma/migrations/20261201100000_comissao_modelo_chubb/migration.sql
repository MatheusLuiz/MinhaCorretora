-- Modelo de comissão da CHUBB configurado (usuário, 01/12/2026: pasta "13 - Chubb\Comissoes"). O portal gera, por extrato
-- diário, .pdf + .csv + .txt; só o .TXT (largura fixa) serve — o .csv junta as coberturas da apólice e soma os %.
-- Leitor: lib/importacao-comissao.ts (lerChubb).
UPDATE app.importacao_modelo m
   SET coluna_chave = 'apolice', coluna_data = 'data_pagamento',
       descricao = 'Extrato de comissão diário do portal da Chubb: envie só os arquivos .TXT (EXTRATO_COMISSAO_DIARIO-dd-mm.txt). O .csv e o .pdf do mesmo extrato não servem.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Chubb';