-- Um sistema de importação por SEGURADORA, cada um com o modelo "Comissão" (usuário, 24/11/2026: "para
-- cada seguradora, crie no modelo de importação o nome da seguradora, e o modelo coloque como comissão...
-- vou baixar manualmente o que for vendo destes últimos 3 meses em cada seguradora").
-- As colunas do modelo de comissão ficam vazias até chegar o primeiro relatório de cada seguradora.
BEGIN;

-- ── Sistema ligado à seguradora ──
ALTER TABLE app.importacao_sistema ADD COLUMN seguradora_id INTEGER;
ALTER TABLE app.importacao_sistema ADD CONSTRAINT importacao_sistema_seguradora_uk UNIQUE (seguradora_id);
ALTER TABLE app.importacao_sistema ADD CONSTRAINT importacao_sistema_seguradora_fk
  FOREIGN KEY (seguradora_id) REFERENCES app.seguradora(id) ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE app.importacao_sistema DROP CONSTRAINT importacao_sistema_codigo_ck;
ALTER TABLE app.importacao_sistema ADD CONSTRAINT importacao_sistema_codigo_ck CHECK (
  (seguradora_id IS NULL AND codigo IN ('quiver', 'teleport'))
  OR (seguradora_id IS NOT NULL AND codigo = 'seg_' || seguradora_id));
COMMENT ON COLUMN app.importacao_sistema.seguradora_id IS
  'Seguradora dona do sistema (relatórios de comissão do portal dela); NULL = Quiver / Teleport';

-- ── Tipo do modelo; colunas opcionais no de comissão ──
ALTER TABLE app.importacao_modelo ADD COLUMN tipo VARCHAR(10) NOT NULL DEFAULT 'producao';
ALTER TABLE app.importacao_modelo ADD CONSTRAINT importacao_modelo_tipo_ck CHECK (tipo IN ('producao', 'comissao'));
ALTER TABLE app.importacao_modelo DROP CONSTRAINT importacao_modelo_sistema_ck; -- a FK para importacao_sistema basta
ALTER TABLE app.importacao_modelo ALTER COLUMN coluna_chave DROP NOT NULL;
ALTER TABLE app.importacao_modelo ALTER COLUMN coluna_data DROP NOT NULL;
ALTER TABLE app.importacao_modelo ADD CONSTRAINT importacao_modelo_colunas_ck CHECK (
  tipo = 'comissao' OR (coluna_chave IS NOT NULL AND coluna_data IS NOT NULL));
COMMENT ON COLUMN app.importacao_modelo.tipo IS 'producao | comissao';

-- ── Cria sistema + modelo "Comissão" de uma seguradora (se ainda não houver) ──
CREATE OR REPLACE FUNCTION app.fn_importacao_sistema_da_seguradora(p_id INTEGER, p_nome TEXT)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.importacao_sistema WHERE seguradora_id = p_id) THEN RETURN; END IF;
  INSERT INTO app.importacao_sistema (codigo, nome, descricao, seguradora_id)
  VALUES ('seg_' || p_id, p_nome,
          'Relatórios de comissão da seguradora ' || p_nome || ', baixados do portal dela.', p_id);
  INSERT INTO app.importacao_modelo (nome, sistema, tipo, descricao, instrucoes)
  VALUES (p_nome || ' - Comissão', 'seg_' || p_id, 'comissao',
          'Extrato de comissões da ' || p_nome || '. As colunas são definidas quando o primeiro relatório for enviado.',
          'No portal da ' || p_nome || ': extrato / relatório de comissões dos últimos 3 meses.');
END $$;

SELECT app.fn_importacao_sistema_da_seguradora(id, nome::text) FROM app.seguradora ORDER BY id;

-- Seguradora nova ganha o sistema e o modelo na hora.
CREATE OR REPLACE FUNCTION app.trg_seguradora_importacao_sistema() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM app.fn_importacao_sistema_da_seguradora(NEW.id, NEW.nome::text);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_seguradora_importacao_sistema AFTER INSERT ON app.seguradora
  FOR EACH ROW EXECUTE FUNCTION app.trg_seguradora_importacao_sistema();

COMMIT;
