-- Comissão do extrato ligada pela APÓLICE SEM NÚMERO do cliente (usuário, 03/12/2026, print da um cliente
-- CIESLAK: "tem o cliente, a comissão foi paga, mas não há vínculo"). A apólice veio do Quiver sem número ("sem
-- número", Suhai, 11/11/2026) e o extrato traz o nº 1003112905313: a regra pelo número não tinha com o que casar.
-- Segunda regra, só para a linha que NÃO casou pelo número: apólice SEM número da mesma seguradora (ou das que ela
-- paga), do MESMO segurado (nome sem acento/maiúsculas, ou CPF/CNPJ quando o extrato traz), a de início de vigência
-- mais perto do pagamento. Fica de fora o nº do extrato com mais de um segurado (frota: Zurich 9186275, um endosso por
-- concessionária) — não é a apólice avulsa do cliente. Usada pela importação (services/importacao-comissao.ts) e
-- aplicada aqui uma vez a todas as linhas já importadas.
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
    HAVING count(DISTINCT upper(public.unaccent(btrim(c.cliente)))) = 1
  ),
  casou AS (
    SELECT DISTINCT ON (x.id) x.id, a.id AS apolice_id
      FROM alvo x
      JOIN unicos u ON u.seguradora_id = x.seguradora_id AND u.apolice = x.apolice
      JOIN app.seguradora s ON s.id = x.seguradora_id OR s.comissao_por_id = x.seguradora_id
      JOIN app.apolice a ON a.seguradora_id = s.id AND nullif(btrim(a.numero), '') IS NULL
      JOIN app.pessoa p ON p.id = a.pessoa_id
     WHERE upper(public.unaccent(btrim(p.nome))) = upper(public.unaccent(btrim(x.cliente)))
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

SELECT app.fn_comissao_casar_pelo_cliente();
