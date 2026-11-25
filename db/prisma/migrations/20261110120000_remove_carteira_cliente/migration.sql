-- Remove a carteira do cliente (usuário, 10/11/2026: "para eles não faz sentido";
-- "pode remover a carteira de cliente também do banco de dados").
-- O cliente não tem mais carteira nem grupo de produção: o grupo de produção
-- é só da apólice (apolice.grupo_producao_id, sem mudança).
-- Perde-se a carteira gravada nos clientes (Teleport/Corretora); está no backup.
BEGIN;

-- 1) Cliente: sai a carteira (o índice e a FK saem junto com a coluna)
ALTER TABLE "app"."pessoa" DROP COLUMN "carteira_cliente_id";

-- 2) Cadastro de carteiras (triggers de auditoria e atualizado_em saem junto).
--    O histórico já gravado em auditoria fica.
DROP TABLE "app"."carteira_cliente";

-- 3) Tela de permissão (perfil_tela_permissao sai em cascata)
DELETE FROM acesso.tela WHERE codigo = 'carteira_cliente';

COMMIT;
