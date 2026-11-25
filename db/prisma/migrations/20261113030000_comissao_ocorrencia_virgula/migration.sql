-- Créditos de comissão SEM BAIXA (origem 'ocorrencia') com vírgula fora do lugar (usuário, 13/11/2026:
-- "pq ainda continua alto os valores das comissões recebidas?"). O relatório de ocorrências não tem
-- prêmio, então a regra é por LOTE (mesmo dia e seguradora): pelo menos 80% dos valores sem centavos e
-- algum acima de R$ 1.000 → os valores inteiros ÷100. Pegou Porto 06/12/2024 (22), Zurich 06/12/2024 (2)
-- e HDI 02, 07 e 13/01/2025 (17): ex. CLIENTE C R$ 51.208,00 → R$ 512,08 (prêmio R$ 5.120,78).
-- Mesma regra em backend/src/lib/correcao-comissao.ts (corrigirOcorrencias), usada pelo importador.
BEGIN;

WITH lote AS (
  SELECT data_recebimento, seguradora
  FROM app.comissao_recebida
  WHERE origem = 'ocorrencia' AND valor_quiver IS NULL
  GROUP BY 1, 2
  HAVING count(*) FILTER (WHERE valor = trunc(valor)) >= 0.8 * count(*)
     AND max(abs(valor)) FILTER (WHERE valor = trunc(valor)) >= 1000
)
UPDATE app.comissao_recebida c
SET valor_quiver = c.valor, valor = round(c.valor / 100, 2), correcao = 'vírgula (÷100)'
FROM lote l
WHERE c.origem = 'ocorrencia' AND c.valor_quiver IS NULL AND c.valor <> 0 AND c.valor = trunc(c.valor)
  AND c.data_recebimento = l.data_recebimento AND c.seguradora = l.seguradora;

COMMIT;
