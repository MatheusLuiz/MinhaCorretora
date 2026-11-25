-- Apólice com o FECHAMENTO (usuário, 09/11/2026): cada apólice informa quem fechou
-- e o grupo de produção. Um cliente pode ter apólices fechadas por corretores diferentes.
--   * funcionario_id       = funcionário da corretora que fechou (app.funcionario);
--   * funcionario_loja_id  = funcionário de LOJA que fechou (vende só pelo Teleport;
--                            cadastro novo em Configurações › Clientes › Funcionários de loja);
--     no máximo um dos dois.
--   * Regra do grupo de produção: loja -> "Teleport - Loja"; Teleport feito por
--     funcionário da corretora -> "Teleport - Escritório"; Credi; resto -> Escritório.
-- Também: número, ramo, emissão e prêmios; e a ORIGEM (apólices carregadas do Quiver
-- guardam o id antigo e os textos originais de corretor e grupo de produção).
-- usuario_id (responsável no sistema) passa a ser opcional: apólice carregada do
-- sistema antigo não tem usuário do sistema novo.
BEGIN;

-- 1) Funcionários de loja
CREATE TABLE "app"."funcionario_loja" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,
    "loja" TEXT,
    "email" CITEXT,
    "telefone" TEXT,
    "observacao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funcionario_loja_pkey" PRIMARY KEY ("id"),
    CONSTRAINT funcionario_loja_nome_ck CHECK (btrim(nome) <> ''),
    CONSTRAINT funcionario_loja_email_ck CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
CREATE UNIQUE INDEX "funcionario_loja_email_uk" ON "app"."funcionario_loja"("email");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.funcionario_loja FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.funcionario_loja');
COMMENT ON TABLE app.funcionario_loja IS 'Funcionários das lojas (concessionárias): vendem só pelo Teleport. Apólice fechada por eles = grupo de produção Teleport - Loja.';

-- 2) Apólice: fechamento, dados da apólice e origem
ALTER TABLE "app"."apolice" ALTER COLUMN "usuario_id" DROP NOT NULL;
ALTER TABLE "app"."apolice"
  ADD COLUMN "numero" TEXT,
  ADD COLUMN "ramo_id" INTEGER NOT NULL,
  ADD COLUMN "emitida_em" DATE,
  ADD COLUMN "premio_liquido" DECIMAL(14,2),
  ADD COLUMN "premio_total" DECIMAL(14,2),
  ADD COLUMN "funcionario_id" INTEGER,
  ADD COLUMN "funcionario_loja_id" INTEGER,
  ADD COLUMN "origem" TEXT NOT NULL DEFAULT 'sistema',
  ADD COLUMN "id_origem" BIGINT,
  ADD COLUMN "corretor_origem" TEXT,
  ADD COLUMN "grupo_producao_origem" TEXT,
  ADD CONSTRAINT apolice_origem_ck CHECK (origem IN ('sistema', 'quiver')),
  ADD CONSTRAINT apolice_um_corretor_ck CHECK (num_nonnulls(funcionario_id, funcionario_loja_id) <= 1),
  ADD CONSTRAINT apolice_premio_ck CHECK (premio_liquido >= 0 AND premio_total >= 0);
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_ramo_fk" FOREIGN KEY ("ramo_id") REFERENCES "app"."ramo"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_funcionario_fk" FOREIGN KEY ("funcionario_id") REFERENCES "app"."funcionario"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_funcionario_loja_fk" FOREIGN KEY ("funcionario_loja_id") REFERENCES "app"."funcionario_loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "apolice_ramo_ix" ON "app"."apolice"("ramo_id");
CREATE INDEX "apolice_funcionario_ix" ON "app"."apolice"("funcionario_id");
CREATE INDEX "apolice_funcionario_loja_ix" ON "app"."apolice"("funcionario_loja_id");
CREATE INDEX "apolice_numero_ix" ON "app"."apolice"("numero");
CREATE UNIQUE INDEX "apolice_origem_uk" ON "app"."apolice"("origem", "id_origem");

COMMENT ON COLUMN app.apolice.usuario_id IS 'Usuário responsável no sistema (opcional: apólice carregada do sistema antigo não tem)';
COMMENT ON COLUMN app.apolice.funcionario_id IS 'Fechamento: funcionário da corretora que fechou a apólice';
COMMENT ON COLUMN app.apolice.funcionario_loja_id IS 'Fechamento: funcionário de loja que fechou (Teleport - Loja)';
COMMENT ON COLUMN app.apolice.origem IS 'sistema = criada aqui; quiver = carregada do sistema antigo';
COMMENT ON COLUMN app.apolice.id_origem IS 'Id da apólice no sistema antigo (origem quiver)';
COMMENT ON COLUMN app.apolice.corretor_origem IS 'Corretor como estava no Quiver (ex.: EMISSÃO QUIVER), mesmo quando não é funcionário';
COMMENT ON COLUMN app.apolice.grupo_producao_origem IS 'Grupo de produção como estava no Quiver (ex.: FULANO/REN.VIP)';

-- 3) Renovação carregada do sistema antigo pode vir sem a apólice anterior
--    (a anterior pode não ter sido carregada). Criada aqui, continua obrigatória.
CREATE OR REPLACE FUNCTION app.apolice_valida_tipo_seguro()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_exige boolean;
  v_nome  text;
BEGIN
  SELECT exige_apolice_anterior, nome INTO v_exige, v_nome
    FROM app.tipo_seguro WHERE id = NEW.tipo_seguro_id;

  IF v_exige AND NEW.apolice_anterior_id IS NULL AND NEW.origem = 'sistema' THEN
    RAISE EXCEPTION 'Apólice do tipo "%" precisa informar a apólice anterior.', v_nome;
  ELSIF NOT v_exige AND NEW.apolice_anterior_id IS NOT NULL THEN
    RAISE EXCEPTION 'Apólice do tipo "%" não pode ter apólice anterior.', v_nome;
  END IF;
  RETURN NEW;
END;
$function$;

-- 4) Tela (permissão) de Funcionários de loja: Administrador com tudo
INSERT INTO acesso.tela (codigo, nome) VALUES ('funcionario_loja', 'Funcionários de loja') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo = 'funcionario_loja'
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

COMMIT;
