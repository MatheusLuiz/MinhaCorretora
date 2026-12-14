-- Bradesco Auto/RE e Bradesco Seguros são a mesma coisa para a comissão (usuário, 02/12/2026): o extrato é um só,
-- o da Bradesco Seguros. Igual a Allianz Vida → Allianz.
UPDATE app.seguradora
   SET comissao_por_id = (SELECT id FROM app.seguradora WHERE nome = 'Bradesco Seguros')
 WHERE nome = 'Bradesco Auto/RE';

DO $$
BEGIN
  IF (SELECT count(*) FROM app.seguradora WHERE nome = 'Bradesco Auto/RE' AND comissao_por_id IS NOT NULL) <> 1 THEN
    RAISE EXCEPTION 'Bradesco Auto/RE não foi ligada à Bradesco Seguros';
  END IF;
END $$;
