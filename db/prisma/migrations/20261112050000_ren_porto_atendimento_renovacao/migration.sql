-- Grupos do Quiver "…/REN.PORTO ATENDIMENTO" e "…/REN.PORTO ATENDIMENTO/TELEPORT" também são SEMPRE
-- renovação (usuário, 11/11/2026, complemento da migration 46). O grupo de produção não muda
-- (os "/TELEPORT" seguem em Teleport - Escritório). Outros grupos com "REN." não entram.
-- Idempotente: só mexe no que ainda não é renovação.

UPDATE app.apolice a
SET tipo_seguro_id = (SELECT id FROM app.tipo_seguro WHERE exige_apolice_anterior AND nome ILIKE 'renova%')
WHERE a.grupo_producao_origem ILIKE '%REN.PORTO ATENDIMENTO%'
  AND a.tipo_seguro_id <> (SELECT id FROM app.tipo_seguro WHERE exige_apolice_anterior AND nome ILIKE 'renova%');
