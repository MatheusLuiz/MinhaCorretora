SELECT
  u.id AS usuario_id,
  u.name AS usuario,
  u.email,
  (s.nome) :: text AS setor,
  (p.nome) :: text AS perfil,
  (t.codigo) :: text AS tela_codigo,
  t.nome AS tela,
  t.rota,
  ptp.pode_visualizar,
  ptp.pode_incluir,
  ptp.pode_editar,
  ptp.pode_excluir
FROM
  (
    (
      (
        (
          auth."user" u
          JOIN acesso.perfil p ON (
            (
              (p.id = u.perfil_id)
              AND p.ativo
            )
          )
        )
        JOIN acesso.perfil_tela_permissao ptp ON ((ptp.perfil_id = p.id))
      )
      JOIN acesso.tela t ON ((t.id = ptp.tela_id))
    )
    LEFT JOIN acesso.setor s ON ((s.id = u.setor_id))
  )
WHERE
  u.ativo;