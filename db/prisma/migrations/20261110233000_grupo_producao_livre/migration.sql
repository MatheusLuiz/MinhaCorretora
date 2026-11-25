-- Grupos de produção além dos 4 da regra (usuário, 10/11/2026: ex.: "Porto Atendimento", só grupo
-- de produção). A apólice cai num grupo novo pelo CANAL ("Conta no grupo"); os 4 da regra continuam
-- sendo grupo de produção sempre (a regra usa eles quando o canal não tem grupo).
-- E a origem que pede a loja passa a ser marcação do item (antes era fixo em Teleport - Loja).
BEGIN;

ALTER TABLE "app"."grupo_producao" DROP CONSTRAINT grupo_producao_uso_producao_ck;
ALTER TABLE "app"."grupo_producao" ADD CONSTRAINT grupo_producao_regra_ck CHECK (codigo IS NULL OR uso_producao);
COMMENT ON COLUMN app.grupo_producao.uso_producao IS 'É grupo de produção da apólice. Os 4 da regra (com código) sempre; os outros recebem apólice pelo canal (canal_venda.grupo_producao_id)';

ALTER TABLE "app"."grupo_producao" ADD COLUMN "origem_pede_loja" BOOLEAN NOT NULL DEFAULT false;
UPDATE app.grupo_producao SET origem_pede_loja = true WHERE codigo = 'TELEPORT_LOJA';
COMMENT ON COLUMN app.grupo_producao.origem_pede_loja IS 'Como origem do cliente, pede a loja que trouxe o cliente (pessoa.origem_loja_id)';

COMMIT;
