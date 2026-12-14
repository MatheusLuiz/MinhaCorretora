-- Nome do extrato com uma palavra A MENOS que o do cadastro (usuário, 03/12/2026: "MARIA DA SILVA" do extrato
-- é a mesma "MARIA DA SILVA SOUZA" do cadastro). A regra do nome cortado (20261203190000) só aceitava o corte
-- no meio de uma palavra; agora aceita também no fim de palavra. Continua: nome do extrato com 15+ letras e UMA pessoa
-- só (ou filiais da mesma empresa) cujo nome começa com ele. Na data: Simone (R$ 184,52) e Lizmari (R$ 1,96); Everton
-- fica de fora (dois CPFs com o mesmo nome no cadastro).
CREATE OR REPLACE FUNCTION app.fn_comissao_documento_pelo_nome(p_arquivos integer[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
AS $function$
DECLARE n integer; m integer;
BEGIN
  WITH pessoas AS (
    SELECT upper(public.unaccent(btrim(nome))) AS nome, cpf_cnpj FROM app.pessoa WHERE cpf_cnpj ~ '^[0-9]{11}([0-9]{3})?$'
  ),
  doc AS (
    SELECT nome,
           CASE WHEN count(*) = 1 THEN min(cpf_cnpj)
                -- filiais: todos CNPJ com a mesma raiz → matriz (/0001) ou o menor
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

  -- 2º passo: nome cortado (no meio ou no fim de uma palavra)
  WITH pessoas AS (
    SELECT upper(public.unaccent(btrim(nome))) AS nome, cpf_cnpj FROM app.pessoa WHERE cpf_cnpj ~ '^[0-9]{11}([0-9]{3})?$'
  ),
  cortados AS (
    SELECT DISTINCT upper(public.unaccent(btrim(c.cliente))) AS nome
      FROM app.comissao_recebida c
     WHERE c.origem = 'extrato' AND c.apolice_id IS NULL AND nullif(btrim(c.cliente_documento), '') IS NULL
       AND (p_arquivos IS NULL OR c.arquivo_id = ANY(p_arquivos))
       AND length(btrim(coalesce(c.cliente, ''))) >= 15
  ),
  doc AS (
    SELECT x.nome,
           CASE WHEN count(DISTINCT p.cpf_cnpj) = 1 THEN min(p.cpf_cnpj)
                WHEN bool_and(length(p.cpf_cnpj) = 14) AND count(DISTINCT left(p.cpf_cnpj, 8)) = 1
                  THEN coalesce(min(p.cpf_cnpj) FILTER (WHERE substr(p.cpf_cnpj, 9, 4) = '0001'), min(p.cpf_cnpj))
           END AS cpf_cnpj
      FROM cortados x
      JOIN pessoas p ON left(p.nome, length(x.nome)) = x.nome AND length(p.nome) > length(x.nome)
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

SELECT app.fn_comissao_documento_pelo_nome();
SELECT app.fn_comissao_casar_pelo_cliente();
