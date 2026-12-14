-- Nome com espaço repetido (usuário, 10/12/2026: uma empresa, Mapfre). No cadastro o nome é
-- "EXEMPLO  ENGENHARIA LTDA" (dois espaços) e o extrato traz "EXEMPLO ENGENHARIA LTDA" sem CNPJ: a comparação pelo nome
-- não casava e a comissão ficava sem vínculo, embora a apólice sem número do Quiver exista. Agora o nome é comparado
-- sem acento, em maiúsculas e com os espaços repetidos reduzidos a um (fn_nome_comparar).
CREATE OR REPLACE FUNCTION app.fn_nome_comparar(t text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT upper(public.unaccent(regexp_replace(btrim(t), '\s+', ' ', 'g'))) $$;

CREATE OR REPLACE FUNCTION app.fn_comissao_documento_pelo_nome(p_arquivos integer[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
AS $function$
DECLARE n integer; m integer;
BEGIN
  WITH pessoas AS MATERIALIZED (
    SELECT app.fn_nome_comparar(nome) AS nome, cpf_cnpj FROM app.pessoa WHERE cpf_cnpj ~ '^[0-9]{11}([0-9]{3})?$'
  ),
  doc AS (
    SELECT nome,
           CASE WHEN count(*) = 1 THEN min(cpf_cnpj)
                WHEN bool_and(length(cpf_cnpj) = 14) AND count(DISTINCT left(cpf_cnpj, 8)) = 1
                  THEN coalesce(min(cpf_cnpj) FILTER (WHERE substr(cpf_cnpj, 9, 4) = '0001'), min(cpf_cnpj))
           END AS cpf_cnpj
      FROM pessoas GROUP BY nome
  )
  UPDATE app.comissao_recebida c
     SET cliente_documento = d.cpf_cnpj
    FROM doc d
   WHERE c.origem = 'extrato' AND c.apolice_id IS NULL AND nullif(btrim(c.cliente_documento), '') IS NULL
     AND (p_arquivos IS NULL OR c.arquivo_id = ANY(p_arquivos))
     AND btrim(coalesce(c.cliente, '')) <> ''
     AND d.nome = app.fn_nome_comparar(c.cliente) AND d.cpf_cnpj IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT;

  WITH cortados AS MATERIALIZED (
    SELECT DISTINCT app.fn_nome_comparar(c.cliente) AS nome
      FROM app.comissao_recebida c
     WHERE c.origem = 'extrato' AND c.apolice_id IS NULL AND nullif(btrim(c.cliente_documento), '') IS NULL
       AND (p_arquivos IS NULL OR c.arquivo_id = ANY(p_arquivos))
       AND length(btrim(coalesce(c.cliente, ''))) >= 15
  ),
  pessoas AS MATERIALIZED (
    SELECT app.fn_nome_comparar(nome) AS nome, cpf_cnpj FROM app.pessoa
     WHERE cpf_cnpj ~ '^[0-9]{11}([0-9]{3})?$' AND length(btrim(nome)) > 15
       AND EXISTS (SELECT 1 FROM cortados)
  ),
  doc AS (
    SELECT x.nome,
           CASE WHEN count(DISTINCT p.cpf_cnpj) = 1 THEN min(p.cpf_cnpj)
                WHEN bool_and(length(p.cpf_cnpj) = 14) AND count(DISTINCT left(p.cpf_cnpj, 8)) = 1
                  THEN coalesce(min(p.cpf_cnpj) FILTER (WHERE substr(p.cpf_cnpj, 9, 4) = '0001'), min(p.cpf_cnpj))
           END AS cpf_cnpj
      FROM cortados x
      JOIN pessoas p ON left(p.nome, 15) = left(x.nome, 15)
                    AND left(p.nome, length(x.nome)) = x.nome AND length(p.nome) > length(x.nome)
     GROUP BY x.nome
  )
  UPDATE app.comissao_recebida c
     SET cliente_documento = d.cpf_cnpj
    FROM doc d
   WHERE c.origem = 'extrato' AND c.apolice_id IS NULL AND nullif(btrim(c.cliente_documento), '') IS NULL
     AND (p_arquivos IS NULL OR c.arquivo_id = ANY(p_arquivos))
     AND d.nome = app.fn_nome_comparar(c.cliente) AND d.cpf_cnpj IS NOT NULL;
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $function$;

CREATE OR REPLACE FUNCTION app.fn_comissao_casar_pelo_cliente(p_arquivos integer[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
AS $function$
DECLARE n integer;
BEGIN
  WITH alvo AS (
    SELECT c.id, c.apolice, c.cliente, c.cliente_documento, c.data_recebimento, f.seguradora_id
      FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
     WHERE c.origem = 'extrato' AND c.apolice_id IS NULL
       AND (p_arquivos IS NULL OR c.arquivo_id = ANY(p_arquivos))
       AND c.apolice IS NOT NULL AND btrim(c.apolice) NOT IN ('', '0/0') AND c.apolice !~ '^9{7}$'
       AND btrim(coalesce(c.cliente, '')) <> ''
  ),
  -- nº do extrato com um só segurado em TODOS os extratos da seguradora (frota fica de fora)
  unicos AS (
    SELECT f.seguradora_id, c.apolice
      FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
     WHERE c.origem = 'extrato' AND (f.seguradora_id, c.apolice) IN (SELECT seguradora_id, apolice FROM alvo)
     GROUP BY 1, 2
    HAVING count(DISTINCT app.fn_nome_comparar(c.cliente)) = 1
  ),
  casou AS (
    SELECT DISTINCT ON (x.id) x.id, a.id AS apolice_id
      FROM alvo x
      JOIN unicos u ON u.seguradora_id = x.seguradora_id AND u.apolice = x.apolice
      JOIN app.seguradora s ON s.id = x.seguradora_id OR s.comissao_por_id = x.seguradora_id
      JOIN app.apolice a ON a.seguradora_id = s.id AND nullif(btrim(a.numero), '') IS NULL
      JOIN app.pessoa p ON p.id = a.pessoa_id
     WHERE app.fn_nome_comparar(p.nome) = app.fn_nome_comparar(x.cliente)
        OR (nullif(x.cliente_documento, '') IS NOT NULL
            AND regexp_replace(coalesce(p.cpf_cnpj, ''), '\D', '', 'g') = x.cliente_documento)
     ORDER BY x.id, abs(x.data_recebimento - a.inicio_vigencia)
  )
  UPDATE app.comissao_recebida c SET apolice_id = casou.apolice_id FROM casou WHERE c.id = casou.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  -- ramo da linha sem ramo: o da apólice
  UPDATE app.comissao_recebida c SET ramo_id = a.ramo_id
    FROM app.apolice a
   WHERE a.id = c.apolice_id AND c.ramo_id IS NULL AND c.origem = 'extrato'
     AND (p_arquivos IS NULL OR c.arquivo_id = ANY(p_arquivos));
  RETURN n;
END $function$;

SELECT app.fn_comissao_documento_pelo_nome();
SELECT app.fn_comissao_casar_pelo_cliente();
