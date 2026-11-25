-- "Encaminhado pela Seguradora" é PRODUTOR, não grupo de produção (usuário, 11/11/2026: "o encaminhado
-- pela seguradora entra como um produtor"). Desfaz o grupo/canal da migration 43 (desativa, não apaga):
-- funcionário "Encaminhado pela Seguradora"; as apólices do canal ficam sem canal (o trigger recalcula
-- o grupo: Escritório) e, sem funcionário, ganham esse produtor.

INSERT INTO app.funcionario (nome, cargo, observacao, ativo)
SELECT 'Encaminhado pela Seguradora', 'Produtor',
       'Cliente que fechou direto na seguradora e ela encaminhou para a corretora ("EMISSÃO QUIVER" no Quiver; não é pessoa).', true
WHERE NOT EXISTS (SELECT 1 FROM app.funcionario WHERE nome ILIKE 'encaminhado pela seguradora');

UPDATE app.apolice a
SET funcionario_id = COALESCE(a.funcionario_id, CASE WHEN a.produtor_loja_id IS NULL THEN (SELECT id FROM app.funcionario WHERE nome ILIKE 'encaminhado pela seguradora') END),
    canal_venda_id = NULL
WHERE a.canal_venda_id IN (SELECT id FROM app.canal_venda WHERE nome ILIKE 'encaminhado pela seguradora');

UPDATE app.cotacao c SET canal_venda_id = NULL
WHERE c.canal_venda_id IN (SELECT id FROM app.canal_venda WHERE nome ILIKE 'encaminhado pela seguradora');

UPDATE app.canal_venda SET ativo = false WHERE nome ILIKE 'encaminhado pela seguradora';
UPDATE app.grupo_producao SET ativo = false WHERE nome ILIKE 'encaminhado pela seguradora';
