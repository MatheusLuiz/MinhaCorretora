-- Apólice criada a partir do EXTRATO da seguradora (usuário, 04/12/2026: "pode criar desde que tenha certeza que seja a
-- pessoa e atrelado a ela"; "o Quiver nunca tem nada, o real é o que vem da seguradora").
-- Nº de apólice que a seguradora pagou e que não existe no sistema vira apólice de origem 'extrato', SÓ quando todas as
-- linhas daquele nº trazem o MESMO CPF/CNPJ e ele é de UMA pessoa do cadastro (frota com vários segurados, nº sem
-- documento ou documento de duas pessoas ficam de fora). Vigência estimada: do 1º pagamento a 1 ano depois; sem prêmio
-- e sem vendedor. Fica fora da produção dos dashboards e não dá origem ao cliente; quando a apólice chegar pelo
-- Quiver/Teleport com o mesmo nº, a importação de produção a assume (vira a do Quiver).

ALTER TABLE app.apolice DROP CONSTRAINT apolice_origem_ck;
ALTER TABLE app.apolice ADD CONSTRAINT apolice_origem_ck
  CHECK (origem = ANY (ARRAY['sistema'::text, 'quiver'::text, 'teleport'::text, 'quiver_relatorio'::text, 'extrato'::text]));

-- Apólice do extrato não diz de onde o cliente veio.
CREATE OR REPLACE FUNCTION app.apolice_origem_cliente()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  g app.grupo_producao%ROWTYPE;
BEGIN
  IF NEW.origem = 'extrato' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO g FROM app.grupo_producao WHERE id = NEW.grupo_producao_id AND uso_origem;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  UPDATE app.pessoa p
     SET origem_id = g.id,
         origem_loja_id = CASE WHEN g.origem_detalhe = 'loja'
                               THEN coalesce(NEW.loja_id, (SELECT pl.loja_id FROM app.produtor_loja pl WHERE pl.id = NEW.produtor_loja_id)) END,
         origem_pa_credi_id = CASE WHEN g.origem_detalhe = 'pa' THEN NEW.pa_credi_id END
   WHERE p.id = NEW.pessoa_id AND p.origem_id IS NULL;
  RETURN NULL;
END;
$function$;

-- arquivos: só os nºs que têm linha nesses arquivos (null = todos). Devolve quantas apólices criou.
CREATE OR REPLACE FUNCTION app.fn_comissao_criar_apolice_do_extrato(arquivos int[] DEFAULT NULL)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
DECLARE
  r record;
  v_id int;
  n int := 0;
BEGIN
  FOR r IN
    WITH l AS (
      SELECT c.id, f.seguradora_id AS seg_arquivo, btrim(c.apolice) AS apolice, c.cliente_documento AS doc,
             c.ramo_id, c.seguradora AS marca, c.data_recebimento, c.arquivo_id
        FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
       WHERE c.origem = 'extrato' AND c.apolice_id IS NULL
         AND NOT (c.apolice IS NULL OR btrim(c.apolice) IN ('', '0/0') OR c.apolice ~ '^9{7}$')),
    g AS (
      SELECT seg_arquivo, apolice, min(doc) AS doc, min(data_recebimento) AS inicio,
             mode() WITHIN GROUP (ORDER BY ramo_id) FILTER (WHERE ramo_id IS NOT NULL) AS ramo_id,
             mode() WITHIN GROUP (ORDER BY marca) AS marca
        FROM l
       GROUP BY 1, 2
      HAVING count(DISTINCT doc) = 1 AND bool_and(coalesce(doc, '') <> '')
         AND (arquivos IS NULL OR bool_or(arquivo_id = ANY(arquivos))))
    SELECT g.*, p.id AS pessoa_id,
           coalesce((SELECT s.id FROM app.seguradora s
                      WHERE (s.id = g.seg_arquivo OR s.comissao_por_id = g.seg_arquivo)
                        AND translate(upper(s.nome::text), 'ÁÀÃÂÉÊÍÓÔÕÚÇ', 'AAAAEEIOOOUC') = g.marca
                      LIMIT 1), g.seg_arquivo) AS seguradora_id
      FROM g JOIN app.pessoa p ON p.cpf_cnpj = g.doc
     WHERE (SELECT count(*) FROM app.pessoa p2 WHERE p2.cpf_cnpj = g.doc) = 1
  LOOP
    -- ramo: o do extrato; senão o da última apólice do cliente na mesma seguradora; senão não cria.
    r.ramo_id := coalesce(r.ramo_id,
      (SELECT a.ramo_id FROM app.apolice a WHERE a.pessoa_id = r.pessoa_id AND a.seguradora_id = r.seguradora_id
        ORDER BY a.inicio_vigencia DESC LIMIT 1));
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
    UPDATE app.comissao_recebida c SET apolice_id = v_id
      FROM app.comissao_arquivo f
     WHERE f.id = c.arquivo_id AND f.seguradora_id = r.seg_arquivo AND btrim(c.apolice) = r.apolice
       AND c.origem = 'extrato' AND c.apolice_id IS NULL;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$function$;

SELECT app.fn_comissao_criar_apolice_do_extrato();
