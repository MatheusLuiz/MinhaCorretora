-- Origem do cliente SEM loja (usuário, 10/11/2026): a origem é só "de onde veio" (ex.: Teleport).
-- Se foi Teleport - Loja ou Teleport - Escritório, e qual loja, vem da APÓLICE (grupo de produção
-- calculado e produtor de loja → loja). Guardar a loja no cliente duplicava essa informação.
-- Remove pessoa.origem_loja_id e grupo_producao.origem_pede_loja (criados hoje, vazios).
BEGIN;

CREATE OR REPLACE FUNCTION app.apolice_origem_cliente()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.pessoa p
     SET origem_id = NEW.grupo_producao_id
   WHERE p.id = NEW.pessoa_id AND p.origem_id IS NULL
     AND EXISTS (SELECT 1 FROM app.grupo_producao g WHERE g.id = NEW.grupo_producao_id AND g.uso_origem);
  RETURN NULL;
END;
$$;

ALTER TABLE "app"."pessoa" DROP CONSTRAINT pessoa_origem_loja_ck;
ALTER TABLE "app"."pessoa" DROP COLUMN "origem_loja_id";
ALTER TABLE "app"."grupo_producao" DROP COLUMN "origem_pede_loja";

COMMIT;
