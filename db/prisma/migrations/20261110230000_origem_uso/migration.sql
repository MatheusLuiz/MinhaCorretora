-- Lista única "Origens / grupos de produção" com o USO de cada item (usuário, 10/11/2026):
--   uso_origem   = aparece como ORIGEM do cliente (de onde veio)
--   uso_producao = é GRUPO DE PRODUÇÃO da apólice (só os 4 da regra, que têm código)
-- Itens novos (ex.: Indicação, Site) são só de origem. Os 4 da regra não se excluem.
BEGIN;

ALTER TABLE "app"."grupo_producao" ALTER COLUMN "codigo" DROP NOT NULL;
UPDATE app.grupo_producao SET codigo = NULL WHERE codigo LIKE 'OUTRO\_%';
ALTER TABLE "app"."grupo_producao" ADD COLUMN "uso_origem" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "app"."grupo_producao" ADD COLUMN "uso_producao" BOOLEAN NOT NULL DEFAULT false;
UPDATE app.grupo_producao SET uso_producao = true WHERE codigo IS NOT NULL;
ALTER TABLE "app"."grupo_producao" ADD CONSTRAINT grupo_producao_uso_ck CHECK (uso_origem OR uso_producao);
-- Grupo de produção é calculado pela regra: só os itens com código (os 4) são grupo de produção, e eles sempre são.
ALTER TABLE "app"."grupo_producao" ADD CONSTRAINT grupo_producao_uso_producao_ck CHECK (uso_producao = (codigo IS NOT NULL));
COMMENT ON COLUMN app.grupo_producao.uso_origem IS 'Aparece como origem do cliente (pessoa.origem_id)';
COMMENT ON COLUMN app.grupo_producao.uso_producao IS 'É grupo de produção da apólice (calculado pela regra; só os itens com código)';
COMMENT ON COLUMN app.grupo_producao.codigo IS 'Só nos 4 grupos de produção da regra (ESCRITORIO, TELEPORT_LOJA, TELEPORT_ESCRITORIO, CREDI). Item só de origem não tem código';

-- Os 4 da regra não se excluem nem mudam de código
CREATE FUNCTION app.grupo_producao_protege()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.codigo IS NOT NULL THEN
    RAISE EXCEPTION 'O grupo de produção "%" é da regra do sistema e não pode ser excluído (pode renomear ou desabilitar).', OLD.nome USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.codigo IS DISTINCT FROM OLD.codigo THEN
    RAISE EXCEPTION 'O código do grupo de produção não pode ser alterado.' USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER trg_protege BEFORE UPDATE OR DELETE ON app.grupo_producao FOR EACH ROW EXECUTE FUNCTION app.grupo_producao_protege();

-- Origem do cliente tem que ser item de origem; "Conta no grupo" do canal tem que ser grupo de produção
CREATE FUNCTION app.valida_uso_grupo_producao()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- IFs aninhados: o PL/pgSQL não garante curto-circuito no AND, e cada tabela só tem o seu campo.
  IF TG_TABLE_NAME = 'pessoa' THEN
    IF NEW.origem_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM app.grupo_producao g WHERE g.id = NEW.origem_id AND g.uso_origem) THEN
      RAISE EXCEPTION 'Esta opção não é de origem do cliente.' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'canal_venda' THEN
    IF NEW.grupo_producao_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM app.grupo_producao g WHERE g.id = NEW.grupo_producao_id AND g.uso_producao) THEN
      RAISE EXCEPTION 'Esta opção não é grupo de produção.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_valida_origem BEFORE INSERT OR UPDATE OF origem_id ON app.pessoa FOR EACH ROW EXECUTE FUNCTION app.valida_uso_grupo_producao();
CREATE TRIGGER trg_valida_grupo BEFORE INSERT OR UPDATE OF grupo_producao_id ON app.canal_venda FOR EACH ROW EXECUTE FUNCTION app.valida_uso_grupo_producao();

-- A 1ª apólice só preenche a origem se o grupo calculado também for de origem
CREATE OR REPLACE FUNCTION app.apolice_origem_cliente()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.pessoa p
     SET origem_id = NEW.grupo_producao_id,
         origem_loja_id = (SELECT pl.loja_id FROM app.produtor_loja pl WHERE pl.id = NEW.produtor_loja_id)
   WHERE p.id = NEW.pessoa_id AND p.origem_id IS NULL
     AND EXISTS (SELECT 1 FROM app.grupo_producao g WHERE g.id = NEW.grupo_producao_id AND g.uso_origem);
  RETURN NULL;
END;
$$;

-- A tela volta a incluir/excluir (itens novos = só de origem; os 4 da regra são protegidos pelo trigger)
UPDATE acesso.perfil_tela_permissao ptp SET pode_incluir = true, pode_excluir = true
FROM acesso.tela t, acesso.perfil p
WHERE t.id = ptp.tela_id AND p.id = ptp.perfil_id AND t.codigo = 'grupo_producao' AND p.nome = 'Administrador';

COMMIT;
