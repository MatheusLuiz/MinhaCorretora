-- Modelo de comissão da Ezze configurado (usuário, 10/12/2026). O portal dá um PDF por pagamento ("recibo-<n>.pdf",
-- Demonstrativo de Corretagem). Leitor: services/extratos-comissao/ezze.ts (lerEzze).
UPDATE app.importacao_modelo m
   SET coluna_chave = 'Apólice', coluna_data = 'Pagamento',
       descricao = 'Demonstrativo de Corretagem do portal da Ezze em PDF (um recibo por pagamento; pode enviar vários de uma vez). A comissão adiantada das parcelas futuras entra na data do pagamento do recibo.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Ezze';
