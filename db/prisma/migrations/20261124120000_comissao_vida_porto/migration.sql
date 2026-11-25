-- Comissões exorbitantes (usuário, 24/11/2026: "veja esses que estão com os valores exorbitantes pode
-- ajustar"). Vida da Porto Seguro com comissão = prêmio líquido (100%): o Quiver trouxe o prêmio no campo
-- da comissão. Nova comissão = prêmio líquido × 25% (taxa histórica de Vida na Porto, 147 apólices de
-- dez/2024 a nov/2026 com lançamento até 50%). Original em comissao_quiver (ocultar não é remover).
-- Fica como está: Embarcação Yelum 60% (sem referência de taxa) e os cartões (fora da produção).
UPDATE app.apolice a
   SET comissao_quiver = coalesce(a.comissao_quiver, a.comissao),
       comissao = round(a.premio_liquido * 0.25, 2),
       comissao_correcao = 'taxa Vida Porto (25%)'
  FROM app.ramo r, app.seguradora s
 WHERE r.id = a.ramo_id AND s.id = a.seguradora_id
   AND r.nome = 'Vida' AND s.nome = 'Porto Seguro'
   AND a.premio_liquido > 0 AND a.comissao >= a.premio_liquido;
