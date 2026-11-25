-- Detalhe da origem do cliente (usuário, 10/11/2026):
--   origem Teleport -> de qual LOJA o cliente veio (app.loja)
--   origem Credi    -> de qual PA o cliente veio (unidade do canal Credi, app.unidade_venda:
--                      a mesma lista que a apólice da Credi usa para o local)
-- Cada item de origem diz o detalhe que pede (grupo_producao.origem_detalhe).
BEGIN;

-- 1) O item de origem diz qual detalhe pede
ALTER TABLE "app"."grupo_producao" ADD COLUMN "origem_detalhe" VARCHAR(10);
ALTER TABLE "app"."grupo_producao" ADD COLUMN "origem_canal_venda_id" INTEGER;
ALTER TABLE "app"."grupo_producao" ADD CONSTRAINT "grupo_producao_origem_canal_fk" FOREIGN KEY ("origem_canal_venda_id") REFERENCES "app"."canal_venda"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."grupo_producao" ADD CONSTRAINT grupo_producao_origem_detalhe_ck CHECK (origem_detalhe IS NULL OR origem_detalhe IN ('loja', 'unidade'));
ALTER TABLE "app"."grupo_producao" ADD CONSTRAINT grupo_producao_origem_canal_ck CHECK ((coalesce(origem_detalhe, '') = 'unidade') = (origem_canal_venda_id IS NOT NULL));
COMMENT ON COLUMN app.grupo_producao.origem_detalhe IS 'Como origem do cliente, pede: loja (de qual loja veio) ou unidade (de qual unidade do canal origem_canal_venda_id, ex.: PA da Credi). NULL = nada';
COMMENT ON COLUMN app.grupo_producao.origem_canal_venda_id IS 'Canal cujas unidades são o detalhe da origem (ex.: Credi -> PAs)';

UPDATE app.grupo_producao SET origem_detalhe = 'loja' WHERE codigo = 'TELEPORT_LOJA' OR (codigo IS NULL AND nome = 'Teleport');
UPDATE app.grupo_producao SET origem_detalhe = 'unidade', origem_canal_venda_id = (SELECT id FROM app.canal_venda WHERE nome = 'Credi')
WHERE codigo = 'CREDI' AND EXISTS (SELECT 1 FROM app.canal_venda WHERE nome = 'Credi');

-- 2) Cliente: a loja ou a unidade (PA) de onde veio
ALTER TABLE "app"."pessoa" ADD COLUMN "origem_loja_id" INTEGER;
ALTER TABLE "app"."pessoa" ADD COLUMN "origem_unidade_venda_id" INTEGER;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT "pessoa_origem_loja_fk" FOREIGN KEY ("origem_loja_id") REFERENCES "app"."loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT "pessoa_origem_unidade_fk" FOREIGN KEY ("origem_unidade_venda_id") REFERENCES "app"."unidade_venda"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT pessoa_origem_detalhe_ck CHECK (num_nonnulls(origem_loja_id, origem_unidade_venda_id) = 0 OR (origem_id IS NOT NULL AND num_nonnulls(origem_loja_id, origem_unidade_venda_id) = 1));
CREATE INDEX "pessoa_origem_loja_ix" ON "app"."pessoa"("origem_loja_id");
CREATE INDEX "pessoa_origem_unidade_ix" ON "app"."pessoa"("origem_unidade_venda_id");
COMMENT ON COLUMN app.pessoa.origem_loja_id IS 'Loja de onde o cliente veio (origem que pede loja, ex.: Teleport)';
COMMENT ON COLUMN app.pessoa.origem_unidade_venda_id IS 'Unidade de onde o cliente veio (origem que pede unidade, ex.: PA da Credi)';

-- 3) Validação: o detalhe tem que ser o que a origem pede
CREATE OR REPLACE FUNCTION app.valida_uso_grupo_producao()
RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  g app.grupo_producao%ROWTYPE;
BEGIN
  -- IFs aninhados: o PL/pgSQL não garante curto-circuito no AND, e cada tabela só tem o seu campo.
  IF TG_TABLE_NAME = 'pessoa' THEN
    IF NEW.origem_id IS NOT NULL THEN
      SELECT * INTO g FROM app.grupo_producao WHERE id = NEW.origem_id;
      IF NOT g.uso_origem THEN
        RAISE EXCEPTION 'Esta opção não é de origem do cliente.' USING ERRCODE = '23514';
      END IF;
      IF NEW.origem_loja_id IS NOT NULL AND g.origem_detalhe IS DISTINCT FROM 'loja' THEN
        RAISE EXCEPTION 'A origem "%" não pede loja.', g.nome USING ERRCODE = '23514';
      END IF;
      IF NEW.origem_unidade_venda_id IS NOT NULL THEN
        IF g.origem_detalhe IS DISTINCT FROM 'unidade'
           OR NOT EXISTS (SELECT 1 FROM app.unidade_venda u WHERE u.id = NEW.origem_unidade_venda_id AND u.canal_venda_id = g.origem_canal_venda_id) THEN
          RAISE EXCEPTION 'A unidade não é do canal que a origem "%" pede.', g.nome USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'canal_venda' THEN
    IF NEW.grupo_producao_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM app.grupo_producao x WHERE x.id = NEW.grupo_producao_id AND x.uso_producao) THEN
      RAISE EXCEPTION 'Esta opção não é grupo de produção.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER trg_valida_origem ON app.pessoa;
CREATE TRIGGER trg_valida_origem BEFORE INSERT OR UPDATE OF origem_id, origem_loja_id, origem_unidade_venda_id ON app.pessoa
  FOR EACH ROW EXECUTE FUNCTION app.valida_uso_grupo_producao();

-- 4) Cliente sem origem: a 1ª apólice preenche a origem e, se der, o detalhe
CREATE OR REPLACE FUNCTION app.apolice_origem_cliente()
RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  g app.grupo_producao%ROWTYPE;
BEGIN
  SELECT * INTO g FROM app.grupo_producao WHERE id = NEW.grupo_producao_id AND uso_origem;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  UPDATE app.pessoa p
     SET origem_id = g.id,
         origem_loja_id = CASE WHEN g.origem_detalhe = 'loja'
                               THEN (SELECT pl.loja_id FROM app.produtor_loja pl WHERE pl.id = NEW.produtor_loja_id) END,
         origem_unidade_venda_id = CASE WHEN g.origem_detalhe = 'unidade' AND NEW.canal_venda_id = g.origem_canal_venda_id
                                        THEN NEW.unidade_venda_id END
   WHERE p.id = NEW.pessoa_id AND p.origem_id IS NULL;
  RETURN NULL;
END;
$$;

COMMIT;
