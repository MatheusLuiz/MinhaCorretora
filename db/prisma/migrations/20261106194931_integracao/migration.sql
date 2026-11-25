/*
  Warnings:

  - Added the required column `seguradora_id` to the `apolice` table without a default value. This is not possible if the table is not empty.

*/
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "integracao";

-- AlterTable
ALTER TABLE "app"."apolice" ADD COLUMN     "seguradora_id" INTEGER NOT NULL;

-- CreateTable
CREATE TABLE "integracao"."integracao" (
    "id" SERIAL NOT NULL,
    "codigo" CITEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "base_url" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "prioridade" INTEGER NOT NULL DEFAULT 1,
    "timeout_ms" INTEGER NOT NULL DEFAULT 5000,
    "variavel_ambiente" TEXT,
    "niveis" SMALLINT[],
    "observacao" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integracao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integracao"."integracao_log" (
    "id" BIGSERIAL NOT NULL,
    "integracao_id" INTEGER NOT NULL,
    "usuario_id" TEXT,
    "requisicao" JSONB,
    "status_http" INTEGER,
    "sucesso" BOOLEAN NOT NULL,
    "duracao_ms" INTEGER,
    "erro" TEXT,
    "data_hora" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integracao_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integracao"."consulta_documento" (
    "id" BIGSERIAL NOT NULL,
    "pessoa_id" INTEGER,
    "documento" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nivel" SMALLINT NOT NULL,
    "situacao" TEXT,
    "dados_retorno" JSONB,
    "integracao_id" INTEGER,
    "consultado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valido_ate" TIMESTAMPTZ(6),

    CONSTRAINT "consulta_documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integracao"."cep_cache" (
    "cep" CHAR(8) NOT NULL,
    "logradouro" TEXT,
    "bairro" TEXT,
    "municipio_id" INTEGER,
    "consultado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cep_cache_pkey" PRIMARY KEY ("cep")
);

-- CreateTable
CREATE TABLE "app"."seguradora" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "codigo_susep" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "integracao_id" INTEGER,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seguradora_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."cotacao_seguradora" (
    "id" SERIAL NOT NULL,
    "cotacao_id" INTEGER NOT NULL,
    "seguradora_id" INTEGER NOT NULL,
    "premio" DECIMAL(14,2),
    "status" TEXT NOT NULL DEFAULT 'Pendente',
    "observacao" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cotacao_seguradora_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."municipio" (
    "id" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "uf" CHAR(2) NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "municipio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "integracao_codigo_uk" ON "integracao"."integracao"("codigo");

-- CreateIndex
CREATE INDEX "integracao_tipo_prioridade_ix" ON "integracao"."integracao"("tipo", "ativo", "prioridade");

-- CreateIndex
CREATE INDEX "integracao_log_integracao_ix" ON "integracao"."integracao_log"("integracao_id", "data_hora");

-- CreateIndex
CREATE INDEX "integracao_log_data_hora_ix" ON "integracao"."integracao_log"("data_hora");

-- CreateIndex
CREATE INDEX "consulta_documento_busca_ix" ON "integracao"."consulta_documento"("documento", "nivel", "valido_ate");

-- CreateIndex
CREATE INDEX "consulta_documento_pessoa_ix" ON "integracao"."consulta_documento"("pessoa_id");

-- CreateIndex
CREATE INDEX "consulta_documento_integracao_ix" ON "integracao"."consulta_documento"("integracao_id");

-- CreateIndex
CREATE INDEX "consulta_documento_valido_ate_ix" ON "integracao"."consulta_documento"("valido_ate");

-- CreateIndex
CREATE INDEX "cep_cache_municipio_ix" ON "integracao"."cep_cache"("municipio_id");

-- CreateIndex
CREATE INDEX "cep_cache_consultado_em_ix" ON "integracao"."cep_cache"("consultado_em");

-- CreateIndex
CREATE UNIQUE INDEX "seguradora_nome_uk" ON "app"."seguradora"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "seguradora_cnpj_uk" ON "app"."seguradora"("cnpj");

-- CreateIndex
CREATE UNIQUE INDEX "seguradora_codigo_susep_uk" ON "app"."seguradora"("codigo_susep");

-- CreateIndex
CREATE INDEX "seguradora_integracao_ix" ON "app"."seguradora"("integracao_id");

-- CreateIndex
CREATE INDEX "cotacao_seguradora_seguradora_ix" ON "app"."cotacao_seguradora"("seguradora_id");

-- CreateIndex
CREATE UNIQUE INDEX "cotacao_seguradora_uk" ON "app"."cotacao_seguradora"("cotacao_id", "seguradora_id");

-- CreateIndex
CREATE INDEX "municipio_uf_nome_ix" ON "app"."municipio"("uf", "nome");

-- CreateIndex
CREATE INDEX "apolice_seguradora_ix" ON "app"."apolice"("seguradora_id");

-- AddForeignKey
ALTER TABLE "integracao"."integracao_log" ADD CONSTRAINT "integracao_log_integracao_fk" FOREIGN KEY ("integracao_id") REFERENCES "integracao"."integracao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "integracao"."consulta_documento" ADD CONSTRAINT "consulta_documento_pessoa_fk" FOREIGN KEY ("pessoa_id") REFERENCES "app"."pessoa"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "integracao"."consulta_documento" ADD CONSTRAINT "consulta_documento_integracao_fk" FOREIGN KEY ("integracao_id") REFERENCES "integracao"."integracao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "integracao"."cep_cache" ADD CONSTRAINT "cep_cache_municipio_fk" FOREIGN KEY ("municipio_id") REFERENCES "app"."municipio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_seguradora_fk" FOREIGN KEY ("seguradora_id") REFERENCES "app"."seguradora"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."apolice" ADD CONSTRAINT "apolice_cotacao_seguradora_fk" FOREIGN KEY ("cotacao_id", "seguradora_id") REFERENCES "app"."cotacao_seguradora"("cotacao_id", "seguradora_id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."seguradora" ADD CONSTRAINT "seguradora_integracao_fk" FOREIGN KEY ("integracao_id") REFERENCES "integracao"."integracao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."cotacao_seguradora" ADD CONSTRAINT "cotacao_seguradora_cotacao_fk" FOREIGN KEY ("cotacao_id") REFERENCES "app"."cotacao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "app"."cotacao_seguradora" ADD CONSTRAINT "cotacao_seguradora_seguradora_fk" FOREIGN KEY ("seguradora_id") REFERENCES "app"."seguradora"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;


-- =====================================================================
-- SQL MANUAL (não gerado pelo Prisma)
-- =====================================================================

-- ---------------------------------------------------------------------
-- CHECKs
-- ---------------------------------------------------------------------
ALTER TABLE integracao.integracao
  ADD CONSTRAINT integracao_tipo_ck        CHECK (tipo IN ('CEP', 'CPF', 'CNPJ', 'SEGURADORA')),
  ADD CONSTRAINT integracao_nome_ck        CHECK (btrim(nome) <> ''),
  ADD CONSTRAINT integracao_url_ck         CHECK (base_url ~ '^https?://'),
  ADD CONSTRAINT integracao_ativa_url_ck   CHECK (NOT ativo OR base_url IS NOT NULL),
  ADD CONSTRAINT integracao_prioridade_ck  CHECK (prioridade >= 1),
  ADD CONSTRAINT integracao_timeout_ck     CHECK (timeout_ms BETWEEN 100 AND 120000),
  -- Só o NOME da variável de ambiente, em maiúsculas. Nunca a chave.
  ADD CONSTRAINT integracao_variavel_ck    CHECK (variavel_ambiente ~ '^[A-Z][A-Z0-9_]*$'),
  ADD CONSTRAINT integracao_niveis_ck      CHECK (niveis <@ ARRAY[1, 2, 3]::smallint[]);

COMMENT ON COLUMN integracao.integracao.variavel_ambiente IS 'NOME da variável de ambiente com a chave (ex.: BRASILAPI_TOKEN). A chave em si NUNCA vai para o banco';
COMMENT ON COLUMN integracao.integracao.prioridade        IS '1 = principal; 2, 3... = reservas do mesmo tipo, usadas se a anterior falhar';
COMMENT ON COLUMN integracao.integracao.niveis            IS 'Para CPF/CNPJ: níveis de consulta atendidos (2 = situação cadastral, 3 = dados completos)';

ALTER TABLE integracao.integracao_log
  ADD CONSTRAINT integracao_log_status_ck  CHECK (status_http BETWEEN 100 AND 599),
  ADD CONSTRAINT integracao_log_duracao_ck CHECK (duracao_ms >= 0);
COMMENT ON COLUMN integracao.integracao_log.requisicao IS 'Método, caminho e parâmetros NÃO sensíveis. Nunca tokens, cabeçalhos de autenticação ou CPF completo';

ALTER TABLE integracao.consulta_documento
  ADD CONSTRAINT consulta_documento_tipo_ck  CHECK (tipo IN ('CPF', 'CNPJ')),
  ADD CONSTRAINT consulta_documento_nivel_ck CHECK (nivel BETWEEN 1 AND 3),
  ADD CONSTRAINT consulta_documento_doc_ck   CHECK (
    (tipo = 'CPF'  AND documento ~ '^[0-9]{11}$') OR
    (tipo = 'CNPJ' AND documento ~ '^[0-9A-Z]{12}[0-9]{2}$'));
COMMENT ON COLUMN integracao.consulta_documento.valido_ate IS 'Até quando o resultado pode ser reaproveitado sem nova consulta paga. Vencido = removido pela limpeza';

ALTER TABLE integracao.cep_cache
  ADD CONSTRAINT cep_cache_cep_ck CHECK (cep ~ '^[0-9]{8}$');

ALTER TABLE app.municipio
  ADD CONSTRAINT municipio_ibge_ck CHECK (id BETWEEN 1000000 AND 9999999),
  ADD CONSTRAINT municipio_uf_ck   CHECK (uf ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT municipio_nome_ck CHECK (btrim(nome) <> '');
COMMENT ON COLUMN app.municipio.id IS 'Código IBGE do município (7 dígitos)';

ALTER TABLE app.seguradora
  ADD CONSTRAINT seguradora_nome_ck CHECK (btrim(nome) <> ''),
  ADD CONSTRAINT seguradora_cnpj_ck CHECK (app.cpf_cnpj_valido(cnpj, 'PJ'));

ALTER TABLE app.cotacao_seguradora
  ADD CONSTRAINT cotacao_seguradora_status_ck CHECK (status IN ('Pendente', 'Cotada', 'Recusada')),
  ADD CONSTRAINT cotacao_seguradora_premio_ck CHECK (premio >= 0);
COMMENT ON TABLE app.cotacao_seguradora IS 'Seguradoras consultadas numa cotação; a apólice nasce de uma delas';
COMMENT ON COLUMN app.apolice.seguradora_id IS 'Seguradora emissora. Se houver cotacao_id, tem que ser uma das seguradoras da cotação (FK composta)';

-- ---------------------------------------------------------------------
-- Normaliza CNPJ da seguradora (tira pontuação, maiúsculas), igual à pessoa.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.seguradora_normaliza_cnpj()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.cnpj := upper(regexp_replace(NEW.cnpj, '[^0-9A-Za-z]', '', 'g'));
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_normaliza_cnpj BEFORE INSERT OR UPDATE OF cnpj ON app.seguradora
  FOR EACH ROW EXECUTE FUNCTION app.seguradora_normaliza_cnpj();

-- ---------------------------------------------------------------------
-- atualizado_em automático
-- ---------------------------------------------------------------------
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON integracao.integracao
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.seguradora
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.cotacao_seguradora
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.municipio
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

-- ---------------------------------------------------------------------
-- Limpeza de cache vencido e logs antigos.
--   SELECT * FROM integracao.fn_limpar_cache_e_logs();          -- padrão: 90 / 180 dias
--   SELECT * FROM integracao.fn_limpar_cache_e_logs(30, 365);   -- logs 30 dias, CEP 365
-- SECURITY DEFINER: roda como dono, porque minhacorretora_app não pode apagar
-- integracao_log (só SELECT/INSERT). Chamar 1x por dia (agendador).
-- ---------------------------------------------------------------------
CREATE FUNCTION integracao.fn_limpar_cache_e_logs(p_dias_log integer DEFAULT 90, p_dias_cep integer DEFAULT 180)
RETURNS TABLE (tabela text, removidos bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  n bigint;
BEGIN
  IF p_dias_log IS NULL OR p_dias_log < 1 OR p_dias_cep IS NULL OR p_dias_cep < 1 THEN
    RAISE EXCEPTION 'Dias devem ser >= 1 (log: %, cep: %)', p_dias_log, p_dias_cep;
  END IF;

  DELETE FROM integracao.consulta_documento WHERE valido_ate < now();
  GET DIAGNOSTICS n = ROW_COUNT;
  tabela := 'consulta_documento'; removidos := n; RETURN NEXT;

  DELETE FROM integracao.cep_cache WHERE consultado_em < now() - make_interval(days => p_dias_cep);
  GET DIAGNOSTICS n = ROW_COUNT;
  tabela := 'cep_cache'; removidos := n; RETURN NEXT;

  DELETE FROM integracao.integracao_log WHERE data_hora < now() - make_interval(days => p_dias_log);
  GET DIAGNOSTICS n = ROW_COUNT;
  tabela := 'integracao_log'; removidos := n; RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION integracao.fn_limpar_cache_e_logs(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION integracao.fn_limpar_cache_e_logs(integer, integer) TO minhacorretora_app;

-- ---------------------------------------------------------------------
-- Auditoria: só cadastros. Logs e caches (integracao_log, cep_cache,
-- consulta_documento) ficam de fora: já têm data e usuário.
-- ---------------------------------------------------------------------
SELECT auditoria.fn_habilitar_auditoria('integracao.integracao');
SELECT auditoria.fn_habilitar_auditoria('app.seguradora');
SELECT auditoria.fn_habilitar_auditoria('app.cotacao_seguradora');
SELECT auditoria.fn_habilitar_auditoria('app.municipio');

-- ---------------------------------------------------------------------
-- Permissões. integracao_log é log: aplicação só INCLUI e CONSULTA.
-- (As tabelas novas de app já recebem DML pelo DEFAULT PRIVILEGES.)
-- ---------------------------------------------------------------------
GRANT USAGE ON SCHEMA integracao TO minhacorretora_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES    IN SCHEMA integracao TO minhacorretora_app;
GRANT USAGE, SELECT                  ON ALL SEQUENCES IN SCHEMA integracao TO minhacorretora_app;
REVOKE UPDATE, DELETE, TRUNCATE ON integracao.integracao_log FROM minhacorretora_app;

ALTER DEFAULT PRIVILEGES FOR ROLE minhacorretora IN SCHEMA integracao
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO minhacorretora_app;
ALTER DEFAULT PRIVILEGES FOR ROLE minhacorretora IN SCHEMA integracao
  GRANT USAGE, SELECT ON SEQUENCES TO minhacorretora_app;

-- ---------------------------------------------------------------------
-- Seed das integrações.
-- BrasilAPI e ViaCEP são públicas (sem chave): variavel_ambiente NULL.
-- ---------------------------------------------------------------------
INSERT INTO integracao.integracao (codigo, nome, tipo, base_url, ativo, prioridade, timeout_ms, variavel_ambiente, niveis, observacao) VALUES
  ('viacep_cep',     'ViaCEP',          'CEP',  'https://viacep.com.br/ws',              true,  1, 5000, NULL, NULL,
   'GET {base_url}/{cep}/json/'),
  ('brasilapi_cep',  'BrasilAPI - CEP', 'CEP',  'https://brasilapi.com.br/api/cep/v2',   true,  2, 5000, NULL, NULL,
   'Reserva do ViaCEP. GET {base_url}/{cep}'),
  ('brasilapi_cnpj', 'BrasilAPI - CNPJ','CNPJ', 'https://brasilapi.com.br/api/cnpj/v1',  true,  1, 8000, NULL, ARRAY[2, 3]::smallint[],
   'GET {base_url}/{cnpj}. Suporte a CNPJ alfanumérico ainda não confirmado'),
  ('cpf_pendente',   'CPF - a contratar','CPF', NULL,                                    false, 1, 8000, 'CPF_API_TOKEN', ARRAY[2, 3]::smallint[],
   'Desativada: aguardando contratação do fornecedor de consulta de CPF');
