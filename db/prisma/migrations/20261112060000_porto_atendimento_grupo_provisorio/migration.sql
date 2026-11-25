-- PROVISÓRIO (usuário, 12/11/2026): "vamos separar o número da porto atendimento, pode colocar como
-- grupo de produção neste momento para podermos separar, porém futuramente iremos trazer esses para o
-- escritório". Reativa o grupo e o canal "Porto Atendimento" (desativados na migration 42; o canal já
-- aponta para o grupo) e põe o canal nas apólices do grupo do Quiver "PORTO ATENDIMENTO" (só ele) que
-- não passaram pelo Teleport. O trigger trg_grupo_producao recalcula o grupo: Porto Atendimento.
-- O produtor (funcionário "Porto Atendimento") e o tipo (Renovação) não mudam.
--
-- PARA DESFAZER (levar ao Escritório): UPDATE app.apolice SET canal_venda_id = NULL WHERE canal_venda_id =
-- (canal Porto Atendimento); desativar canal e grupo; tirar o canal "porto" do importador.

UPDATE app.grupo_producao SET ativo = true WHERE nome = 'Porto Atendimento' AND uso_producao;

UPDATE app.canal_venda
SET ativo = true,
    grupo_producao_id = (SELECT id FROM app.grupo_producao WHERE nome = 'Porto Atendimento' AND uso_producao)
WHERE nome = 'Porto Atendimento';

UPDATE app.apolice a
SET canal_venda_id = (SELECT id FROM app.canal_venda WHERE nome = 'Porto Atendimento')
WHERE a.grupo_producao_origem = 'PORTO ATENDIMENTO'
  AND a.canal_venda_id IS NULL
  AND a.produtor_loja_id IS NULL
  AND NOT coalesce(a.via_teleport, false);
