-- =====================================================================
-- Menu lateral (usuário, 06/11/2026): Início, Dashboard, Clientes
-- (Cotações, Novo cliente, Buscar cliente), Financeiro + Configurações.
-- Só dados: telas e permissões do Administrador.
-- =====================================================================
BEGIN;

-- A tela "pessoa" passa a se chamar Clientes e a morar em /clientes (Buscar cliente).
-- "Novo cliente" (/clientes/novo) usa a MESMA tela com a ação incluir.
UPDATE acesso.tela SET nome = 'Clientes', rota = '/clientes' WHERE codigo = 'pessoa';

INSERT INTO acesso.tela (codigo, nome, rota) VALUES
  ('dashboard',  'Dashboard',  '/dashboard'),
  ('financeiro', 'Financeiro', '/financeiro');

INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true
  FROM acesso.perfil p CROSS JOIN acesso.tela t
 WHERE p.nome = 'Administrador' AND t.codigo IN ('dashboard', 'financeiro');

COMMIT;