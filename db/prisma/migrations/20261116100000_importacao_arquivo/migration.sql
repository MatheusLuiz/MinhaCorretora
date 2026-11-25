-- Arquivos das importações gravadas (usuário, 16/11/2026: "quero poder fazer separadamente, não importar
-- os dois juntos"). Cada importação gravada guarda os relatórios enviados. Importando só o Teleport (ou só
-- o Quiver), o importador usa o último arquivo guardado do OUTRO sistema no mesmo mês para casar as vendas
-- (vendedor do Teleport ↔ apólice do Quiver). Não é auditada (é log, como app.importacao).

BEGIN;

CREATE TABLE "app"."importacao_arquivo" (
    "id" SERIAL NOT NULL,
    "importacao_id" INTEGER NOT NULL,
    "mes" DATE NOT NULL,
    "sistema" VARCHAR(20) NOT NULL,
    "nome" TEXT NOT NULL,
    "conteudo" BYTEA NOT NULL,
    "linhas" INTEGER NOT NULL DEFAULT 0,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "importacao_arquivo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT importacao_arquivo_sistema_ck CHECK (sistema IN ('quiver', 'teleport')),
    CONSTRAINT importacao_arquivo_mes_ck CHECK (extract(day FROM mes) = 1),
    CONSTRAINT "importacao_arquivo_importacao_fk" FOREIGN KEY ("importacao_id") REFERENCES "app"."importacao"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX "importacao_arquivo_mes_ix" ON "app"."importacao_arquivo"("mes", "sistema", "criado_em" DESC);
CREATE INDEX "importacao_arquivo_importacao_ix" ON "app"."importacao_arquivo"("importacao_id");

COMMENT ON TABLE app.importacao_arquivo IS 'Relatórios (CSV) das importações gravadas: o último de cada sistema no mês completa uma importação feita só com o outro';
COMMENT ON COLUMN app.importacao_arquivo.sistema IS 'quiver | teleport (o sistema do modelo que reconheceu o arquivo)';

COMMIT;
