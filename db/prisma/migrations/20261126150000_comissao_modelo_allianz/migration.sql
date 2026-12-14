-- Modelo de comissão da ALLIANZ configurado (usuário, 26/11/2026: "consegui da allianz", pasta "9 - Allianz\comissoes").
-- "comissoes-pagas.pdf" do portal: o PDF traz os dados em XML, com cada parcela sob o seu DIA DE PAGAMENTO.
-- O leitor é lib/importacao-comissao.ts (lerAllianz). O .xlsx de mesmo nome não tem o dia de pagamento de cada parcela.
UPDATE app.importacao_modelo m
   SET coluna_chave = 'APÓLICE SUSEP', coluna_data = 'DATA MOVIMENTO',
       descricao = 'Comissões pagas do portal da Allianz em PDF ("comissoes-pagas.pdf", o período inteiro num arquivo). Use o PDF, não o .xlsx: só o PDF diz em que dia cada parcela foi paga.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Allianz';
