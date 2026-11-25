-- =====================================================================
-- 0_init - Baseline: estrutura do banco minhacorretora ANTES do Prisma.
-- Gerado com pg_dump --schema-only (schema app) + dados de referência.
-- Contém o que o schema.prisma não representa: CHECKs, triggers,
-- funções, views, índice parcial e comentários.
-- No banco minhacorretora esta migration foi apenas MARCADA como aplicada
-- (prisma migrate resolve --applied 0_init). Em banco novo, ela cria tudo.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS citext   WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;

DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'America/Sao_Paulo');
  -- search_path do banco fica no padrão ("$user", public): sempre use
  -- nomes qualificados (app.pessoa). Um search_path no banco faz o
  -- Prisma enxergar diferenças falsas em DEFAULTs que chamam funções.
  EXECUTE format('ALTER DATABASE %I RESET search_path', current_database());
END $$;
CREATE SCHEMA app;

CREATE FUNCTION app.cpf_cnpj_valido(p_doc text, p_tipo text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    AS $_$
DECLARE
  n    integer;   -- tamanho total (11 ou 14)
  m    integer;   -- quantas posições entram no cálculo do dígito
  k    integer;   -- 1º ou 2º dígito verificador
  i    integer;
  peso integer;
  soma integer;
  dv   integer;
BEGIN
  IF p_tipo = 'PF' THEN
    IF p_doc !~ '^[0-9]{11}$' THEN RETURN false; END IF;
    n := 11;
  ELSIF p_tipo = 'PJ' THEN
    IF p_doc !~ '^[0-9A-Z]{12}[0-9]{2}$' THEN RETURN false; END IF;
    n := 14;
  ELSE
    RETURN false;
  END IF;

  -- Todos os caracteres iguais (000.000.000-00 etc.) passam na conta,
  -- mas não são documentos válidos.
  IF p_doc ~ '^(.)\1*$' THEN RETURN false; END IF;

  FOR k IN 1..2 LOOP
    m    := n - 3 + k;
    soma := 0;
    FOR i IN 1..m LOOP
      IF n = 11 THEN
        peso := m + 2 - i;              -- CPF: 10..2 e depois 11..2
      ELSE
        peso := 2 + ((m - i) % 8);      -- CNPJ: 2..9 da direita p/ esquerda
      END IF;
      -- valor do caractere = código ASCII - 48 (0-9 => 0-9, A => 17 ...)
      soma := soma + (ascii(substr(p_doc, i, 1)) - 48) * peso;
    END LOOP;
    dv := soma % 11;
    dv := CASE WHEN dv < 2 THEN 0 ELSE 11 - dv END;
    IF dv <> ascii(substr(p_doc, m + 1, 1)) - 48 THEN
      RETURN false;
    END IF;
  END LOOP;

  RETURN true;
END;
$_$;

CREATE FUNCTION app.grupo_cliente_padrao() RETURNS integer
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE v_id integer;
BEGIN
  SELECT id INTO v_id FROM app.grupo_cliente WHERE nome = 'Normal';
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Grupo de cliente padrão "Normal" não encontrado.';
  END IF;
  RETURN v_id;
END;
$$;

CREATE FUNCTION app.pessoa_normaliza_cpf_cnpj() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.cpf_cnpj    := upper(regexp_replace(NEW.cpf_cnpj, '[^0-9A-Za-z]', '', 'g'));
  NEW.tipo_pessoa := upper(btrim(NEW.tipo_pessoa));
  RETURN NEW;
END;
$$;

CREATE FUNCTION app.pessoa_ocorrencia_bloqueia_troca_pessoa() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'Não é permitido trocar a pessoa de uma ocorrência. Desative esta e abra outra na pessoa correta.';
END;
$$;

CREATE FUNCTION app.pessoa_ocorrencia_evento_imutavel() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'O histórico de ocorrências não pode ser alterado nem apagado.';
END;
$$;

CREATE FUNCTION app.pessoa_ocorrencia_registra_evento() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO app.pessoa_ocorrencia_evento (ocorrencia_id, pessoa_id, evento)
    VALUES (NEW.id, NEW.pessoa_id, 'aberta');
    IF NOT NEW.ativo THEN
      INSERT INTO app.pessoa_ocorrencia_evento (ocorrencia_id, pessoa_id, evento)
      VALUES (NEW.id, NEW.pessoa_id, 'desativada');
    END IF;
  ELSIF NEW.ativo IS DISTINCT FROM OLD.ativo THEN
    INSERT INTO app.pessoa_ocorrencia_evento (ocorrencia_id, pessoa_id, evento)
    VALUES (NEW.id, NEW.pessoa_id,
            CASE WHEN NEW.ativo THEN 'reativada' ELSE 'desativada' END);
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION app.set_atualizado_em() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.atualizado_em := now();
  RETURN NEW;
END;
$$;

CREATE TABLE app.apolice (
    id integer NOT NULL,
    pessoa_id integer NOT NULL,
    cotacao_id integer,
    status_apolice_id integer NOT NULL,
    tipo_negocio text NOT NULL,
    apolice_anterior_id integer,
    inicio_vigencia date NOT NULL,
    fim_vigencia date NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT apolice_anterior_ck CHECK ((apolice_anterior_id <> id)),
    CONSTRAINT apolice_renovacao_ck CHECK (((tipo_negocio = 'Renovação'::text) = (apolice_anterior_id IS NOT NULL))),
    CONSTRAINT apolice_tipo_negocio_ck CHECK ((tipo_negocio = ANY (ARRAY['Novo'::text, 'Renovação'::text]))),
    CONSTRAINT apolice_vigencia_ck CHECK ((fim_vigencia > inicio_vigencia))
);

COMMENT ON COLUMN app.apolice.apolice_anterior_id IS 'Apólice renovada por esta; obrigatória quando tipo_negocio = Renovação';

ALTER TABLE app.apolice ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.apolice_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.pessoa (
    id integer NOT NULL,
    nome text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    grupo_cliente_id integer DEFAULT app.grupo_cliente_padrao() NOT NULL,
    tipo_pessoa text NOT NULL,
    cpf_cnpj text NOT NULL,
    CONSTRAINT pessoa_cpf_cnpj_ck CHECK (app.cpf_cnpj_valido(cpf_cnpj, tipo_pessoa)),
    CONSTRAINT pessoa_nome_ck CHECK ((btrim(nome) <> ''::text)),
    CONSTRAINT pessoa_tipo_pessoa_ck CHECK ((tipo_pessoa = ANY (ARRAY['PF'::text, 'PJ'::text])))
);

COMMENT ON COLUMN app.pessoa.tipo_pessoa IS 'PF = pessoa física (CPF); PJ = pessoa jurídica (CNPJ)';

COMMENT ON COLUMN app.pessoa.cpf_cnpj IS 'Só números (CNPJ alfanumérico em maiúsculas), sem pontuação';

ALTER TABLE app.pessoa ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.cliente_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.pessoa_ocorrencia_evento (
    id bigint NOT NULL,
    ocorrencia_id integer NOT NULL,
    pessoa_id integer NOT NULL,
    evento text NOT NULL,
    ocorrido_em timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT pessoa_ocorrencia_evento_ck CHECK ((evento = ANY (ARRAY['aberta'::text, 'desativada'::text, 'reativada'::text])))
);

COMMENT ON TABLE app.pessoa_ocorrencia_evento IS 'Histórico imutável de abertura/desativação/reativação de ocorrências';

ALTER TABLE app.pessoa_ocorrencia_evento ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.cliente_ocorrencia_evento_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.pessoa_ocorrencia (
    id integer NOT NULL,
    pessoa_id integer NOT NULL,
    data_ocorrencia date NOT NULL,
    descricao text NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    apolice_id integer,
    CONSTRAINT pessoa_ocorrencia_descricao_ck CHECK ((btrim(descricao) <> ''::text))
);

COMMENT ON TABLE app.pessoa_ocorrencia IS 'Problema no fechamento por culpa da corretora; ocorrência ativa torna o cliente Especial';

COMMENT ON COLUMN app.pessoa_ocorrencia.ativo IS 'false = ocorrência encerrada (o registro é mantido)';

ALTER TABLE app.pessoa_ocorrencia ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.cliente_ocorrencia_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.cotacao (
    id integer NOT NULL,
    pessoa_id integer NOT NULL,
    data date DEFAULT CURRENT_DATE NOT NULL,
    status text DEFAULT 'Em andamento'::text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cotacao_status_ck CHECK ((status = ANY (ARRAY['Em andamento'::text, 'Perdida'::text, 'Fechada'::text])))
);

ALTER TABLE app.cotacao ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.cotacao_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.grupo_cliente (
    id integer NOT NULL,
    nome public.citext NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT grupo_cliente_nome_ck CHECK ((btrim((nome)::text) <> ''::text))
);

COMMENT ON TABLE app.grupo_cliente IS 'Grupo do cliente: Normal, VIP, Diretoria';

ALTER TABLE app.grupo_cliente ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.grupo_cliente_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.grupo_producao (
    id integer NOT NULL,
    nome public.citext NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    observacao text,
    CONSTRAINT grupo_producao_nome_ck CHECK ((btrim((nome)::text) <> ''::text))
);

COMMENT ON TABLE app.grupo_producao IS 'Grupo de produção atribuído ao cliente';

COMMENT ON COLUMN app.grupo_producao.ativo IS 'Inativo = não aparece para novos clientes, mas mantém o histórico';

COMMENT ON COLUMN app.grupo_producao.observacao IS 'Observação livre sobre o grupo (opcional)';

ALTER TABLE app.grupo_producao ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.grupo_producao_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.status_apolice (
    id integer NOT NULL,
    nome public.citext NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT status_apolice_nome_ck CHECK ((btrim((nome)::text) <> ''::text))
);

ALTER TABLE app.status_apolice ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.status_apolice_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE VIEW app.vw_pessoa_especial_historico AS
 SELECT x.pessoa_id,
    p.nome AS pessoa,
    x.ocorrido_em,
    x.evento,
    x.ocorrencia_id,
    o.data_ocorrencia,
    o.descricao,
    o.apolice_id,
    x.ocorrencias_ativas,
    (x.ocorrencias_ativas > 0) AS especial_apos_evento
   FROM ((( SELECT e.id,
            e.ocorrencia_id,
            e.pessoa_id,
            e.evento,
            e.ocorrido_em,
            sum(
                CASE
                    WHEN (e.evento = 'desativada'::text) THEN '-1'::integer
                    ELSE 1
                END) OVER (PARTITION BY e.pessoa_id ORDER BY e.ocorrido_em, e.id) AS ocorrencias_ativas
           FROM app.pessoa_ocorrencia_evento e) x
     JOIN app.pessoa p ON ((p.id = x.pessoa_id)))
     JOIN app.pessoa_ocorrencia o ON ((o.id = x.ocorrencia_id)));

CREATE VIEW app.vw_pessoa_situacao AS
 SELECT p.id AS pessoa_id,
    p.nome AS pessoa,
    p.tipo_pessoa,
    p.cpf_cnpj,
    (g.nome)::text AS grupo,
    (EXISTS ( SELECT 1
           FROM app.pessoa_ocorrencia o
          WHERE ((o.pessoa_id = p.id) AND o.ativo))) AS especial,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM (app.apolice a
                 JOIN app.status_apolice s ON ((s.id = a.status_apolice_id)))
              WHERE ((a.pessoa_id = p.id) AND (s.nome OPERATOR(public.=) 'Vigente'::public.citext)))) THEN 'Cliente ativo'::text
            WHEN (EXISTS ( SELECT 1
               FROM app.cotacao c
              WHERE ((c.pessoa_id = p.id) AND (c.status = 'Em andamento'::text)))) THEN 'Prospect'::text
            WHEN (EXISTS ( SELECT 1
               FROM (app.apolice a
                 JOIN app.status_apolice s ON ((s.id = a.status_apolice_id)))
              WHERE ((a.pessoa_id = p.id) AND (s.nome OPERATOR(public.=) ANY (ARRAY['Vencida'::public.citext, 'Cancelada'::public.citext]))))) THEN 'Ex-cliente'::text
            ELSE 'Sem vínculo'::text
        END AS situacao
   FROM (app.pessoa p
     JOIN app.grupo_cliente g ON ((g.id = p.grupo_cliente_id)));

ALTER TABLE ONLY app.apolice
    ADD CONSTRAINT apolice_id_pessoa_uk UNIQUE (id, pessoa_id);

ALTER TABLE ONLY app.apolice
    ADD CONSTRAINT apolice_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.cotacao
    ADD CONSTRAINT cotacao_id_pessoa_uk UNIQUE (id, pessoa_id);

ALTER TABLE ONLY app.cotacao
    ADD CONSTRAINT cotacao_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.grupo_cliente
    ADD CONSTRAINT grupo_cliente_nome_uk UNIQUE (nome);

ALTER TABLE ONLY app.grupo_cliente
    ADD CONSTRAINT grupo_cliente_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.grupo_producao
    ADD CONSTRAINT grupo_producao_nome_uk UNIQUE (nome);

ALTER TABLE ONLY app.grupo_producao
    ADD CONSTRAINT grupo_producao_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.pessoa
    ADD CONSTRAINT pessoa_cpf_cnpj_uk UNIQUE (cpf_cnpj);

ALTER TABLE ONLY app.pessoa_ocorrencia_evento
    ADD CONSTRAINT pessoa_ocorrencia_evento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.pessoa_ocorrencia
    ADD CONSTRAINT pessoa_ocorrencia_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.pessoa
    ADD CONSTRAINT pessoa_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.status_apolice
    ADD CONSTRAINT status_apolice_nome_uk UNIQUE (nome);

ALTER TABLE ONLY app.status_apolice
    ADD CONSTRAINT status_apolice_pkey PRIMARY KEY (id);

CREATE INDEX apolice_anterior_ix ON app.apolice USING btree (apolice_anterior_id);

CREATE INDEX apolice_cotacao_ix ON app.apolice USING btree (cotacao_id);

CREATE INDEX apolice_pessoa_ix ON app.apolice USING btree (pessoa_id);

CREATE INDEX apolice_status_ix ON app.apolice USING btree (status_apolice_id);

CREATE INDEX cotacao_pessoa_ix ON app.cotacao USING btree (pessoa_id);

CREATE INDEX pessoa_grupo_cliente_ix ON app.pessoa USING btree (grupo_cliente_id);

CREATE INDEX pessoa_ocorrencia_apolice_ix ON app.pessoa_ocorrencia USING btree (apolice_id);

CREATE INDEX pessoa_ocorrencia_ativa_ix ON app.pessoa_ocorrencia USING btree (pessoa_id) WHERE ativo;

CREATE INDEX pessoa_ocorrencia_evento_pessoa_ix ON app.pessoa_ocorrencia_evento USING btree (pessoa_id, ocorrido_em, id);

CREATE INDEX pessoa_ocorrencia_pessoa_ix ON app.pessoa_ocorrencia USING btree (pessoa_id);

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.apolice FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.cotacao FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.grupo_cliente FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.grupo_producao FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.pessoa FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.pessoa_ocorrencia FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.status_apolice FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();

CREATE TRIGGER trg_bloqueia_troca_pessoa BEFORE UPDATE OF pessoa_id ON app.pessoa_ocorrencia FOR EACH ROW WHEN ((new.pessoa_id IS DISTINCT FROM old.pessoa_id)) EXECUTE FUNCTION app.pessoa_ocorrencia_bloqueia_troca_pessoa();

CREATE TRIGGER trg_imutavel BEFORE DELETE OR UPDATE ON app.pessoa_ocorrencia_evento FOR EACH ROW EXECUTE FUNCTION app.pessoa_ocorrencia_evento_imutavel();

CREATE TRIGGER trg_normaliza_cpf_cnpj BEFORE INSERT OR UPDATE OF cpf_cnpj, tipo_pessoa ON app.pessoa FOR EACH ROW EXECUTE FUNCTION app.pessoa_normaliza_cpf_cnpj();

CREATE TRIGGER trg_registra_evento AFTER INSERT OR UPDATE OF ativo ON app.pessoa_ocorrencia FOR EACH ROW EXECUTE FUNCTION app.pessoa_ocorrencia_registra_evento();

ALTER TABLE ONLY app.apolice
    ADD CONSTRAINT apolice_anterior_fk FOREIGN KEY (apolice_anterior_id) REFERENCES app.apolice(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.apolice
    ADD CONSTRAINT apolice_cotacao_fk FOREIGN KEY (cotacao_id, pessoa_id) REFERENCES app.cotacao(id, pessoa_id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.apolice
    ADD CONSTRAINT apolice_pessoa_fk FOREIGN KEY (pessoa_id) REFERENCES app.pessoa(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.apolice
    ADD CONSTRAINT apolice_status_fk FOREIGN KEY (status_apolice_id) REFERENCES app.status_apolice(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.cotacao
    ADD CONSTRAINT cotacao_pessoa_fk FOREIGN KEY (pessoa_id) REFERENCES app.pessoa(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.pessoa
    ADD CONSTRAINT pessoa_grupo_cliente_fk FOREIGN KEY (grupo_cliente_id) REFERENCES app.grupo_cliente(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.pessoa_ocorrencia
    ADD CONSTRAINT pessoa_ocorrencia_apolice_fk FOREIGN KEY (apolice_id, pessoa_id) REFERENCES app.apolice(id, pessoa_id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.pessoa_ocorrencia_evento
    ADD CONSTRAINT pessoa_ocorrencia_evento_ocorrencia_fk FOREIGN KEY (ocorrencia_id) REFERENCES app.pessoa_ocorrencia(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.pessoa_ocorrencia_evento
    ADD CONSTRAINT pessoa_ocorrencia_evento_pessoa_fk FOREIGN KEY (pessoa_id) REFERENCES app.pessoa(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.pessoa_ocorrencia
    ADD CONSTRAINT pessoa_ocorrencia_pessoa_fk FOREIGN KEY (pessoa_id) REFERENCES app.pessoa(id) ON DELETE RESTRICT;

-- Dados de referência
INSERT INTO app.grupo_cliente (id, nome, criado_em, atualizado_em) OVERRIDING SYSTEM VALUE VALUES (1, 'Normal', '2026-11-06 15:47:28.05134-03', '2026-11-06 15:47:28.05134-03') ON CONFLICT DO NOTHING;
INSERT INTO app.grupo_cliente (id, nome, criado_em, atualizado_em) OVERRIDING SYSTEM VALUE VALUES (2, 'VIP', '2026-11-06 15:47:28.05134-03', '2026-11-06 15:47:28.05134-03') ON CONFLICT DO NOTHING;
INSERT INTO app.grupo_cliente (id, nome, criado_em, atualizado_em) OVERRIDING SYSTEM VALUE VALUES (3, 'Diretoria', '2026-11-06 15:47:28.05134-03', '2026-11-06 15:47:28.05134-03') ON CONFLICT DO NOTHING;
INSERT INTO app.grupo_producao (id, nome, ativo, criado_em, atualizado_em, observacao) OVERRIDING SYSTEM VALUE VALUES (1, 'Escritório', true, '2026-11-06 13:06:38.136613-03', '2026-11-06 13:14:09.349311-03', 'Clientes da Corretora Protecta') ON CONFLICT DO NOTHING;
INSERT INTO app.grupo_producao (id, nome, ativo, criado_em, atualizado_em, observacao) OVERRIDING SYSTEM VALUE VALUES (3, 'Teleport - Escritório', true, '2026-11-06 13:06:38.136613-03', '2026-11-06 13:15:30.709058-03', 'Cliente de seguro teleport cadastrado pelo escritorio') ON CONFLICT DO NOTHING;
INSERT INTO app.grupo_producao (id, nome, ativo, criado_em, atualizado_em, observacao) OVERRIDING SYSTEM VALUE VALUES (2, 'Teleport - Loja', true, '2026-11-06 13:06:38.136613-03', '2026-11-06 13:15:43.97739-03', 'Cliente de seguro teleport  cadastrado pelas lojas de carros') ON CONFLICT DO NOTHING;
INSERT INTO app.grupo_producao (id, nome, ativo, criado_em, atualizado_em, observacao) OVERRIDING SYSTEM VALUE VALUES (4, 'Credi', true, '2026-11-06 13:06:38.136613-03', '2026-11-06 14:24:52.920018-03', 'Clientes Credi, que atendem antiga BRF') ON CONFLICT DO NOTHING;
INSERT INTO app.status_apolice (id, nome, criado_em, atualizado_em) OVERRIDING SYSTEM VALUE VALUES (1, 'Pendente', '2026-11-06 16:19:44.418299-03', '2026-11-06 16:19:44.418299-03') ON CONFLICT DO NOTHING;
INSERT INTO app.status_apolice (id, nome, criado_em, atualizado_em) OVERRIDING SYSTEM VALUE VALUES (2, 'Vigente', '2026-11-06 16:19:44.418299-03', '2026-11-06 16:19:44.418299-03') ON CONFLICT DO NOTHING;
INSERT INTO app.status_apolice (id, nome, criado_em, atualizado_em) OVERRIDING SYSTEM VALUE VALUES (3, 'Cancelada', '2026-11-06 16:19:44.418299-03', '2026-11-06 16:19:44.418299-03') ON CONFLICT DO NOTHING;
INSERT INTO app.status_apolice (id, nome, criado_em, atualizado_em) OVERRIDING SYSTEM VALUE VALUES (4, 'Vencida', '2026-11-06 16:19:44.418299-03', '2026-11-06 16:19:44.418299-03') ON CONFLICT DO NOTHING;

-- Ajusta as sequências de identidade após inserir ids explícitos.
SELECT setval(pg_get_serial_sequence('app.grupo_producao', 'id'), (SELECT max(id) FROM app.grupo_producao));
SELECT setval(pg_get_serial_sequence('app.grupo_cliente',  'id'), (SELECT max(id) FROM app.grupo_cliente));
SELECT setval(pg_get_serial_sequence('app.status_apolice', 'id'), (SELECT max(id) FROM app.status_apolice));