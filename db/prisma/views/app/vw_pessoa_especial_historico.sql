SELECT
  x.pessoa_id,
  p.nome AS pessoa,
  x.ocorrido_em,
  x.evento,
  x.ocorrencia_id,
  o.data_ocorrencia,
  o.descricao,
  o.apolice_id,
  x.ocorrencias_ativas,
  (x.ocorrencias_ativas > 0) AS especial_apos_evento
FROM
  (
    (
      (
        SELECT
          e.id,
          e.ocorrencia_id,
          e.pessoa_id,
          e.evento,
          e.ocorrido_em,
          sum(
            CASE
              WHEN (e.evento = 'desativada' :: text) THEN '-1' :: integer
              ELSE 1
            END
          ) OVER (
            PARTITION BY e.pessoa_id
            ORDER BY
              e.ocorrido_em,
              e.id
          ) AS ocorrencias_ativas
        FROM
          app.pessoa_ocorrencia_evento e
      ) x
      JOIN app.pessoa p ON ((p.id = x.pessoa_id))
    )
    JOIN app.pessoa_ocorrencia o ON ((o.id = x.ocorrencia_id))
  );