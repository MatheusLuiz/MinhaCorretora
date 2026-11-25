-- Comissão das apólices que a regra automática não corrigiu (usuário, 13/11/2026: "ajuste os valores
-- da dashboard de comissão realmente no valor que deveria ser onde aquelas 81 apólices estão erradas").
-- Das 81 da planilha comissao-errada-81-apolices.xlsx, 74 já tinham sido corrigidas (vírgula ÷100) na
-- 20261112090000_correcao_comissao; aqui as que sobraram com valor de referência:
--  - CLIENTE A (Tokio Marine, Vida, doc. 618822): R$ 232,69 → R$ 10,29 (recebida + pendente
--    nos relatórios de comissão do Quiver; o ÷100 automático dava R$ 2,33);
--  - CLIENTE B (Garantia de Saúde, AP, doc. 251650): R$ 1.275,52 → R$ 12,76 (sem prêmio no
--    Quiver; a parcela recebida do mesmo documento veio com o mesmo valor e já foi corrigida ÷100).
-- O valor do Quiver fica em comissao_quiver; "manual" em comissao_correcao protege a correção nas
-- recargas (preencher:comissao só sobrescreve se o Quiver mudar o valor).
BEGIN;

UPDATE app.apolice a
SET comissao_quiver = coalesce(a.comissao_quiver, v.quiver),
    comissao = v.certa,
    comissao_correcao = v.motivo
FROM (VALUES
  (618822::bigint, 232.69::numeric, 10.29::numeric, 'manual (recebida + pendente do Quiver)'),
  (251650::bigint, 1275.52::numeric, 12.76::numeric, 'manual (÷100, igual à parcela recebida)')
) AS v(doc, quiver, certa, motivo)
WHERE a.origem = 'quiver_relatorio' AND a.id_origem = v.doc;

COMMIT;
