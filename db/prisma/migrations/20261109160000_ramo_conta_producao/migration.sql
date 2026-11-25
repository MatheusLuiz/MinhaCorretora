-- Ramos que NÃO contam na produção (usuário, 09/11/2026): cartões (C6, Porto...)
-- não entram na contagem de apólices/produção. Configurações > Ramos > "Conta na produção".
BEGIN;
ALTER TABLE app.ramo ADD COLUMN conta_producao boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN app.ramo.conta_producao IS 'false = apólices deste ramo (ex.: cartões) ficam fora das contagens de produção e do dashboard';
UPDATE app.ramo SET conta_producao = false WHERE nome ILIKE 'cart_o%';
COMMIT;
