-- Bradesco Vida, apólice 2578 (usuário, 10/12/2026: "o ideal é ligar por cpf, e a apólice com o certificado"). No portal:
-- Cia 686, sucursal 639, produto "45 - ABS TOTAL PREMIÁVEL" (Acidentes Pessoais individual): cada segurado tem o SEU
-- certificado (no extrato, coluna ENDOSSO) e é o cliente. Como a Zurich 9186275: uma apólice 2578 POR SEGURADO, na ficha
-- dele, ligada pelo CPF — só os que vêm com CPF no extrato (6 de 249 em dez/25–nov/26); os outros ficam sem vínculo.
-- Origem 'extrato' (fora da produção), vigência do 1º pagamento + 1 ano. O ramo "510" da Bradesco = Acidentes pessoais.
DO $$
DECLARE r record; v_id int; n int := 0; v_ramo int := (SELECT id FROM app.ramo WHERE nome = 'Acidentes pessoais');
BEGIN
  IF v_ramo IS NULL THEN RAISE EXCEPTION 'ramo Acidentes pessoais não encontrado'; END IF;
  UPDATE app.comissao_recebida c SET ramo_id = v_ramo
    FROM app.comissao_arquivo f JOIN app.seguradora s ON s.id = f.seguradora_id
   WHERE f.id = c.arquivo_id AND s.nome = 'Bradesco Seguros' AND ltrim(c.apolice, '0') = '2578' AND c.ramo_id IS NULL;
  FOR r IN
    SELECT p.id AS pessoa_id, c.cliente_documento AS doc, min(c.data_recebimento) AS inicio
      FROM app.comissao_recebida c
      JOIN app.comissao_arquivo f ON f.id = c.arquivo_id JOIN app.seguradora s ON s.id = f.seguradora_id
      JOIN app.pessoa p ON p.cpf_cnpj = c.cliente_documento
     WHERE s.nome = 'Bradesco Seguros' AND ltrim(c.apolice, '0') = '2578' AND c.apolice_id IS NULL
       AND nullif(c.cliente_documento, '') IS NOT NULL
     GROUP BY 1, 2
  LOOP
    INSERT INTO app.apolice (pessoa_id, status_apolice_id, inicio_vigencia, fim_vigencia, seguradora_id, tipo_seguro_id,
                             grupo_producao_id, numero, ramo_id, origem)
    VALUES (r.pessoa_id, CASE WHEN r.inicio + interval '1 year' > current_date THEN 2 ELSE 4 END, r.inicio,
            (r.inicio + interval '1 year')::date, (SELECT id FROM app.seguradora WHERE nome = 'Bradesco Vida e Prev'),
            1, 1, '000002578', v_ramo, 'extrato')
    RETURNING id INTO v_id;
    UPDATE app.comissao_recebida c SET apolice_id = v_id
      FROM app.comissao_arquivo f JOIN app.seguradora s ON s.id = f.seguradora_id
     WHERE f.id = c.arquivo_id AND s.nome = 'Bradesco Seguros' AND ltrim(c.apolice, '0') = '2578'
       AND c.cliente_documento = r.doc AND c.apolice_id IS NULL;
    n := n + 1;
  END LOOP;
  RAISE NOTICE '% apólices 2578 criadas', n;
END $$;
