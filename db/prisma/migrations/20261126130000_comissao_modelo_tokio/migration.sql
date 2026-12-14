-- Modelo de comissão da TOKIO MARINE configurado (usuário, 26/11/2026: "achei um arquivo dentro da extração da
-- tokio em pdf que traz todos esses dados"): "Extrato do Corretor.pdf" do portal, com todos os extratos do período.
-- O leitor é lib/importacao-comissao.ts (lerTokio); aqui só a chave/data que a tela usa para dizer "configurado".
UPDATE app.importacao_modelo m
   SET coluna_chave = 'Extrato nº', coluna_data = 'Data de Crédito',
       descricao = 'Extrato do Corretor do portal da Tokio Marine, em PDF (todos os extratos do período num arquivo só, uma linha por parcela). O "Extrato Comissão.xlsx" é só o resumo por dia e não serve.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Tokio Marine';
