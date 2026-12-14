-- Modelo de comissão da Centauro configurado (usuário, 10/12/2026). CSV "Comissões pagas" do portal; a comissão entra
-- pela data de quitação (o arquivo não traz a data do pagamento). Leitor: services/extratos-comissao/centauro.ts.
UPDATE app.importacao_modelo m
   SET coluna_chave = 'Apolice', coluna_data = 'Data_Quitacao',
       descricao = 'Relatório de comissões pagas do portal da Centauro (CSV). Uma linha por cobertura; entra pela data de quitação da parcela (o arquivo não traz a data do pagamento à corretora).'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Centauro';
