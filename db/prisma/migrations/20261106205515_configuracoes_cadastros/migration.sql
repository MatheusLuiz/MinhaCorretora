-- =====================================================================
-- Configurações em cards: cadastros com criar/ler/editar/desabilitar/excluir.
-- Novas tabelas: estado, logradouro, ramo, tipo_seguro, status_cliente.
-- apolice.tipo_negocio (texto fixo) -> apolice.tipo_seguro_id (cadastro).
-- apolice/cotacao ganham usuario_id (o responsável; são do USUÁRIO).
-- municipio passa a ter id próprio, estado_id e código IBGE opcional.
-- Tudo numa transação: se algo falhar, nada é aplicado.
-- apolice, cotacao e municipio estão vazias; se não estiverem, as colunas
-- NOT NULL sem padrão falham e nada é aplicado (proteção contra perda).
-- =====================================================================
BEGIN;

-- Regras que dependiam das colunas que mudam
ALTER TABLE app.apolice   DROP CONSTRAINT IF EXISTS apolice_tipo_negocio_ck;
ALTER TABLE app.apolice   DROP CONSTRAINT IF EXISTS apolice_renovacao_ck;
ALTER TABLE app.municipio DROP CONSTRAINT IF EXISTS municipio_uf_ck;
ALTER TABLE app.municipio DROP CONSTRAINT IF EXISTS municipio_ibge_ck;   -- id deixa de ser o código IBGE
DROP VIEW app.vw_pessoa_situacao;                                         -- recriada no fim

-- DropIndex
DROP INDEX "app"."municipio_uf_nome_ix";

-- AlterTable
ALTER TABLE "acesso"."perfil" ADD COLUMN     "ativo" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "acesso"."tela" ALTER COLUMN "rota" DROP NOT NULL;

-- AlterTable
ALTER TABLE "app"."apolice" DROP COLUMN "tipo_negocio",
ADD COLUMN     "tipo_seguro_id" INTEGER NOT NULL,
ADD COLUMN     "usuario_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "app"."cotacao" ADD COLUMN     "usuario_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "app"."grupo_cliente" ADD COLUMN     "ativo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "descricao" TEXT,
ADD COLUMN     "padrao" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
CREATE SEQUENCE "app".municipio_id_seq;
ALTER TABLE "app"."municipio" DROP COLUMN "uf",
ADD COLUMN     "ativo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "codigo_ibge" INTEGER,
ADD COLUMN     "estado_id" INTEGER NOT NULL,
ALTER COLUMN "id" SET DEFAULT nextval('"app".municipio_id_seq'),
ALTER COLUMN "nome" SET DATA TYPE CITEXT;
ALTER SEQUENCE "app".municipio_id_seq OWNED BY "app"."municipio"."id";

-- AlterTable
ALTER TABLE "app"."status_apolice" ADD COLUMN     "ativo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "descricao" TEXT,
ADD COLUMN     "efeito" TEXT NOT NULL DEFAULT 'pendente';

-- AlterTable
ALTER TABLE "auth"."user" ADD COLUMN     "ativo" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "app"."estado" (
    "id" SERIAL NOT NULL,
    "sigla" CHAR(2) NOT NULL,
    "nome" CITEXT NOT NULL,
    "codigo_ibge" SMALLINT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "estado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."logradouro" (
    "id" SERIAL NOT NULL,
    "municipio_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "nome" CITEXT NOT NULL,
    "bairro" CITEXT,
    "cep" CHAR(8),
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "logradouro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."ramo" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "codigo" TEXT,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ramo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."tipo_seguro" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "exige_apolice_anterior" BOOLEAN NOT NULL DEFAULT false,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tipo_seguro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."status_cliente" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "regra" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "status_cliente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "estado_sigla_uk" ON "app"."estado"("sigla");

-- CreateIndex
CREATE UNIQUE INDEX "estado_nome_uk" ON "app"."estado"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "estado_codigo_ibge_uk" ON "app"."estado"("codigo_ibge");

-- CreateIndex
CREATE INDEX "logradouro_cep_ix" ON "app"."logradouro"("cep");

-- CreateIndex
CREATE UNIQUE INDEX "logradouro_uk" ON "app"."logradouro"("municipio_id", "tipo", "nome", "bairro");

-- CreateIndex
CREATE UNIQUE INDEX "ramo_nome_uk" ON "app"."ramo"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "ramo_codigo_uk" ON "app"."ramo"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "tipo_seguro_nome_uk" ON "app"."tipo_seguro"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "status_cliente_nome_uk" ON "app"."status_cliente"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "status_cliente_regra_uk" ON "app"."status_cliente"("regra");

-- CreateIndex
CREATE INDEX "apolice_tipo_seguro_ix" ON "app"."apolice"("tipo_seguro_id");

-- CreateIndex
CREATE INDEX "apolice_usuario_ix" ON "app"."apolice"("usuario_id");

-- CreateIndex
CREATE INDEX "cotacao_usuario_ix" ON "app"."cotacao"("usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "grupo_cliente_padrao_uk" ON "app"."grupo_cliente"("padrao") WHERE (padrao);

-- CreateIndex
CREATE UNIQUE INDEX "municipio_codigo_ibge_uk" ON "app"."municipio"("codigo_ibge");

-- CreateIndex
CREATE UNIQUE INDEX "municipio_estado_nome_uk" ON "app"."municipio"("estado_id", "nome");

-- AddForeignKey
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_tipo_seguro_fk" FOREIGN KEY ("tipo_seguro_id") REFERENCES "app"."tipo_seguro"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."municipio" ADD CONSTRAINT "municipio_estado_fk" FOREIGN KEY ("estado_id") REFERENCES "app"."estado"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."logradouro" ADD CONSTRAINT "logradouro_municipio_fk" FOREIGN KEY ("municipio_id") REFERENCES "app"."municipio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."cotacao" ADD CONSTRAINT "cotacao_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;


-- =====================================================================
-- SQL MANUAL (não gerado pelo Prisma)
-- =====================================================================

-- ---------------------------------------------------------------------
-- CHECKs
-- ---------------------------------------------------------------------
ALTER TABLE app.estado
  ADD CONSTRAINT estado_sigla_ck  CHECK (sigla ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT estado_nome_ck   CHECK (btrim(nome) <> ''),
  ADD CONSTRAINT estado_ibge_ck   CHECK (codigo_ibge BETWEEN 11 AND 53);

-- (municipio_nome_ck já existe desde a migration de integração)
ALTER TABLE app.municipio
  ADD CONSTRAINT municipio_ibge_ck CHECK (codigo_ibge BETWEEN 1000000 AND 9999999);

ALTER TABLE app.logradouro
  ADD CONSTRAINT logradouro_tipo_ck CHECK (btrim(tipo) <> ''),
  ADD CONSTRAINT logradouro_nome_ck CHECK (btrim(nome) <> ''),
  ADD CONSTRAINT logradouro_cep_ck  CHECK (cep ~ '^[0-9]{8}$');

ALTER TABLE app.ramo
  ADD CONSTRAINT ramo_nome_ck CHECK (btrim(nome) <> '');

ALTER TABLE app.tipo_seguro
  ADD CONSTRAINT tipo_seguro_nome_ck CHECK (btrim(nome) <> '');

ALTER TABLE app.status_cliente
  ADD CONSTRAINT status_cliente_nome_ck  CHECK (btrim(nome) <> ''),
  ADD CONSTRAINT status_cliente_regra_ck CHECK (regra IN ('apolice_vigente', 'apolice_encerrada', 'sem_apolice'));

ALTER TABLE app.status_apolice
  ADD CONSTRAINT status_apolice_efeito_ck CHECK (efeito IN ('pendente', 'vigente', 'encerrada'));

COMMENT ON COLUMN app.status_apolice.efeito IS 'Significado para as regras: pendente (ainda não começou), vigente, encerrada (cancelada/vencida). Permite renomear o status sem quebrar o cálculo do status de cliente';
COMMENT ON COLUMN app.status_cliente.regra  IS 'apolice_vigente = tem apólice com status de efeito vigente; apolice_encerrada = teve apólice, nenhuma vigente; sem_apolice = nunca teve apólice (cotação em andamento não torna cliente). NULL = status manual';
COMMENT ON COLUMN app.tipo_seguro.exige_apolice_anterior IS 'true = renovação: a apólice deste tipo precisa informar a apólice anterior';
COMMENT ON COLUMN app.grupo_cliente.padrao IS 'Grupo atribuído a pessoas novas quando nenhum é informado. Só um pode ser padrão';
COMMENT ON COLUMN app.apolice.usuario_id IS 'Usuário responsável (corretor). A apólice é do usuário, não o cliente do usuário';
COMMENT ON COLUMN app.cotacao.usuario_id IS 'Usuário responsável (corretor). A cotação é do usuário, não o cliente do usuário';

-- ---------------------------------------------------------------------
-- Grupo padrão pelo flag (não mais pelo nome "Normal": o nome pode mudar)
-- ---------------------------------------------------------------------
UPDATE app.grupo_cliente SET padrao = true WHERE nome = 'Normal';

CREATE OR REPLACE FUNCTION app.grupo_cliente_padrao()
RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE v_id integer;
BEGIN
  SELECT id INTO v_id FROM app.grupo_cliente WHERE padrao AND ativo;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Nenhum grupo de cliente padrão ativo. Marque um grupo como padrão em Configurações › Clientes › Grupos de cliente.';
  END IF;
  RETURN v_id;
END;
$$;

-- ---------------------------------------------------------------------
-- Regra de renovação (antes um CHECK sobre o texto 'Renovação'):
-- tipo que exige apólice anterior => obrigatória; tipo que não exige => proibida.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.apolice_valida_tipo_seguro()
RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_exige boolean;
  v_nome  text;
BEGIN
  SELECT exige_apolice_anterior, nome INTO v_exige, v_nome
    FROM app.tipo_seguro WHERE id = NEW.tipo_seguro_id;

  IF v_exige AND NEW.apolice_anterior_id IS NULL THEN
    RAISE EXCEPTION 'Apólice do tipo "%" precisa informar a apólice anterior.', v_nome;
  ELSIF NOT v_exige AND NEW.apolice_anterior_id IS NOT NULL THEN
    RAISE EXCEPTION 'Apólice do tipo "%" não pode ter apólice anterior.', v_nome;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_valida_tipo_seguro
  BEFORE INSERT OR UPDATE OF tipo_seguro_id, apolice_anterior_id ON app.apolice
  FOR EACH ROW EXECUTE FUNCTION app.apolice_valida_tipo_seguro();

-- ---------------------------------------------------------------------
-- atualizado_em e auditoria nas tabelas novas
-- ---------------------------------------------------------------------
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.estado         FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.logradouro     FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.ramo           FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.tipo_seguro    FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.status_cliente FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

SELECT auditoria.fn_habilitar_auditoria('app.estado');
SELECT auditoria.fn_habilitar_auditoria('app.logradouro');
SELECT auditoria.fn_habilitar_auditoria('app.ramo');
SELECT auditoria.fn_habilitar_auditoria('app.tipo_seguro');
SELECT auditoria.fn_habilitar_auditoria('app.status_cliente');

-- ---------------------------------------------------------------------
-- Dados iniciais
-- ---------------------------------------------------------------------
INSERT INTO app.tipo_seguro (nome, descricao, exige_apolice_anterior) VALUES
  ('Novo',      'Seguro contratado pela primeira vez',          false),
  ('Renovação', 'Renovação de uma apólice anterior do cliente', true);

UPDATE app.status_apolice SET efeito = 'pendente',  descricao = 'Emitida, vigência ainda não começou' WHERE nome = 'Pendente';
UPDATE app.status_apolice SET efeito = 'vigente',   descricao = 'Em vigor'                           WHERE nome = 'Vigente';
UPDATE app.status_apolice SET efeito = 'encerrada', descricao = 'Cancelada antes do fim da vigência' WHERE nome = 'Cancelada';
UPDATE app.status_apolice SET efeito = 'encerrada', descricao = 'Vigência terminou'                  WHERE nome = 'Vencida';

INSERT INTO app.status_cliente (nome, descricao, regra) VALUES
  ('Cliente ativo', 'Tem ao menos uma apólice vigente',                              'apolice_vigente'),
  ('Ex-cliente',    'Já teve apólice, nenhuma vigente hoje',                         'apolice_encerrada'),
  ('Não cliente',   'Nunca teve apólice (cotação em andamento fica na aba Cotações)', 'sem_apolice');

INSERT INTO app.estado (sigla, nome, codigo_ibge) VALUES
  ('RO','Rondônia',11), ('AC','Acre',12), ('AM','Amazonas',13), ('RR','Roraima',14), ('PA','Pará',15),
  ('AP','Amapá',16), ('TO','Tocantins',17), ('MA','Maranhão',21), ('PI','Piauí',22), ('CE','Ceará',23),
  ('RN','Rio Grande do Norte',24), ('PB','Paraíba',25), ('PE','Pernambuco',26), ('AL','Alagoas',27),
  ('SE','Sergipe',28), ('BA','Bahia',29), ('MG','Minas Gerais',31), ('ES','Espírito Santo',32),
  ('RJ','Rio de Janeiro',33), ('SP','São Paulo',35), ('PR','Paraná',41), ('SC','Santa Catarina',42),
  ('RS','Rio Grande do Sul',43), ('MS','Mato Grosso do Sul',50), ('MT','Mato Grosso',51),
  ('GO','Goiás',52), ('DF','Distrito Federal',53);

-- ---------------------------------------------------------------------
-- Telas (permissões). Opções do modal Configurações não têm rota (NULL).
-- ---------------------------------------------------------------------
UPDATE acesso.tela SET rota = NULL
 WHERE codigo IN ('seguradora', 'grupo_cliente', 'grupo_producao', 'usuario', 'perfil', 'setor', 'integracao', 'auditoria');

INSERT INTO acesso.tela (codigo, nome, rota) VALUES
  ('ramo',           'Ramos',             NULL),
  ('status_apolice', 'Status de seguro',  NULL),
  ('tipo_seguro',    'Tipos de seguro',   NULL),
  ('status_cliente', 'Status de cliente', NULL),
  ('estado',         'Estados',           NULL),
  ('municipio',      'Municípios',        NULL),
  ('logradouro',     'Logradouros',       NULL);

-- Administrador: tudo em todas as telas (inclui as novas).
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true
  FROM acesso.perfil p CROSS JOIN acesso.tela t
 WHERE p.nome = 'Administrador'
ON CONFLICT (perfil_id, tela_id) DO UPDATE
  SET pode_visualizar = true, pode_incluir = true, pode_editar = true, pode_excluir = true;

-- ---------------------------------------------------------------------
-- Permissão: usuário e perfil DESABILITADOS não acessam nada.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION acesso.fn_usuario_pode(p_usuario_id text, p_codigo_tela text, p_acao text)
RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_pode boolean;
BEGIN
  IF p_acao NOT IN ('visualizar', 'incluir', 'editar', 'excluir') THEN
    RAISE EXCEPTION 'Ação inválida: "%". Use visualizar, incluir, editar ou excluir.', p_acao;
  END IF;

  SELECT CASE p_acao
           WHEN 'visualizar' THEN ptp.pode_visualizar
           WHEN 'incluir'    THEN ptp.pode_incluir
           WHEN 'editar'     THEN ptp.pode_editar
           WHEN 'excluir'    THEN ptp.pode_excluir
         END
    INTO v_pode
    FROM auth."user" u
    JOIN acesso.perfil p                  ON p.id = u.perfil_id AND p.ativo
    JOIN acesso.perfil_tela_permissao ptp ON ptp.perfil_id = p.id
    JOIN acesso.tela t                    ON t.id = ptp.tela_id
   WHERE u.id = p_usuario_id
     AND u.ativo
     AND t.codigo = p_codigo_tela;

  RETURN coalesce(v_pode, false);
END;
$$;

CREATE OR REPLACE VIEW acesso.vw_usuario_permissao AS
SELECT
  u.id            AS usuario_id,
  u.name          AS usuario,
  u.email,
  s.nome::text    AS setor,
  p.nome::text    AS perfil,
  t.codigo::text  AS tela_codigo,
  t.nome          AS tela,
  t.rota,
  ptp.pode_visualizar,
  ptp.pode_incluir,
  ptp.pode_editar,
  ptp.pode_excluir
FROM auth."user" u
JOIN acesso.perfil p                  ON p.id = u.perfil_id AND p.ativo
JOIN acesso.perfil_tela_permissao ptp ON ptp.perfil_id = p.id
JOIN acesso.tela t                    ON t.id = ptp.tela_id
LEFT JOIN acesso.setor s              ON s.id = u.setor_id
WHERE u.ativo;

-- ---------------------------------------------------------------------
-- VIEW vw_pessoa_situacao (regras definidas pelo usuário em 06/11/2026):
--   tem apólice vigente            -> status da regra 'apolice_vigente'  (Cliente ativo)
--   teve apólice, nenhuma vigente  -> 'apolice_encerrada'                (Ex-cliente)
--   nunca teve apólice             -> 'sem_apolice'                      (Não cliente)
-- Cotação em andamento NÃO torna cliente: fica na aba Cotações; aqui só a contagem.
-- Usa o EFEITO do status da apólice, não o nome (renomear não quebra).
-- Apólice só Pendente conta como "nunca teve" (ainda não começou).
-- ---------------------------------------------------------------------
CREATE VIEW app.vw_pessoa_situacao AS
WITH base AS (
  SELECT
    p.id,
    p.nome,
    p.tipo_pessoa,
    p.cpf_cnpj,
    p.grupo_cliente_id,
    CASE
      WHEN EXISTS (SELECT 1 FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
                    WHERE a.pessoa_id = p.id AND s.efeito = 'vigente')   THEN 'apolice_vigente'
      WHEN EXISTS (SELECT 1 FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
                    WHERE a.pessoa_id = p.id AND s.efeito = 'encerrada') THEN 'apolice_encerrada'
      ELSE 'sem_apolice'
    END AS regra
  FROM app.pessoa p
)
SELECT
  b.id                AS pessoa_id,
  b.nome              AS pessoa,
  b.tipo_pessoa,
  b.cpf_cnpj,
  g.nome::text        AS grupo,
  EXISTS (SELECT 1 FROM app.pessoa_ocorrencia o WHERE o.pessoa_id = b.id AND o.ativo) AS especial,
  sc.id               AS status_cliente_id,
  sc.nome::text       AS situacao,
  b.regra,
  (SELECT count(*) FROM app.cotacao c WHERE c.pessoa_id = b.id AND c.status = 'Em andamento') AS cotacoes_em_andamento
FROM base b
JOIN app.grupo_cliente g        ON g.id = b.grupo_cliente_id
LEFT JOIN app.status_cliente sc ON sc.regra = b.regra AND sc.ativo;

COMMIT;

