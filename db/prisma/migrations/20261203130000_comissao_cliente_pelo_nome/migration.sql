-- Comissão sem apólice no sistema, mas do CLIENTE que existe (usuário, 03/12/2026: "tem o cadastro do cliente mas não
-- tem nenhuma proposta cadastrada"; o relatório "Análise de Produção" por data de cadastro mostrou que 564 nºs dos
-- extratos nem existem no Quiver). A aba Financeiro da ficha mostra a linha ligada à apólice OU com o CPF/CNPJ do
-- cliente (comissao_recebida.cliente_documento); a maioria dos extratos não traz o documento. Esta função preenche o
-- documento pelo NOME do segurado (sem acento/maiúsculas), só em linha sem apólice ligada e sem documento:
--  - nome de UMA pessoa só no sistema → o CPF/CNPJ dela;
--  - nome de várias pessoas que são FILIAIS da mesma empresa (mesma raiz de CNPJ, 8 dígitos: MinhaCorretora SA, Autoplus,
--    concessionárias…) → o CNPJ da matriz (/0001) se existir; senão, o de menor número;
--  - homônimos de CPF (pessoas diferentes) ficam sem.
-- Usada pela importação (services/importacao-comissao.ts, depois das regras de apólice) e aplicada aqui uma vez.
CREATE OR REPLACE FUNCTION app.fn_comissao_documento_pelo_nome(p_arquivos integer[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
AS $function$
DECLARE n integer;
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
  RETURN n;
END $function$;

SELECT app.fn_comissao_documento_pelo_nome();
