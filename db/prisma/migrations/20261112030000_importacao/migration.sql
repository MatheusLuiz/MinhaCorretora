-- Importação de dados pela tela (usuário, 11/11/2026: "vamos criar uma opção de importar dados, e
-- cadastrar os modelos do quiver e teleport"). Configurações › Importação:
--   - Modelos de importação (app.importacao_modelo): o layout de cada relatório aceito — de que sistema
--     é, a coluna que marca o cabeçalho, a coluna da data (mês) e as colunas obrigatórias;
--   - Importar dados (app.importacao): histórico de cada simulação/importação (quem, quando, mês,
--     arquivos, números e o relatório).
BEGIN;

CREATE TABLE "app"."importacao_modelo" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "sistema" VARCHAR(20) NOT NULL,
    "descricao" TEXT,
    "coluna_chave" TEXT NOT NULL,
    "coluna_data" TEXT NOT NULL,
    "colunas_obrigatorias" TEXT,
    "instrucoes" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "importacao_modelo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT importacao_modelo_nome_ck CHECK (btrim(nome::text) <> ''),
    CONSTRAINT importacao_modelo_sistema_ck CHECK (sistema IN ('quiver', 'teleport')),
    CONSTRAINT importacao_modelo_chave_ck CHECK (btrim(coluna_chave) <> ''),
    CONSTRAINT importacao_modelo_data_ck CHECK (btrim(coluna_data) <> '')
);
CREATE UNIQUE INDEX "importacao_modelo_nome_uk" ON "app"."importacao_modelo"("nome");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.importacao_modelo FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.importacao_modelo');
COMMENT ON TABLE app.importacao_modelo IS 'Modelos (layouts) de relatório aceitos na importação de dados: Quiver (produção) e Teleport';
COMMENT ON COLUMN app.importacao_modelo.sistema IS 'quiver = relatório de produção (a base: uma linha por documento); teleport = quem vendeu (produtor de loja/funcionário) e dados do cliente';
COMMENT ON COLUMN app.importacao_modelo.coluna_chave IS 'Coluna que identifica a linha de cabeçalho e o modelo do arquivo';
COMMENT ON COLUMN app.importacao_modelo.coluna_data IS 'Coluna da data (dd/mm/aaaa) que define o mês da importação';
COMMENT ON COLUMN app.importacao_modelo.colunas_obrigatorias IS 'Uma coluna por linha: o arquivo é recusado se faltar alguma';

CREATE TABLE "app"."importacao" (
    "id" SERIAL NOT NULL,
    "mes" DATE NOT NULL,
    "simulacao" BOOLEAN NOT NULL,
    "situacao" VARCHAR(10) NOT NULL,
    "arquivos" JSONB NOT NULL DEFAULT '[]',
    "numeros" JSONB,
    "gravado" JSONB,
    "relatorio" TEXT,
    "erro" TEXT,
    "duracao_ms" INTEGER,
    "usuario_id" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "importacao_pkey" PRIMARY KEY ("id"),
    CONSTRAINT importacao_situacao_ck CHECK (situacao IN ('concluida', 'erro')),
    CONSTRAINT importacao_mes_ck CHECK (extract(day FROM mes) = 1),
    CONSTRAINT "importacao_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE INDEX "importacao_criado_ix" ON "app"."importacao"("criado_em" DESC);
CREATE INDEX "importacao_usuario_ix" ON "app"."importacao"("usuario_id");
COMMENT ON TABLE app.importacao IS 'Histórico das importações de dados (simulações e gravações) feitas pela tela';

-- Telas e permissão do Administrador
INSERT INTO acesso.tela (codigo, nome) VALUES ('importacao', 'Importar dados'), ('importacao_modelo', 'Modelos de importação') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo IN ('importacao', 'importacao_modelo')
ON CONFLICT DO NOTHING;

-- Modelos do Quiver e do Teleport (os relatórios usados de out/2025 a out/2026)
INSERT INTO app.importacao_modelo (nome, sistema, descricao, coluna_chave, coluna_data, colunas_obrigatorias, instrucoes) VALUES
('Quiver - Análise de Produção', 'quiver',
 'Relatório de produção do Quiver (RptAnaliseProducao.CSV): a BASE, uma linha por documento. Entram só as linhas "APÓLICE"; endossos e faturas ficam de fora.',
 'Código do Documento', 'Início de Vigência',
 E'Código do Documento\nTipo documento\nInício de Vigência\nTérmino de Vigência\nCPF/CNPJ\nCliente\nTipo pessoa\nSeguradora (Abreviado)\nApólice\nNome Abreviado do Produto\nRamo\nTipo de Negócio\nSituação\nGrupo de produção\nESTRUTURA DE VENDAS\nPrêmio líq. do seguro',
 E'No Quiver: Relatórios › Análise de Produção. Filtro: início de vigência do dia 1 ao último dia do mês; todos os tipos de documento (apólices, endossos e faturas) e todas as situações (inclusive canceladas). Exportar em CSV.'),
('Teleport - Produção Geral', 'teleport',
 'Relatório de Produção Geral do Teleport: diz quem vendeu (vendedor de loja ou funcionário da corretora), carro 0 km e os dados do cliente. Apólice que só existe no Teleport também entra (menos recusadas e endossos).',
 'Certificado TELEPORT', 'Início de Vigência',
 E'Certificado TELEPORT\nEndosso\nInício de Vigência\nFim de Vigência\nCPF/CNPJ\nNome Civil do Segurado\nSituação\nProdutor\nSubProdutor\nSeguradora\nNúm. da Apólice\nPrêmio Líquido\nPrêmio Total\nTipo\nZero KM',
 E'No Teleport: Relatório de Produção Geral. Filtro: início de vigência no mês, com "Apólices, Endossos e Recusas - Emitidas e Não Emitidas". Exportar em CSV.')
ON CONFLICT (nome) DO NOTHING;

COMMIT;
