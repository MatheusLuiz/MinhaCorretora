-- A comissão da ALLIANZ VIDA vem no extrato da Allianz (26/11/2026: apólices 5177202661910020222, 5177202461930011113…
-- da Allianz Vida aparecem no "comissoes-pagas.pdf" da Allianz). Igual ao grupo Porto (migration 73): entra como um só.
UPDATE app.seguradora
   SET comissao_por_id = (SELECT id FROM app.seguradora WHERE nome = 'Allianz')
 WHERE nome = 'Allianz Vida';
