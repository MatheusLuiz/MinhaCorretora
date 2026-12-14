-- Importação de produção lenta (usuário, 07/12/2026: "está demorando demais para carregar o arquivo do teleport"):
-- no fim da importação o sistema religa as comissões dos extratos às apólices, e esta função levava ~6,5 min só na
-- Porto. Causa: no 2º passo (nome cortado) o CTE "pessoas" era refeito a cada comparação — unaccent() de cada pessoa
-- para cada nome do extrato. Agora os CTEs são MATERIALIZED (unaccent uma vez só) e a junção filtra antes pelas
-- 15 primeiras letras. Mesma regra e mesmo resultado (conferido em 07/12/2026: 173 linhas iguais); Porto 393 s → 5 s.
CREATE OR REPLACE FUNCTION app.fn_comissao_documento_pelo_nome(p_arquivos integer[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
AS $function$
DECLARE n integer; m integer;
BEGIN
  WITH pessoas AS MATERIALIZED (
    SELECT upper(public.unaccent(btrim(nome))) AS nome, cpf_cnpj FROM app.pessoa WHERE cpf_cnpj ~ '^[0-9]{11}([0-9]{3})?$'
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
     AND d.nome = upper(public.unaccent(btrim(c.cliente))) AND d.cpf_cnpj IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT;

  WITH cortados AS MATERIALIZED (
    SELECT DISTINCT upper(public.unaccent(btrim(c.cliente))) AS nome
      FROM app.comissao_recebida c
     WHERE c.origem = 'extrato' AND c.apolice_id IS NULL AND nullif(btrim(c.cliente_documento), '') IS NULL
       AND (p_arquivos IS NULL OR c.arquivo_id = ANY(p_arquivos))
       AND length(btrim(coalesce(c.cliente, ''))) >= 15
  ),
  pessoas AS MATERIALIZED (
    SELECT upper(public.unaccent(btrim(nome))) AS nome, cpf_cnpj FROM app.pessoa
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
     AND d.nome = upper(public.unaccent(btrim(c.cliente))) AND d.cpf_cnpj IS NOT NULL;
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $function$;
