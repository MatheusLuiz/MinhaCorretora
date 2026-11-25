-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "acesso";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "auth";

-- CreateTable
CREATE TABLE "auth"."user" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "perfil_id" INTEGER,
    "setor_id" INTEGER,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."session" (
    "id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."account" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(6),
    "refresh_token_expires_at" TIMESTAMPTZ(6),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acesso"."setor" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "setor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acesso"."perfil" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "perfil_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acesso"."tela" (
    "id" SERIAL NOT NULL,
    "codigo" CITEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "rota" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tela_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acesso"."perfil_tela_permissao" (
    "perfil_id" INTEGER NOT NULL,
    "tela_id" INTEGER NOT NULL,
    "pode_visualizar" BOOLEAN NOT NULL DEFAULT false,
    "pode_incluir" BOOLEAN NOT NULL DEFAULT false,
    "pode_editar" BOOLEAN NOT NULL DEFAULT false,
    "pode_excluir" BOOLEAN NOT NULL DEFAULT false,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "perfil_tela_permissao_pkey" PRIMARY KEY ("perfil_id","tela_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_uk" ON "auth"."user"("email");

-- CreateIndex
CREATE INDEX "user_perfil_ix" ON "auth"."user"("perfil_id");

-- CreateIndex
CREATE INDEX "user_setor_ix" ON "auth"."user"("setor_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_uk" ON "auth"."session"("token");

-- CreateIndex
CREATE INDEX "session_user_ix" ON "auth"."session"("user_id");

-- CreateIndex
CREATE INDEX "account_user_ix" ON "auth"."account"("user_id");

-- CreateIndex
CREATE INDEX "verification_identifier_ix" ON "auth"."verification"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "setor_nome_uk" ON "acesso"."setor"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "perfil_nome_uk" ON "acesso"."perfil"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "tela_codigo_uk" ON "acesso"."tela"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "tela_rota_uk" ON "acesso"."tela"("rota");

-- CreateIndex
CREATE INDEX "perfil_tela_permissao_tela_ix" ON "acesso"."perfil_tela_permissao"("tela_id");

-- AddForeignKey
ALTER TABLE "auth"."user" ADD CONSTRAINT "user_perfil_fk" FOREIGN KEY ("perfil_id") REFERENCES "acesso"."perfil"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."user" ADD CONSTRAINT "user_setor_fk" FOREIGN KEY ("setor_id") REFERENCES "acesso"."setor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."session" ADD CONSTRAINT "session_user_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."account" ADD CONSTRAINT "account_user_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acesso"."perfil_tela_permissao" ADD CONSTRAINT "perfil_tela_permissao_perfil_fk" FOREIGN KEY ("perfil_id") REFERENCES "acesso"."perfil"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acesso"."perfil_tela_permissao" ADD CONSTRAINT "perfil_tela_permissao_tela_fk" FOREIGN KEY ("tela_id") REFERENCES "acesso"."tela"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =====================================================================
-- SQL MANUAL (não gerado pelo Prisma)
-- =====================================================================

-- ---------------------------------------------------------------------
-- CHECKs
-- ---------------------------------------------------------------------
ALTER TABLE acesso.setor  ADD CONSTRAINT setor_nome_ck  CHECK (btrim(nome) <> '');
ALTER TABLE acesso.perfil ADD CONSTRAINT perfil_nome_ck CHECK (btrim(nome) <> '');
ALTER TABLE acesso.tela   ADD CONSTRAINT tela_codigo_ck CHECK (codigo ~ '^[a-z][a-z0-9_]*$');
ALTER TABLE acesso.tela   ADD CONSTRAINT tela_nome_ck   CHECK (btrim(nome) <> '');
ALTER TABLE acesso.tela   ADD CONSTRAINT tela_rota_ck   CHECK (rota ~ '^/');

COMMENT ON COLUMN acesso.tela.codigo IS 'Identificador usado no código: exigirPermissao(''pessoa'', ''editar'')';
COMMENT ON COLUMN acesso.tela.rota   IS 'Rota da tela no Next.js (ex.: /pessoas)';
COMMENT ON COLUMN auth."user".perfil_id IS 'Perfil de acesso (campo adicional do Better Auth). NULL = sem acesso a telas';
COMMENT ON COLUMN auth."user".setor_id  IS 'Setor do usuário (campo adicional do Better Auth)';

-- ---------------------------------------------------------------------
-- atualizado_em automático (função criada no 0_init)
-- ---------------------------------------------------------------------
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON acesso.setor
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON acesso.perfil
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON acesso.tela
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON acesso.perfil_tela_permissao
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

-- ---------------------------------------------------------------------
-- VIEW vw_usuario_permissao: uma linha por usuário x tela permitida
-- (usuários sem perfil não aparecem).
-- ---------------------------------------------------------------------
CREATE VIEW acesso.vw_usuario_permissao AS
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
JOIN acesso.perfil p                 ON p.id = u.perfil_id
JOIN acesso.perfil_tela_permissao ptp ON ptp.perfil_id = p.id
JOIN acesso.tela t                   ON t.id = ptp.tela_id
LEFT JOIN acesso.setor s             ON s.id = u.setor_id;

-- ---------------------------------------------------------------------
-- fn_usuario_pode(usuario_id, codigo_tela, acao) -> boolean
--   acao: 'visualizar' | 'incluir' | 'editar' | 'excluir'
--   Usuário inexistente, sem perfil ou tela sem permissão => false.
--   Ação inválida => erro (para não mascarar bug no código).
-- ---------------------------------------------------------------------
CREATE FUNCTION acesso.fn_usuario_pode(p_usuario_id text, p_codigo_tela text, p_acao text)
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
    JOIN acesso.perfil_tela_permissao ptp ON ptp.perfil_id = u.perfil_id
    JOIN acesso.tela t                    ON t.id = ptp.tela_id
   WHERE u.id = p_usuario_id
     AND t.codigo = p_codigo_tela;

  RETURN coalesce(v_pode, false);
END;
$$;

-- ---------------------------------------------------------------------
-- Permissões do usuário da aplicação (minhacorretora_app).
-- O dono (minhacorretora) roda as migrations; a aplicação só lê/grava dados.
-- DEFAULT PRIVILEGES: tabelas criadas no futuro por minhacorretora nesses
-- schemas já nascem com as mesmas permissões.
-- ---------------------------------------------------------------------
GRANT USAGE ON SCHEMA app, auth, acesso TO minhacorretora_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES    IN SCHEMA app, auth, acesso TO minhacorretora_app;
GRANT USAGE, SELECT                  ON ALL SEQUENCES IN SCHEMA app, auth, acesso TO minhacorretora_app;

ALTER DEFAULT PRIVILEGES FOR ROLE minhacorretora IN SCHEMA app, auth, acesso
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO minhacorretora_app;
ALTER DEFAULT PRIVILEGES FOR ROLE minhacorretora IN SCHEMA app, auth, acesso
  GRANT USAGE, SELECT ON SEQUENCES TO minhacorretora_app;

-- ---------------------------------------------------------------------
-- Seed
-- ---------------------------------------------------------------------
INSERT INTO acesso.setor (nome) VALUES
  ('Comercial'), ('Renovação'), ('Sinistro'), ('Financeiro'), ('Diretoria');

INSERT INTO acesso.perfil (nome, descricao) VALUES
  ('Administrador', 'Acesso total a todas as telas'),
  ('Gerente',       'Gestão do setor; permissões a definir'),
  ('Atendente',     'Operação do dia a dia; permissões a definir');

INSERT INTO acesso.tela (codigo, nome, rota) VALUES
  ('pessoa',         'Pessoas',             '/pessoas'),
  ('cotacao',        'Cotações',            '/cotacoes'),
  ('apolice',        'Apólices',            '/apolices'),
  ('seguradora',     'Seguradoras',         '/seguradoras'),
  ('grupo_cliente',  'Grupos de cliente',   '/cadastros/grupos-cliente'),
  ('grupo_producao', 'Grupos de produção',  '/cadastros/grupos-producao'),
  ('usuario',        'Usuários',            '/acesso/usuarios'),
  ('perfil',         'Perfis e permissões', '/acesso/perfis'),
  ('setor',          'Setores',             '/acesso/setores'),
  ('integracao',     'Integrações',         '/integracoes'),
  ('auditoria',      'Auditoria',           '/auditoria');

-- Administrador: tudo em todas as telas.
INSERT INTO acesso.perfil_tela_permissao
  (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true
  FROM acesso.perfil p CROSS JOIN acesso.tela t
 WHERE p.nome = 'Administrador';
