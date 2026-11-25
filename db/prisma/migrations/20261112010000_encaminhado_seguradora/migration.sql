-- "EMISSÃO QUIVER" = clientes que fecharam direto na seguradora e ela encaminhou para a corretora
-- (usuário, 11/11/2026). Grupo de produção próprio "Encaminhado pela Seguradora", ligado a um canal
-- de mesmo nome (o grupo da apólice sai do canal: app.fn_grupo_producao). Conta na produção.

INSERT INTO app.grupo_producao (nome, observacao, uso_origem, uso_producao)
SELECT 'Encaminhado pela Seguradora',
       'Cliente que fechou direto na seguradora e ela encaminhou para a corretora ("EMISSÃO QUIVER" no Quiver).',
       false, true
WHERE NOT EXISTS (SELECT 1 FROM app.grupo_producao WHERE nome = 'Encaminhado pela Seguradora');

INSERT INTO app.canal_venda (nome, descricao, grupo_producao_id)
SELECT 'Encaminhado pela Seguradora',
       'Cliente que fechou direto na seguradora e ela encaminhou para a corretora ("EMISSÃO QUIVER" no Quiver).',
       (SELECT id FROM app.grupo_producao WHERE nome = 'Encaminhado pela Seguradora')
WHERE NOT EXISTS (SELECT 1 FROM app.canal_venda WHERE nome = 'Encaminhado pela Seguradora');

-- Apólices do "EMISSÃO QUIVER" sem produtor: o trigger recalcula o grupo pelo canal.
UPDATE app.apolice a
SET canal_venda_id = (SELECT id FROM app.canal_venda WHERE nome = 'Encaminhado pela Seguradora')
WHERE a.funcionario_id IS NULL AND a.produtor_loja_id IS NULL AND a.canal_venda_id IS NULL
  AND (a.corretor_origem ILIKE 'emiss_o quiver%' OR a.grupo_producao_origem ILIKE 'emiss_o quiver%');
