-- Sem duplicação de locais (usuário, 10/11/2026):
--   as "unidades de venda" do Teleport/Concessionária eram as LOJAS (que já existem em app.loja);
--   o único local que não é loja é o PA da Credi.
-- Então: unidade_venda sai; entra app.pa_credi. O canal diz o que pede: nada, loja ou PA.
-- Apólice, cotação e origem do cliente apontam para loja ou PA. (Tudo estava vazio.)
BEGIN;

-- 1) PAs da Credi
CREATE TABLE "app"."pa_credi" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pa_credi_pkey" PRIMARY KEY ("id"),
    CONSTRAINT pa_credi_nome_ck CHECK (btrim(nome::text) <> '')
);
CREATE UNIQUE INDEX "pa_credi_nome_uk" ON "app"."pa_credi"("nome");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.pa_credi FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.pa_credi');
COMMENT ON TABLE app.pa_credi IS 'Postos de atendimento (PA) da Credi: local da apólice/cotação do canal Credi e origem do cliente Credi';

-- 2) Canal: o que pede (nada, loja ou PA) no lugar de exige_unidade
ALTER TABLE "app"."canal_venda" ADD COLUMN "exige_local" VARCHAR(5);
ALTER TABLE "app"."canal_venda" ADD CONSTRAINT canal_venda_exige_local_ck CHECK (exige_local IS NULL OR exige_local IN ('loja', 'pa'));
UPDATE app.canal_venda SET exige_local = 'pa' WHERE nome = 'Credi';
UPDATE app.canal_venda SET exige_local = 'loja' WHERE exige_local IS NULL AND exige_unidade;
ALTER TABLE "app"."canal_venda" DROP COLUMN "exige_unidade";
COMMENT ON COLUMN app.canal_venda.exige_local IS 'A apólice/cotação deste canal precisa informar: loja (app.loja, ex.: Teleport/Concessionária) ou pa (app.pa_credi, ex.: Credi). NULL = nada';

-- 3) Apólice e cotação: loja ou PA no lugar da unidade
ALTER TABLE "app"."apolice" DROP CONSTRAINT "apolice_unidade_venda_fk";
ALTER TABLE "app"."apolice" DROP CONSTRAINT apolice_unidade_com_canal_ck;
ALTER TABLE "app"."apolice" DROP COLUMN "unidade_venda_id";
ALTER TABLE "app"."apolice" ADD COLUMN "loja_id" INTEGER;
ALTER TABLE "app"."apolice" ADD COLUMN "pa_credi_id" INTEGER;
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_loja_fk" FOREIGN KEY ("loja_id") REFERENCES "app"."loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_pa_credi_fk" FOREIGN KEY ("pa_credi_id") REFERENCES "app"."pa_credi"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."apolice" ADD CONSTRAINT apolice_local_ck CHECK (num_nonnulls(loja_id, pa_credi_id) = 0 OR (canal_venda_id IS NOT NULL AND num_nonnulls(loja_id, pa_credi_id) = 1));
CREATE INDEX "apolice_loja_ix" ON "app"."apolice"("loja_id");
CREATE INDEX "apolice_pa_credi_ix" ON "app"."apolice"("pa_credi_id");
COMMENT ON COLUMN app.apolice.loja_id IS 'Loja do canal (quando o canal pede loja)';
COMMENT ON COLUMN app.apolice.pa_credi_id IS 'PA da Credi (quando o canal pede PA)';

ALTER TABLE "app"."cotacao" DROP CONSTRAINT "cotacao_unidade_venda_fk";
ALTER TABLE "app"."cotacao" DROP CONSTRAINT cotacao_unidade_com_canal_ck;
ALTER TABLE "app"."cotacao" DROP COLUMN "unidade_venda_id";
ALTER TABLE "app"."cotacao" ADD COLUMN "loja_id" INTEGER;
ALTER TABLE "app"."cotacao" ADD COLUMN "pa_credi_id" INTEGER;
ALTER TABLE "app"."cotacao" ADD CONSTRAINT "cotacao_loja_fk" FOREIGN KEY ("loja_id") REFERENCES "app"."loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."cotacao" ADD CONSTRAINT "cotacao_pa_credi_fk" FOREIGN KEY ("pa_credi_id") REFERENCES "app"."pa_credi"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."cotacao" ADD CONSTRAINT cotacao_local_ck CHECK (num_nonnulls(loja_id, pa_credi_id) = 0 OR (canal_venda_id IS NOT NULL AND num_nonnulls(loja_id, pa_credi_id) = 1));
CREATE INDEX "cotacao_loja_ix" ON "app"."cotacao"("loja_id");
CREATE INDEX "cotacao_pa_credi_ix" ON "app"."cotacao"("pa_credi_id");

-- O local tem que ser o que o canal pede
CREATE FUNCTION app.valida_local_canal()
RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_exige text;
BEGIN
  IF NEW.loja_id IS NULL AND NEW.pa_credi_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT exige_local INTO v_exige FROM app.canal_venda WHERE id = NEW.canal_venda_id;
  IF NEW.loja_id IS NOT NULL AND v_exige IS DISTINCT FROM 'loja' THEN
    RAISE EXCEPTION 'Este canal não pede loja.' USING ERRCODE = '23514';
  END IF;
  IF NEW.pa_credi_id IS NOT NULL AND v_exige IS DISTINCT FROM 'pa' THEN
    RAISE EXCEPTION 'Este canal não pede PA da Credi.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_valida_local BEFORE INSERT OR UPDATE OF canal_venda_id, loja_id, pa_credi_id ON app.apolice FOR EACH ROW EXECUTE FUNCTION app.valida_local_canal();
CREATE TRIGGER trg_valida_local BEFORE INSERT OR UPDATE OF canal_venda_id, loja_id, pa_credi_id ON app.cotacao FOR EACH ROW EXECUTE FUNCTION app.valida_local_canal();

-- 4) Origem do cliente: loja ou PA (sem "unidade de um canal")
DROP TRIGGER trg_valida_origem ON app.pessoa;  -- depende de origem_unidade_venda_id (recriado abaixo)
ALTER TABLE "app"."pessoa" DROP CONSTRAINT pessoa_origem_detalhe_ck;
ALTER TABLE "app"."pessoa" DROP COLUMN "origem_unidade_venda_id";
ALTER TABLE "app"."pessoa" ADD COLUMN "origem_pa_credi_id" INTEGER;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT "pessoa_origem_pa_credi_fk" FOREIGN KEY ("origem_pa_credi_id") REFERENCES "app"."pa_credi"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT pessoa_origem_detalhe_ck CHECK (num_nonnulls(origem_loja_id, origem_pa_credi_id) = 0 OR (origem_id IS NOT NULL AND num_nonnulls(origem_loja_id, origem_pa_credi_id) = 1));
CREATE INDEX "pessoa_origem_pa_credi_ix" ON "app"."pessoa"("origem_pa_credi_id");
COMMENT ON COLUMN app.pessoa.origem_pa_credi_id IS 'PA da Credi de onde o cliente veio (origem que pede PA, ex.: Credi)';

ALTER TABLE "app"."grupo_producao" DROP CONSTRAINT grupo_producao_origem_canal_ck;
ALTER TABLE "app"."grupo_producao" DROP CONSTRAINT grupo_producao_origem_detalhe_ck;
UPDATE app.grupo_producao SET origem_detalhe = 'pa' WHERE origem_detalhe = 'unidade';
ALTER TABLE "app"."grupo_producao" DROP COLUMN "origem_canal_venda_id";
ALTER TABLE "app"."grupo_producao" ADD CONSTRAINT grupo_producao_origem_detalhe_ck CHECK (origem_detalhe IS NULL OR origem_detalhe IN ('loja', 'pa'));
COMMENT ON COLUMN app.grupo_producao.origem_detalhe IS 'Como origem do cliente, pede: loja (de qual loja veio, ex.: Teleport) ou pa (de qual PA da Credi). NULL = nada';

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
      IF NEW.origem_pa_credi_id IS NOT NULL AND g.origem_detalhe IS DISTINCT FROM 'pa' THEN
        RAISE EXCEPTION 'A origem "%" não pede PA da Credi.', g.nome USING ERRCODE = '23514';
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
CREATE TRIGGER trg_valida_origem BEFORE INSERT OR UPDATE OF origem_id, origem_loja_id, origem_pa_credi_id ON app.pessoa
  FOR EACH ROW EXECUTE FUNCTION app.valida_uso_grupo_producao();

-- 1ª apólice preenche a origem e o detalhe (loja da apólice ou do produtor de loja; PA da apólice)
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
                               THEN coalesce(NEW.loja_id, (SELECT pl.loja_id FROM app.produtor_loja pl WHERE pl.id = NEW.produtor_loja_id)) END,
         origem_pa_credi_id = CASE WHEN g.origem_detalhe = 'pa' THEN NEW.pa_credi_id END
   WHERE p.id = NEW.pessoa_id AND p.origem_id IS NULL;
  RETURN NULL;
END;
$$;

-- 5) Unidades de venda saem; tela PAs da Credi entra
DROP TABLE "app"."unidade_venda";
DELETE FROM acesso.perfil_tela_permissao WHERE tela_id IN (SELECT id FROM acesso.tela WHERE codigo = 'unidade_venda');
DELETE FROM acesso.tela WHERE codigo = 'unidade_venda';
INSERT INTO acesso.tela (codigo, nome) VALUES ('pa_credi', 'PAs da Credi') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo = 'pa_credi'
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

COMMIT;
