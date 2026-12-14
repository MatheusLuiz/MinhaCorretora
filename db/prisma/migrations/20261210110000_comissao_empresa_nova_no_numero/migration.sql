-- Empresa nova num nº que já tem apólices por empresa (usuário, 10/12/2026). A importação liga pelo nº e, sem apólice do
-- CNPJ da linha, pegava a de OUTRA empresa do mesmo nº. Agora (services/importacao-comissao.ts) a apólice criada pelo
-- extrato só recebe linha do mesmo CPF/CNPJ; a linha da empresa nova fica sem apólice e esta função cria a dela, no ramo
-- Empresarial quando o nº já tem apólice de outra empresa (como a 9186275 da Zurich).
CREATE OR REPLACE FUNCTION app.fn_comissao_criar_apolice_do_extrato(arquivos int[] DEFAULT NULL)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
DECLARE
  r record;
  v_id int;
  n int := 0;
BEGIN
  -- linha sem ramo da seguradora que tem ramo padrão (Suhai: só Auto)
  UPDATE app.comissao_recebida c SET ramo_id = s.ramo_padrao_id
    FROM app.comissao_arquivo f JOIN app.seguradora s ON s.id = f.seguradora_id
   WHERE f.id = c.arquivo_id AND c.ramo_id IS NULL AND s.ramo_padrao_id IS NOT NULL AND c.origem = 'extrato'
     AND (arquivos IS NULL OR c.arquivo_id = ANY(arquivos));
  FOR r IN
    WITH l AS (
      SELECT c.id, f.seguradora_id AS seg_arquivo, btrim(c.apolice) AS apolice, c.cliente_documento AS doc,
             c.ramo_id, c.seguradora AS marca, c.data_recebimento, c.arquivo_id
        FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
       WHERE c.origem = 'extrato' AND c.apolice_id IS NULL
         AND NOT (c.apolice IS NULL OR btrim(c.apolice) IN ('', '0/0') OR c.apolice ~ '^9{7}$')),
    nro AS (
      SELECT seg_arquivo, apolice, count(DISTINCT doc) AS ndoc
        FROM l
       GROUP BY 1, 2
      HAVING bool_and(coalesce(doc, '') <> '')
         AND (arquivos IS NULL OR bool_or(arquivo_id = ANY(arquivos)))),
    g AS (
      SELECT l.seg_arquivo, l.apolice, l.doc, nro.ndoc > 1 AS frota, min(l.data_recebimento) AS inicio,
             mode() WITHIN GROUP (ORDER BY l.ramo_id) FILTER (WHERE l.ramo_id IS NOT NULL) AS ramo_id,
             mode() WITHIN GROUP (ORDER BY l.marca) AS marca
        FROM l JOIN nro USING (seg_arquivo, apolice)
       GROUP BY 1, 2, 3, 4)
    SELECT g.*, p.id AS pessoa_id,
           coalesce((SELECT s.id FROM app.seguradora s
                      WHERE (s.id = g.seg_arquivo OR s.comissao_por_id = g.seg_arquivo)
                        AND translate(upper(s.nome::text), 'ÁÀÃÂÉÊÍÓÔÕÚÇ', 'AAAAEEIOOOUC') = g.marca
                      LIMIT 1), g.seg_arquivo) AS seguradora_id
      FROM g JOIN app.pessoa p ON p.cpf_cnpj = g.doc
     WHERE (SELECT count(*) FROM app.pessoa p2 WHERE p2.cpf_cnpj = g.doc) = 1
  LOOP
    -- ramo: o do extrato; senão Empresarial (nº de várias empresas); senão o da última apólice do cliente na mesma
    -- seguradora; senão o ramo padrão da seguradora; senão não cria.
    r.ramo_id := coalesce(r.ramo_id,
      CASE WHEN r.frota OR EXISTS (SELECT 1 FROM app.apolice a JOIN app.pessoa p ON p.id = a.pessoa_id
                                    WHERE a.numero = r.apolice AND a.origem = 'extrato' AND a.seguradora_id = r.seguradora_id
                                      AND p.cpf_cnpj <> r.doc)
           THEN (SELECT id FROM app.ramo WHERE nome = 'Empresarial') END,
      (SELECT a.ramo_id FROM app.apolice a WHERE a.pessoa_id = r.pessoa_id AND a.seguradora_id = r.seguradora_id
        ORDER BY a.inicio_vigencia DESC LIMIT 1),
      (SELECT s.ramo_padrao_id FROM app.seguradora s WHERE s.id IN (r.seguradora_id, r.seg_arquivo) AND s.ramo_padrao_id IS NOT NULL LIMIT 1));
    CONTINUE WHEN r.ramo_id IS NULL;
    INSERT INTO app.apolice (pessoa_id, status_apolice_id, inicio_vigencia, fim_vigencia, seguradora_id, tipo_seguro_id,
                             grupo_producao_id, numero, ramo_id, origem)
    VALUES (r.pessoa_id,
            CASE WHEN r.inicio + interval '1 year' > current_date THEN 2 ELSE 4 END,  -- Vigente / Vencida
            r.inicio, (r.inicio + interval '1 year')::date, r.seguradora_id,
            CASE WHEN EXISTS (SELECT 1 FROM app.apolice a WHERE a.pessoa_id = r.pessoa_id
                                 AND a.seguradora_id = r.seguradora_id AND a.inicio_vigencia < r.inicio)
                 THEN 2 ELSE 1 END,  -- Renovação / Seguro novo
            1, r.apolice, r.ramo_id, 'extrato')
    RETURNING id INTO v_id;
    UPDATE app.comissao_recebida c SET apolice_id = v_id,
           ramo_id = coalesce(c.ramo_id, r.ramo_id)
      FROM app.comissao_arquivo f
     WHERE f.id = c.arquivo_id AND f.seguradora_id = r.seg_arquivo AND btrim(c.apolice) = r.apolice
       AND c.cliente_documento = r.doc AND c.origem = 'extrato' AND c.apolice_id IS NULL;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$function$;

