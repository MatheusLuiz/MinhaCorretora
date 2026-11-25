-- Correção dos lançamentos de comissão errados do Quiver (usuário, 12/11/2026: "vamos tratar tudo o que
-- está errado conforme as informações corretas que você tem"). O valor original fica guardado
-- (ocultar não é remover) e a coluna de correção diz como foi corrigido. A mesma regra está nos
-- importadores (backend/src/lib/correcao-comissao.ts), para as próximas cargas.
--
-- Apólice: comissão MAIOR que o prêmio e que, dividida por 100, dá até 40% do prêmio = vírgula fora do
--   lugar (ex.: R$ 108.776,00 num prêmio de R$ 5.438,81 → R$ 1.087,76 = 20%).
-- Comissão recebida: valor > R$ 1.000 e maior que o prêmio da linha → prêmio × percentual da própria
--   linha (ex.: Azul, R$ 20.654.027 = nº da apólice no campo → R$ 1.541,45 × 20% = R$ 308,29); sem
--   prêmio/percentual, vírgula (÷100) se der até R$ 5.000.
BEGIN;

ALTER TABLE app.apolice ADD COLUMN comissao_quiver DECIMAL(14,2), ADD COLUMN comissao_correcao TEXT;
ALTER TABLE app.comissao_recebida ADD COLUMN valor_quiver DECIMAL(14,2), ADD COLUMN correcao TEXT;

COMMENT ON COLUMN app.apolice.comissao_quiver IS 'Comissão como veio do Quiver quando foi corrigida no sistema (senão NULL)';
COMMENT ON COLUMN app.apolice.comissao_correcao IS 'Como a comissão foi corrigida (ex.: vírgula (÷100)); NULL = valor do Quiver';
COMMENT ON COLUMN app.comissao_recebida.valor_quiver IS 'Valor como veio do Quiver quando foi corrigido no sistema (senão NULL)';
COMMENT ON COLUMN app.comissao_recebida.correcao IS 'Como o valor foi corrigido (prêmio × %, vírgula (÷100)); NULL = valor do Quiver';

UPDATE app.apolice a
SET comissao_quiver = a.comissao,
    comissao = round(a.comissao / 100, 2),
    comissao_correcao = 'vírgula (÷100)'
WHERE a.comissao_quiver IS NULL
  AND a.comissao > greatest(coalesce(a.premio_liquido, 0), coalesce(a.premio_total, 0))
  AND a.comissao / 100 <= 0.4 * greatest(coalesce(a.premio_liquido, 0), coalesce(a.premio_total, 0));

UPDATE app.comissao_recebida c
SET valor_quiver = c.valor,
    valor = round(c.premio * c.percentual / 100, 2),
    correcao = 'prêmio × %'
WHERE c.valor_quiver IS NULL AND c.valor > 1000 AND c.valor > coalesce(c.premio, 0)
  AND c.premio > 0 AND c.percentual > 0 AND c.percentual <= 100;

UPDATE app.comissao_recebida c
SET valor_quiver = c.valor,
    valor = round(c.valor / 100, 2),
    correcao = 'vírgula (÷100)'
WHERE c.valor_quiver IS NULL AND c.valor > 1000 AND c.valor > coalesce(c.premio, 0)
  AND c.valor / 100 <= 5000;

COMMIT;
