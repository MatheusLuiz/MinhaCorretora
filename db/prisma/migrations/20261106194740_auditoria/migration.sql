-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "auditoria";

-- CreateTable
CREATE TABLE "auditoria"."log_auditoria" (
    "id" BIGSERIAL NOT NULL,
    "schema" TEXT NOT NULL,
    "tabela" TEXT NOT NULL,
    "registro_id" TEXT,
    "acao" TEXT NOT NULL,
    "dados_antes" JSONB,
    "dados_depois" JSONB,
    "campos_alterados" TEXT[],
    "usuario_id" TEXT,
    "ip" INET,
    "data_hora" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auditoria"."log_acesso" (
    "id" BIGSERIAL NOT NULL,
    "usuario_id" TEXT,
    "email" CITEXT,
    "evento" TEXT NOT NULL,
    "ip" INET,
    "user_agent" TEXT,
    "detalhe" TEXT,
    "data_hora" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_acesso_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "log_auditoria_registro_ix" ON "auditoria"."log_auditoria"("schema", "tabela", "registro_id");

-- CreateIndex
CREATE INDEX "log_auditoria_usuario_ix" ON "auditoria"."log_auditoria"("usuario_id");

-- CreateIndex
CREATE INDEX "log_auditoria_data_hora_ix" ON "auditoria"."log_auditoria"("data_hora");

-- CreateIndex
CREATE INDEX "log_acesso_usuario_ix" ON "auditoria"."log_acesso"("usuario_id");

-- CreateIndex
CREATE INDEX "log_acesso_email_ix" ON "auditoria"."log_acesso"("email");

-- CreateIndex
CREATE INDEX "log_acesso_data_hora_ix" ON "auditoria"."log_acesso"("data_hora");


-- =====================================================================
-- SQL MANUAL (não gerado pelo Prisma)
-- =====================================================================

ALTER TABLE auditoria.log_auditoria
  ADD CONSTRAINT log_auditoria_acao_ck CHECK (acao IN ('INSERT', 'UPDATE', 'DELETE'));
ALTER TABLE auditoria.log_acesso
  ADD CONSTRAINT log_acesso_evento_ck CHECK (evento IN ('login', 'logout', 'falha_login', 'acesso_negado'));

COMMENT ON TABLE auditoria.log_auditoria IS 'Alterações em dados (trigger auditoria.fn_auditar). Somente inclusão.';
COMMENT ON TABLE auditoria.log_acesso    IS 'Login, logout, falha de login e acesso negado (gravado pela aplicação). Somente inclusão.';
COMMENT ON COLUMN auditoria.log_auditoria.usuario_id IS 'auth.user.id, vindo de current_setting(''app.usuario_id''). Sem FK: o log sobrevive à exclusão do usuário';

-- ---------------------------------------------------------------------
-- Remove do JSON as colunas com nome de dado sensível (senha, token,
-- segredo, credencial, chave de API). Rede de segurança: tabelas com
-- senha (auth.account) nem são auditadas.
-- ---------------------------------------------------------------------
CREATE FUNCTION auditoria.fn_sem_sensiveis(p_dados jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
    FROM jsonb_each(p_dados)
   WHERE key !~* '(senha|password|passwd|token|secret|segredo|credencial|credential|api_?key|chave_api)';
$$;

-- ---------------------------------------------------------------------
-- Trigger genérica de auditoria (AFTER INSERT/UPDATE/DELETE, por linha).
--   * Argumentos da trigger = colunas da chave primária (padrão: id).
--   * UPDATE sem mudança real (ignorando atualizado_em/updated_at) não grava.
--   * Usuário e IP vêm de set_config feito pela aplicação na transação
--     (helper comUsuario em src/lib/auditoria.ts). Sem isso: NULL.
-- ---------------------------------------------------------------------
CREATE FUNCTION auditoria.fn_auditar()
RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_antes    jsonb;
  v_depois   jsonb;
  v_linha    jsonb;
  v_campos   text[];
  v_chave    text[];
  v_registro text;
  v_ip_txt   text;
  v_ip       inet;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN v_antes  := auditoria.fn_sem_sensiveis(to_jsonb(OLD)); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN v_depois := auditoria.fn_sem_sensiveis(to_jsonb(NEW)); END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(k ORDER BY k) INTO v_campos
      FROM jsonb_object_keys(v_depois || v_antes) AS k
     WHERE k NOT IN ('atualizado_em', 'updated_at')
       AND (v_antes -> k) IS DISTINCT FROM (v_depois -> k);
    IF v_campos IS NULL THEN
      RETURN NULL;  -- nada mudou de fato
    END IF;
  END IF;

  -- Identificador do registro: "5" para chave simples,
  -- "perfil_id=1,tela_id=2" para chave composta.
  -- (TG_ARGV começa no índice 0; o unnest normaliza para começar em 1.)
  v_linha := coalesce(v_depois, v_antes);
  IF TG_NARGS > 0 THEN
    SELECT array_agg(a ORDER BY o) INTO v_chave FROM unnest(TG_ARGV) WITH ORDINALITY AS x(a, o);
  ELSE
    v_chave := ARRAY['id'];
  END IF;
  IF array_length(v_chave, 1) = 1 THEN
    v_registro := v_linha ->> v_chave[1];
  ELSE
    SELECT string_agg(c || '=' || coalesce(v_linha ->> c, ''), ',' ORDER BY ord)
      INTO v_registro
      FROM unnest(v_chave) WITH ORDINALITY AS u(c, ord);
  END IF;

  -- IP inválido não pode derrubar a operação do usuário.
  v_ip_txt := nullif(current_setting('app.ip', true), '');
  IF v_ip_txt IS NOT NULL THEN
    BEGIN
      v_ip := v_ip_txt::inet;
    EXCEPTION WHEN others THEN
      v_ip := NULL;
    END;
  END IF;

  INSERT INTO auditoria.log_auditoria
    (schema, tabela, registro_id, acao, dados_antes, dados_depois, campos_alterados, usuario_id, ip)
  VALUES
    (TG_TABLE_SCHEMA, TG_TABLE_NAME, v_registro, TG_OP, v_antes, v_depois, v_campos,
     nullif(current_setting('app.usuario_id', true), ''), v_ip);

  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------
-- Liga a auditoria numa tabela. Use nas migrations de tabelas novas:
--   SELECT auditoria.fn_habilitar_auditoria('app.nova_tabela');
--   SELECT auditoria.fn_habilitar_auditoria('x.tabela', ARRAY['col1','col2']);  -- chave composta
-- ---------------------------------------------------------------------
CREATE FUNCTION auditoria.fn_habilitar_auditoria(p_tabela regclass, p_chave text[] DEFAULT ARRAY['id'])
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS trg_auditoria ON %s', p_tabela);
  EXECUTE format(
    'CREATE TRIGGER trg_auditoria AFTER INSERT OR UPDATE OR DELETE ON %s '
    'FOR EACH ROW EXECUTE FUNCTION auditoria.fn_auditar(%s)',
    p_tabela,
    (SELECT string_agg(quote_literal(c), ', ') FROM unnest(p_chave) AS c));
END;
$$;

REVOKE ALL ON FUNCTION auditoria.fn_habilitar_auditoria(regclass, text[]) FROM PUBLIC;

-- ---------------------------------------------------------------------
-- Liga a auditoria:
--   * todas as tabelas de app e acesso;
--   * auth.user (troca de perfil/setor de usuário é evento de segurança).
--   Fora: auth.session, auth.account (tem senha), auth.verification
--   (tokens), e as próprias tabelas de log.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT format('%I.%I', schemaname, tablename) AS nome
      FROM pg_tables
     WHERE schemaname IN ('app', 'acesso')
       AND tablename <> 'perfil_tela_permissao'
  LOOP
    PERFORM auditoria.fn_habilitar_auditoria(t.nome::regclass);
  END LOOP;
END $$;

SELECT auditoria.fn_habilitar_auditoria('acesso.perfil_tela_permissao', ARRAY['perfil_id', 'tela_id']);
SELECT auditoria.fn_habilitar_auditoria('auth."user"');

-- ---------------------------------------------------------------------
-- Permissões: a aplicação só INCLUI e CONSULTA logs (nunca altera/apaga).
-- ---------------------------------------------------------------------
GRANT USAGE ON SCHEMA auditoria TO minhacorretora_app;
REVOKE ALL ON ALL TABLES IN SCHEMA auditoria FROM minhacorretora_app;
GRANT SELECT, INSERT ON ALL TABLES    IN SCHEMA auditoria TO minhacorretora_app;
GRANT USAGE          ON ALL SEQUENCES IN SCHEMA auditoria TO minhacorretora_app;

ALTER DEFAULT PRIVILEGES FOR ROLE minhacorretora IN SCHEMA auditoria
  GRANT SELECT, INSERT ON TABLES TO minhacorretora_app;
ALTER DEFAULT PRIVILEGES FOR ROLE minhacorretora IN SCHEMA auditoria
  GRANT USAGE ON SEQUENCES TO minhacorretora_app;
