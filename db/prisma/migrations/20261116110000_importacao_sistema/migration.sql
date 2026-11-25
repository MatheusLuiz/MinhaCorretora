-- Sistemas de importação (usuário, 16/11/2026: "na tela Configurações › Importação › Modelos de importação,
-- separar por abas Dados (do sistema) e Modelos (lista dos relatórios)"). A tela lista os SISTEMAS
-- (Quiver, Teleport); cada um abre com as abas Dados (nome e descrição) e Modelos (os relatórios dele).
-- O código (quiver | teleport) é o que o importador conhece: não se cria sistema pela tela, só se edita.

BEGIN;

CREATE TABLE "app"."importacao_sistema" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nome" CITEXT NOT NULL,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "importacao_sistema_pkey" PRIMARY KEY ("id"),
    CONSTRAINT importacao_sistema_codigo_ck CHECK (codigo IN ('quiver', 'teleport')),
    CONSTRAINT importacao_sistema_nome_ck CHECK (btrim(nome::text) <> '')
);

CREATE UNIQUE INDEX "importacao_sistema_codigo_uk" ON "app"."importacao_sistema"("codigo");
CREATE UNIQUE INDEX "importacao_sistema_nome_uk" ON "app"."importacao_sistema"("nome");

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.importacao_sistema FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.importacao_sistema');

COMMENT ON TABLE app.importacao_sistema IS 'Sistemas de onde vêm os relatórios da importação (Quiver, Teleport): dados do sistema; os layouts ficam em importacao_modelo';
COMMENT ON COLUMN app.importacao_sistema.codigo IS 'quiver | teleport: o que o importador conhece (fixo)';

INSERT INTO app.importacao_sistema (codigo, nome, descricao) VALUES
('quiver', 'Quiver',
 'Sistema da corretora. O relatório de produção é a BASE da importação: uma linha por documento (apólice), com cliente, seguradora, ramo, vigência, prêmio, comissão e grupo de produção.'),
('teleport', 'Teleport',
 'Sistema das vendas de seguro nas lojas. Diz quem vendeu (vendedor de loja ou funcionário da corretora), se o carro é 0 km e completa os dados do cliente. Venda que só existe no Teleport também entra.');

-- O sistema do modelo passa a apontar para o cadastro (o código continua o mesmo).
ALTER TABLE app.importacao_modelo
  ADD CONSTRAINT importacao_modelo_sistema_fk FOREIGN KEY (sistema) REFERENCES app.importacao_sistema (codigo) ON DELETE RESTRICT ON UPDATE NO ACTION;

COMMIT;
