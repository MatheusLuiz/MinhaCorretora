-- Porto Atendimento é PRODUTOR, não grupo de produção nem canal (usuário, 11/11/2026:
-- "porto atendimento na verdade entra como produtor").
-- 1) funcionário "Porto Atendimento" (produtor das apólices emitidas pelo atendimento da Porto);
-- 2) apólices do canal Porto Atendimento: sem canal (o trigger recalcula o grupo: Escritório, ou
--    Teleport - Escritório se via Teleport) e, sem funcionário, produtor = Porto Atendimento;
-- 3) canal e grupo "Porto Atendimento" desativados (ocultar, não apagar).

INSERT INTO app.funcionario (nome, cargo, observacao, ativo)
SELECT 'Porto Atendimento', 'Produtor', 'Apólices emitidas pelo atendimento da Porto (não é pessoa).', true
WHERE NOT EXISTS (SELECT 1 FROM app.funcionario WHERE nome ILIKE 'porto atendimento');

WITH canal AS (
  SELECT c.id FROM app.canal_venda c JOIN app.grupo_producao g ON g.id = c.grupo_producao_id
  WHERE g.nome ILIKE 'porto atendimento'
)
UPDATE app.apolice a
SET funcionario_id = COALESCE(a.funcionario_id, CASE WHEN a.produtor_loja_id IS NULL THEN (SELECT id FROM app.funcionario WHERE nome ILIKE 'porto atendimento') END),
    canal_venda_id = NULL
WHERE a.canal_venda_id IN (SELECT id FROM canal);

UPDATE app.cotacao c SET canal_venda_id = NULL
WHERE c.canal_venda_id IN (SELECT cv.id FROM app.canal_venda cv JOIN app.grupo_producao g ON g.id = cv.grupo_producao_id WHERE g.nome ILIKE 'porto atendimento');

UPDATE app.canal_venda SET ativo = false
WHERE grupo_producao_id IN (SELECT id FROM app.grupo_producao WHERE nome ILIKE 'porto atendimento');

UPDATE app.grupo_producao SET ativo = false
WHERE nome ILIKE 'porto atendimento';

