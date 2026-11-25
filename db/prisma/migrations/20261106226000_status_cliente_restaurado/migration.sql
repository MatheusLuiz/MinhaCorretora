-- Desfaz a 15 (usuário, 06/11/2026): a regra do status de cliente FICA no banco;
-- só não aparece na tela. Restaura app.status_cliente (estrutura e dados do
-- backup minhacorretora_antes_status_cliente_no_codigo_20261106_200639.dump), a tela
-- de permissão (mesmo id 15, Administrador com tudo) e a view original.
BEGIN;

CREATE TABLE app.status_cliente (
    id integer NOT NULL,
    nome public.citext NOT NULL,
    descricao text,
    regra text,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    atualizado_em timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT status_cliente_pkey PRIMARY KEY (id),
    CONSTRAINT status_cliente_nome_ck CHECK ((btrim((nome)::text) <> ''::text)),
    CONSTRAINT status_cliente_regra_ck CHECK ((regra = ANY (ARRAY['apolice_vigente'::text, 'apolice_encerrada'::text, 'sem_apolice'::text])))
);
CREATE SEQUENCE app.status_cliente_id_seq AS integer OWNED BY app.status_cliente.id;
ALTER TABLE app.status_cliente ALTER COLUMN id SET DEFAULT nextval('app.status_cliente_id_seq'::regclass);
CREATE UNIQUE INDEX status_cliente_nome_uk ON app.status_cliente (nome);
CREATE UNIQUE INDEX status_cliente_regra_uk ON app.status_cliente (regra);
COMMENT ON COLUMN app.status_cliente.regra IS 'apolice_vigente = tem apólice com status de efeito vigente; apolice_encerrada = teve apólice, nenhuma vigente; sem_apolice = nunca teve apólice (cotação em andamento não torna cliente). NULL = status manual. Não aparece na tela (definida pelo sistema).';

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.status_cliente FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.status_cliente');
GRANT SELECT, INSERT, UPDATE, DELETE ON app.status_cliente TO minhacorretora_app;
GRANT USAGE, SELECT ON SEQUENCE app.status_cliente_id_seq TO minhacorretora_app;

INSERT INTO app.status_cliente (id, nome, descricao, regra, ativo, criado_em, atualizado_em) VALUES
  (1, 'Ativo', NULL, 'apolice_vigente', true, '2026-11-06 17:57:17.228552-03', '2026-11-06 20:01:59.003973-03'),
  (2, 'Inativo', 'Já teve apólice, nenhuma vigente hoje', 'apolice_encerrada', true, '2026-11-06 17:57:17.228552-03', '2026-11-06 20:01:37.672364-03');
SELECT setval('app.status_cliente_id_seq', 3, true);

-- View original (a situação vem do status cujo regra bate)
DROP VIEW app.vw_pessoa_situacao;
CREATE VIEW app.vw_pessoa_situacao AS
WITH base AS (
  SELECT p.id, p.nome, p.tipo_pessoa, p.cpf_cnpj, p.grupo_cliente_id,
         CASE
           WHEN EXISTS (SELECT 1 FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
                        WHERE a.pessoa_id = p.id AND s.efeito = 'vigente') THEN 'apolice_vigente'
           WHEN EXISTS (SELECT 1 FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
                        WHERE a.pessoa_id = p.id AND s.efeito = 'encerrada') THEN 'apolice_encerrada'
           ELSE 'sem_apolice'
         END AS regra
  FROM app.pessoa p
)
SELECT b.id AS pessoa_id,
       b.nome AS pessoa,
       b.tipo_pessoa,
       b.cpf_cnpj,
       g.nome::text AS grupo,
       EXISTS (SELECT 1 FROM app.pessoa_ocorrencia o WHERE o.pessoa_id = b.id AND o.ativo) AS especial,
       sc.id AS status_cliente_id,
       sc.nome::text AS situacao,
       b.regra,
       (SELECT count(*) FROM app.cotacao c WHERE c.pessoa_id = b.id AND c.status = 'Em andamento') AS cotacoes_em_andamento
FROM base b
JOIN app.grupo_cliente g ON g.id = b.grupo_cliente_id
LEFT JOIN app.status_cliente sc ON sc.regra = b.regra AND sc.ativo;
GRANT SELECT ON app.vw_pessoa_situacao TO minhacorretora_app;

-- Tela de permissão (mesmo id de antes) e permissão do Administrador
INSERT INTO acesso.tela (id, codigo, nome, rota, criado_em, atualizado_em)
VALUES (15, 'status_cliente', 'Status de cliente', NULL, '2026-11-06 17:57:17.228552-03', '2026-11-06 17:57:17.228552-03');
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, 15, true, true, true, true FROM acesso.perfil p WHERE p.nome = 'Administrador';

COMMIT;