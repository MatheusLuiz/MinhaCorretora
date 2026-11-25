-- Ramo do cadastro nas comissões recebidas (usuário, 12/11/2026: filtro de RAMO no dashboard Comparativo,
-- também no gráfico de comissão recebida). Preenchido pelos importadores de comissão com o mesmo de-para
-- da produção (NomeRamo/produto do Quiver → ramo); NULL = ramo que não existe na produção (ex.: Prestamista).
BEGIN;

ALTER TABLE app.comissao_recebida ADD COLUMN ramo_id INTEGER;
CREATE INDEX "comissao_recebida_ramo_ix" ON "app"."comissao_recebida"("ramo_id");
ALTER TABLE app.comissao_recebida ADD CONSTRAINT "comissao_recebida_ramo_fk" FOREIGN KEY ("ramo_id") REFERENCES "app"."ramo"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

COMMENT ON COLUMN app.comissao_recebida.ramo_id IS 'Ramo do cadastro (mesmo de-para da produção); NULL = ramo que não existe na produção (ex.: Prestamista)';

COMMIT;
