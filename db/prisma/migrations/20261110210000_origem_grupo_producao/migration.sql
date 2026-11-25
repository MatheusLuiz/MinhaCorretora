-- Origem do cliente x grupo de produção da apólice (usuário, 10/11/2026).
-- São duas perguntas diferentes (no Quiver era um campo só, por isso a confusão):
--   pessoa.origem_id            = DE ONDE VEIO o cliente (fixo; vale para prospect sem apólice)
--   apolice.grupo_producao_id   = ONDE ESTA apólice foi produzida (muda a cada apólice)
-- Os dois usam a mesma lista padronizada: Escritório, Teleport - Loja, Teleport - Escritório, Credi.
-- O grupo da apólice deixa de ser digitado: é CALCULADO pela regra (app.fn_grupo_producao):
--   canal com grupo próprio (Credi)   -> esse grupo
--   produtor de loja                  -> Teleport - Loja
--   emitida pelo Teleport (funcionário da corretora) -> Teleport - Escritório
--   o resto (inclusive renovação de cliente que veio do Teleport) -> Escritório
BEGIN;

-- 1) Grupos de produção padronizados: código fixo (as regras usam o código, não o nome)
ALTER TABLE "app"."grupo_producao" ADD COLUMN "codigo" VARCHAR(30);
INSERT INTO app.grupo_producao (nome, codigo, observacao) VALUES
  ('Escritório', 'ESCRITORIO', 'Produzida pela corretora (inclui renovação de cliente que veio do Teleport)'),
  ('Teleport - Loja', 'TELEPORT_LOJA', 'Produzida no Teleport por produtor de loja'),
  ('Teleport - Escritório', 'TELEPORT_ESCRITORIO', 'Produzida no Teleport por funcionário da corretora'),
  ('Credi', 'CREDI', 'Canal Credi')
ON CONFLICT (nome) DO UPDATE SET codigo = EXCLUDED.codigo;
UPDATE app.grupo_producao SET codigo = 'OUTRO_' || id WHERE codigo IS NULL;
ALTER TABLE "app"."grupo_producao" ALTER COLUMN "codigo" SET NOT NULL;
CREATE UNIQUE INDEX "grupo_producao_codigo_uk" ON "app"."grupo_producao"("codigo");
COMMENT ON COLUMN app.grupo_producao.codigo IS 'Código fixo usado pela regra (ESCRITORIO, TELEPORT_LOJA, TELEPORT_ESCRITORIO, CREDI). O nome pode ser renomeado na tela';
COMMENT ON TABLE app.grupo_producao IS 'Lista padronizada usada em DOIS lugares: origem do cliente (pessoa.origem_id) e grupo de produção da apólice (calculado)';

-- A lista é fixa: a tela só renomeia/desabilita (sem incluir nem excluir)
UPDATE acesso.perfil_tela_permissao ptp SET pode_incluir = false, pode_excluir = false
FROM acesso.tela t WHERE t.id = ptp.tela_id AND t.codigo = 'grupo_producao';

-- 2) Canal com grupo próprio (Credi)
ALTER TABLE "app"."canal_venda" ADD COLUMN "grupo_producao_id" INTEGER;
ALTER TABLE "app"."canal_venda" ADD CONSTRAINT "canal_venda_grupo_producao_fk" FOREIGN KEY ("grupo_producao_id") REFERENCES "app"."grupo_producao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
COMMENT ON COLUMN app.canal_venda.grupo_producao_id IS 'Apólice deste canal conta neste grupo de produção (ex.: Credi). Vazio = regra normal';
INSERT INTO app.canal_venda (nome, descricao, exige_unidade, grupo_producao_id)
SELECT 'Credi', 'Clientes da Credi (informar o local)', true, id FROM app.grupo_producao WHERE codigo = 'CREDI'
ON CONFLICT (nome) DO UPDATE SET grupo_producao_id = EXCLUDED.grupo_producao_id;

-- 3) Apólice: emitida pelo Teleport? e o grupo calculado
ALTER TABLE "app"."apolice" ADD COLUMN "via_teleport" BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN app.apolice.via_teleport IS 'Emitida pelo Teleport. Produtor de loja = sempre Teleport';
COMMENT ON COLUMN app.apolice.grupo_producao_id IS 'CALCULADO (trigger trg_grupo_producao / app.fn_grupo_producao): não digitar';

CREATE FUNCTION app.fn_grupo_producao(p_canal_venda_id integer, p_produtor_loja_id integer, p_via_teleport boolean)
RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT cv.grupo_producao_id FROM app.canal_venda cv WHERE cv.id = p_canal_venda_id),
    (SELECT g.id FROM app.grupo_producao g WHERE g.codigo = CASE
        WHEN p_produtor_loja_id IS NOT NULL THEN 'TELEPORT_LOJA'
        WHEN p_via_teleport THEN 'TELEPORT_ESCRITORIO'
        ELSE 'ESCRITORIO' END)
  );
$$;
COMMENT ON FUNCTION app.fn_grupo_producao(integer, integer, boolean) IS 'Regra do grupo de produção: canal com grupo (Credi) > produtor de loja (Teleport - Loja) > Teleport por funcionário (Teleport - Escritório) > Escritório';

CREATE FUNCTION app.apolice_grupo_producao()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.produtor_loja_id IS NOT NULL THEN
    NEW.via_teleport := true;  -- produtor de loja só vende pelo Teleport
  END IF;
  NEW.grupo_producao_id := app.fn_grupo_producao(NEW.canal_venda_id, NEW.produtor_loja_id, NEW.via_teleport);
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_grupo_producao BEFORE INSERT OR UPDATE OF canal_venda_id, produtor_loja_id, via_teleport, grupo_producao_id ON app.apolice
  FOR EACH ROW EXECUTE FUNCTION app.apolice_grupo_producao();

-- 4) Cliente: origem (de onde veio) e a loja, quando veio de loja
ALTER TABLE "app"."pessoa" ADD COLUMN "origem_id" INTEGER;
ALTER TABLE "app"."pessoa" ADD COLUMN "origem_loja_id" INTEGER;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT "pessoa_origem_fk" FOREIGN KEY ("origem_id") REFERENCES "app"."grupo_producao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT "pessoa_origem_loja_fk" FOREIGN KEY ("origem_loja_id") REFERENCES "app"."loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."pessoa" ADD CONSTRAINT pessoa_origem_loja_ck CHECK (origem_loja_id IS NULL OR origem_id IS NOT NULL);
CREATE INDEX "pessoa_origem_ix" ON "app"."pessoa"("origem_id");
CREATE INDEX "pessoa_origem_loja_ix" ON "app"."pessoa"("origem_loja_id");
COMMENT ON COLUMN app.pessoa.origem_id IS 'De onde veio o cliente (app.grupo_producao). Obrigatório na tela; sem ele, a 1ª apólice preenche';
COMMENT ON COLUMN app.pessoa.origem_loja_id IS 'Loja que trouxe o cliente (origem Teleport - Loja)';

-- Cliente sem origem (ex.: carga): a primeira apólice define
CREATE FUNCTION app.apolice_origem_cliente()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.pessoa p
     SET origem_id = NEW.grupo_producao_id,
         origem_loja_id = (SELECT pl.loja_id FROM app.produtor_loja pl WHERE pl.id = NEW.produtor_loja_id)
   WHERE p.id = NEW.pessoa_id AND p.origem_id IS NULL;
  RETURN NULL;
END;
$$;
CREATE TRIGGER trg_origem_cliente AFTER INSERT ON app.apolice
  FOR EACH ROW EXECUTE FUNCTION app.apolice_origem_cliente();

COMMIT;
