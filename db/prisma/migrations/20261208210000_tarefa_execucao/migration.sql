-- TAREFAS AUTOMÁTICAS (usuário, 08/12/2026: "crie a tarefa automática que traga essas informações para mim").
-- app.tarefa: cada tarefa que o sistema roda sozinho (hoje: vendas de veículos do DTWH) e a configuração
-- editável na tela (ligada, horário, até que dia refaz o mês anterior, tentativas, atualização durante o dia). O QUE a tarefa faz é código:
-- tarefa nova nasce numa migration. app.tarefa_execucao: cada execução, com o resumo do que entrou e do que
-- ficou de fora (é log, não é auditada). Tela: Configurações › Sistema › Tarefas automáticas.

BEGIN;

CREATE TABLE app.tarefa (
  codigo             VARCHAR(40)  PRIMARY KEY,
  nome               TEXT         NOT NULL CHECK (btrim(nome) <> ''),
  descricao          TEXT,
  ligada             BOOLEAN      NOT NULL DEFAULT true,
  hora               SMALLINT     NOT NULL DEFAULT 6 CHECK (hora BETWEEN 0 AND 23),
  dias_mes_anterior  SMALLINT     NOT NULL DEFAULT 5 CHECK (dias_mes_anterior BETWEEN 0 AND 28),
  tentativas         SMALLINT     NOT NULL DEFAULT 3 CHECK (tentativas BETWEEN 1 AND 10),
  intervalo_minutos  SMALLINT     NOT NULL DEFAULT 30 CHECK (intervalo_minutos = 0 OR intervalo_minutos BETWEEN 15 AND 240),
  janela_inicio      SMALLINT     NOT NULL DEFAULT 8 CHECK (janela_inicio BETWEEN 0 AND 23),
  janela_fim         SMALLINT     NOT NULL DEFAULT 20 CHECK (janela_fim BETWEEN 1 AND 24),
  criado_em          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  atualizado_em      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT tarefa_janela_ck CHECK (janela_inicio < janela_fim)
);
COMMENT ON TABLE app.tarefa IS 'Tarefas automáticas e a configuração editável na tela (o que fazem é código; tarefa nova nasce numa migration)';
COMMENT ON COLUMN app.tarefa.hora IS 'Roda uma vez por dia a partir desta hora (horário de Brasília)';
COMMENT ON COLUMN app.tarefa.dias_mes_anterior IS 'Até este dia do mês refaz também o mês anterior (0 = nunca)';
COMMENT ON COLUMN app.tarefa.tentativas IS 'Quantas vezes tenta no dia se der erro';
COMMENT ON COLUMN app.tarefa.intervalo_minutos IS 'Atualização durante o dia: a cada N minutos traz de novo o mês atual (0 = só a carga diária). Usuário, 08/12/2026: 30 min, das 8h às 20h';
COMMENT ON COLUMN app.tarefa.janela_inicio IS 'Atualização durante o dia: a partir desta hora';
COMMENT ON COLUMN app.tarefa.janela_fim IS 'Atualização durante o dia: até esta hora (exclusiva)';

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.tarefa FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.tarefa', ARRAY['codigo']);

INSERT INTO app.tarefa (codigo, nome, descricao) VALUES
  ('vendas_veiculos', 'Vendas de veículos (DTWH)', 'Traz as vendas das lojas até ontem para a dashboard Vendas × Seguros');

CREATE TABLE app.tarefa_execucao (
  id          SERIAL       PRIMARY KEY,
  tarefa      VARCHAR(40)  NOT NULL REFERENCES app.tarefa(codigo) ON DELETE CASCADE ON UPDATE CASCADE,
  origem      VARCHAR(12)  NOT NULL CHECK (origem IN ('automatica', 'atualizacao', 'manual')),
  situacao    VARCHAR(12)  NOT NULL DEFAULT 'rodando' CHECK (situacao IN ('rodando', 'concluida', 'erro')),
  usuario_id  TEXT         REFERENCES auth."user"(id) ON DELETE SET NULL ON UPDATE NO ACTION,
  inicio      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  fim         TIMESTAMPTZ,
  resumo      JSONB,
  erro        TEXT
);
CREATE INDEX tarefa_execucao_tarefa_ix ON app.tarefa_execucao (tarefa, inicio DESC);
COMMENT ON TABLE app.tarefa_execucao IS 'Execuções das tarefas automáticas, com o resumo do que entrou e do que ficou de fora';
COMMENT ON COLUMN app.tarefa_execucao.origem IS 'automatica (carga diária) | atualizacao (durante o dia, a cada N minutos) | manual (botão Rodar agora)';

GRANT SELECT, UPDATE ON app.tarefa TO minhacorretora_app;
GRANT SELECT, INSERT, UPDATE ON app.tarefa_execucao TO minhacorretora_app;
GRANT USAGE, SELECT ON SEQUENCE app.tarefa_execucao_id_seq TO minhacorretora_app;

-- Tela (opção do modal Configurações, sem rota) e permissão do administrador.
INSERT INTO acesso.tela (codigo, nome, rota, grupo, ordem)
VALUES ('tarefa', 'Tarefas automáticas', NULL, 'Configurações › Sistema', 793);

INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, false, true, false
  FROM acesso.perfil p CROSS JOIN acesso.tela t
 WHERE p.administrador AND t.codigo = 'tarefa';

COMMIT;
