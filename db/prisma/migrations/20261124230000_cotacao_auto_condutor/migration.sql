-- OUTROS CONDUTORES do veículo na cotação de Auto (usuário, 24/11/2026: "se tiver condutor ou mais de um
-- condutor, ao selecionar ali deve ser possível cadastrar outros condutores"). O principal continua em
-- cotacao_auto (condutor_e_segurado / condutor_*); aqui ficam os demais que dirigem o veículo — em especial
-- o de 18 a 25 anos que mora com o segurado (jovem_condutor), que as seguradoras pedem para calcular.
BEGIN;

CREATE TABLE app.cotacao_auto_condutor (
  id            SERIAL PRIMARY KEY,
  cotacao_id    INTEGER     NOT NULL REFERENCES app.cotacao_auto(cotacao_id) ON DELETE CASCADE ON UPDATE NO ACTION,
  ordem         SMALLINT    NOT NULL,
  nome          TEXT        NOT NULL CHECK (btrim(nome) <> ''),
  cpf           TEXT        CHECK (cpf ~ '^[0-9]{11}$'),
  nascimento    DATE,
  sexo          TEXT        CHECK (sexo IN ('feminino', 'masculino')),
  estado_civil  TEXT        CHECK (estado_civil IN ('solteiro', 'casado', 'uniao_estavel', 'divorciado', 'viuvo')),
  -- relação com o segurado
  relacao       TEXT        CHECK (relacao IN ('filho', 'conjuge', 'pai_mae', 'irmao', 'outro')),
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cotacao_auto_condutor_ordem_uk UNIQUE (cotacao_id, ordem)
);
COMMENT ON TABLE app.cotacao_auto_condutor IS
  'Outros condutores do veículo da cotação (além do principal em cotacao_auto), ex.: o de 18 a 25 anos que mora com o segurado';

COMMIT;
