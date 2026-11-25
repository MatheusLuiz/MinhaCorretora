-- Grupo do Quiver "PORTO ATENDIMENTO" (só ele, não os "…/REN.PORTO ATENDIMENTO…") é SEMPRE
-- renovação, nunca seguro novo (usuário, 11/11/2026: "tudo que é porto atendimento (apenas porto
-- atendimento) entra como renovação. nunca como seguro novo"). O importador faz o mesmo nas próximas cargas.
-- Idempotente: só mexe no que ainda não é renovação.

UPDATE app.apolice a
SET tipo_seguro_id = (SELECT id FROM app.tipo_seguro WHERE exige_apolice_anterior AND nome ILIKE 'renova%')
WHERE a.grupo_producao_origem = 'PORTO ATENDIMENTO'
  AND a.tipo_seguro_id <> (SELECT id FROM app.tipo_seguro WHERE exige_apolice_anterior AND nome ILIKE 'renova%');
