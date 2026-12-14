SELECT
  u.id AS usuario_id,
  u.name AS usuario,
  u.email,
  (s.nome) :: text AS setor,
  (p.nome) :: text AS perfil,
  (t.codigo) :: text AS tela_codigo,
  t.nome AS tela,
  t.rota,
  t.grupo,
  t.ordem,
  (
    COALESCE(ptp.pode_visualizar, false)
    OR COALESCE(utp.pode_visualizar, false)
  ) AS pode_visualizar,
  (
    COALESCE(ptp.pode_incluir, false)
    OR COALESCE(utp.pode_incluir, false)
  ) AS pode_incluir,
  (
    COALESCE(ptp.pode_editar, false)
    OR COALESCE(utp.pode_editar, false)
  ) AS pode_editar,
  (
    COALESCE(ptp.pode_excluir, false)
    OR COALESCE(utp.pode_excluir, false)
  ) AS pode_excluir
FROM
  auth."user" u
  LEFT JOIN acesso.perfil p ON ((p.id = u.perfil_id) AND p.ativo)
  LEFT JOIN acesso.setor s ON ((s.id = u.setor_id))
  CROSS JOIN acesso.tela t
  LEFT JOIN acesso.perfil_tela_permissao ptp ON ((ptp.perfil_id = p.id) AND (ptp.tela_id = t.id))
  LEFT JOIN acesso.usuario_tela_permissao utp ON ((utp.usuario_id = u.id) AND (utp.tela_id = t.id))
WHERE
  u.ativo
  AND ((ptp.perfil_id IS NOT NULL) OR (utp.usuario_id IS NOT NULL));
