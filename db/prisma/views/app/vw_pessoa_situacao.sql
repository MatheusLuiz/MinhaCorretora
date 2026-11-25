WITH base AS (
  SELECT
    p.id,
    p.nome,
    p.tipo_pessoa,
    p.cpf_cnpj,
    p.grupo_cliente_id,
    CASE
      WHEN (
        EXISTS (
          SELECT
            1
          FROM
            (
              app.apolice a
              JOIN app.status_apolice s ON ((s.id = a.status_apolice_id))
            )
          WHERE
            (
              (a.pessoa_id = p.id)
              AND (s.efeito = 'vigente' :: text)
            )
        )
      ) THEN 'apolice_vigente' :: text
      WHEN (
        EXISTS (
          SELECT
            1
          FROM
            (
              app.apolice a
              JOIN app.status_apolice s ON ((s.id = a.status_apolice_id))
            )
          WHERE
            (
              (a.pessoa_id = p.id)
              AND (s.efeito = 'encerrada' :: text)
            )
        )
      ) THEN 'apolice_encerrada' :: text
      ELSE 'sem_apolice' :: text
    END AS regra
  FROM
    app.pessoa p
)
SELECT
  b.id AS pessoa_id,
  b.nome AS pessoa,
  b.tipo_pessoa,
  b.cpf_cnpj,
  (g.nome) :: text AS grupo,
  (
    EXISTS (
      SELECT
        1
      FROM
        app.pessoa_ocorrencia o
      WHERE
        (
          (o.pessoa_id = b.id)
          AND o.ativo
        )
    )
  ) AS especial,
  sc.id AS status_cliente_id,
  (sc.nome) :: text AS situacao,
  b.regra,
  (
    SELECT
      count(*) AS count
    FROM
      app.cotacao c
    WHERE
      (
        (c.pessoa_id = b.id)
        AND (c.status = 'Em andamento' :: text)
      )
  ) AS cotacoes_em_andamento
FROM
  (
    (
      base b
      JOIN app.grupo_cliente g ON ((g.id = b.grupo_cliente_id))
    )
    LEFT JOIN app.status_cliente sc ON (
      (
        (sc.regra = b.regra)
        AND sc.ativo
      )
    )
  );