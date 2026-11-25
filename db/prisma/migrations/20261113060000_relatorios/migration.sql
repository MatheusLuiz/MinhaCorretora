-- Menu RELATÓRIOS (usuário, 13/11/2026: "crie uma opção de relatórios, ali dentro deve ter clientes,
-- comissão, pendências administrativas"). Uma tela por relatório, para liberar cada um por perfil.
-- Administrador com tudo. Rotas da API: /api/relatorios/<clientes|comissao|pendencias>[/exportar].
BEGIN;

INSERT INTO acesso.tela (codigo, nome, rota) VALUES
  ('relatorio_clientes', 'Relatório de clientes', '/relatorios/clientes'),
  ('relatorio_comissao', 'Relatório de comissão', '/relatorios/comissao'),
  ('relatorio_pendencias', 'Relatório de pendências administrativas', '/relatorios/pendencias')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo IN ('relatorio_clientes', 'relatorio_comissao', 'relatorio_pendencias')
ON CONFLICT DO NOTHING;

COMMIT;
