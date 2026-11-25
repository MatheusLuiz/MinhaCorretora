-- Carteira padrão (usuário, 09/11/2026): o "Novo cliente" já vem com a carteira
-- do escritório (Corretora) escolhida. Só uma carteira pode ser a padrão.
BEGIN;
ALTER TABLE app.carteira_cliente ADD COLUMN padrao boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN app.carteira_cliente.padrao IS 'Carteira que já vem escolhida no cadastro de cliente novo (só uma)';
CREATE UNIQUE INDEX carteira_cliente_padrao_uk ON app.carteira_cliente (padrao) WHERE padrao;
UPDATE app.carteira_cliente SET padrao = true WHERE nome = 'Corretora';
COMMIT;
