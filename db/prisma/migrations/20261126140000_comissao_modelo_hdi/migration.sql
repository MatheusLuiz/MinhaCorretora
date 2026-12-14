-- Modelo de comissão da HDI configurado (usuário, 26/11/2026: "importe da HDI", pasta "10 - HDI\Comissoes").
-- CSV do portal, um por mês ("C100154245comissao_<n>.csv"). O leitor é lib/importacao-comissao.ts (lerHdi).
-- O "%" da HDI é da PARCELA (comissão adiantada), não a taxa: a prevista da HDI é a soma recebida por apólice.
UPDATE app.importacao_modelo m
   SET coluna_chave = 'Tipo Cms.', coluna_data = 'Data',
       descricao = 'Extrato de comissão do portal da HDI em CSV (um arquivo por mês; pode enviar vários de uma vez). O "%" do arquivo é a parte da parcela paga como comissão adiantada, não a taxa.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'HDI';
