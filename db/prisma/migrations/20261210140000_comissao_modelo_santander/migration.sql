-- Modelo de comissão da Santander Auto configurado (usuário, 10/12/2026). O portal é o mesmo da HDI: um CSV por mês
-- ("C100154245comissao_<n>.csv"). Leitor: services/extratos-comissao/hdi.ts (lerSantander).
UPDATE app.importacao_modelo m
   SET coluna_chave = 'Tipo Cms.', coluna_data = 'Data',
       descricao = 'Extrato de comissão do portal da Santander Auto em CSV (um arquivo por mês; pode enviar vários de uma vez). O "%" do arquivo é a parte da parcela paga como comissão adiantada, não a taxa.'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Santander Auto';

-- "Adicional" da Santander Auto é bônus (usuário, 10/12/2026: R$ 813,87 em set/2026, sem cliente nem apólice).
INSERT INTO app.comissao_tipo_bonus (seguradora_id, tipo_parcela)
SELECT id, 'Adicional' FROM app.seguradora WHERE nome = 'Santander Auto';
