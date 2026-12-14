-- Comissão recebida → APÓLICE do sistema (usuário, 30/11/2026: "pode fazer esse ajuste de todos que encontrar").
-- O filtro por grupo do comparativo e a aba de comissões do cliente casavam a comissão com a apólice só pelo nº EXATO;
-- os extratos trazem o nº em outro formato (Tokio sem zeros à esquerda, HDI ramo+apólice, Porto Imobiliária
-- sucursal/ramo/apólice, Suhai com o nº que o Quiver guarda só pelo final). A importação do extrato (lib/importacao-
-- comissao.ts, `casa`) passa a gravar aqui a apólice com que casou; os extratos já importados são reprocessados.
ALTER TABLE app.comissao_recebida ADD COLUMN apolice_id int;
ALTER TABLE app.comissao_recebida ADD CONSTRAINT comissao_recebida_apolice_fk
  FOREIGN KEY (apolice_id) REFERENCES app.apolice (id) ON DELETE SET NULL ON UPDATE NO ACTION;
CREATE INDEX comissao_recebida_apolice_ix ON app.comissao_recebida (apolice_id);
COMMENT ON COLUMN app.comissao_recebida.apolice_id IS
  'Apólice do sistema com que a linha casou (extrato: regra de importarExtratos, dentro da seguradora/grupo; Quiver: nº exato). NULL = não achou.';

-- Linhas do QUIVER (baixa / ocorrência): mesma regra de antes (nº exato), a apólice mais recente.
UPDATE app.comissao_recebida c
   SET apolice_id = (SELECT a.id FROM app.apolice a WHERE a.numero = c.apolice ORDER BY a.inicio_vigencia DESC LIMIT 1)
 WHERE c.origem <> 'extrato' AND c.apolice IS NOT NULL;