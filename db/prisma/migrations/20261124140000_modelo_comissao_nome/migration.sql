-- Importar dados (usuário, 24/11/2026: "no sistema era para aparecer somente as seguradoras.... e o
-- modelo fica na opção do modelo"): o sistema é a seguradora e o modelo se chama só "Comissão".
-- O nome do modelo passa a ser único DENTRO do sistema (cada seguradora tem o seu "Comissão").
BEGIN;

DROP INDEX app.importacao_modelo_nome_uk;
CREATE UNIQUE INDEX importacao_modelo_nome_uk ON app.importacao_modelo (sistema, nome);

UPDATE app.importacao_modelo SET nome = 'Comissão' WHERE tipo = 'comissao' AND nome::text LIKE '% - Comissão';

CREATE OR REPLACE FUNCTION app.fn_importacao_sistema_da_seguradora(p_id INTEGER, p_nome TEXT)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.importacao_sistema WHERE seguradora_id = p_id) THEN RETURN; END IF;
  INSERT INTO app.importacao_sistema (codigo, nome, descricao, seguradora_id)
  VALUES ('seg_' || p_id, p_nome,
          'Relatórios de comissão da seguradora ' || p_nome || ', baixados do portal dela.', p_id);
  INSERT INTO app.importacao_modelo (nome, sistema, tipo, descricao, instrucoes)
  VALUES ('Comissão', 'seg_' || p_id, 'comissao',
          'Extrato de comissões da ' || p_nome || '. As colunas são definidas quando o primeiro relatório for enviado.',
          'No portal da ' || p_nome || ': extrato / relatório de comissões dos últimos 3 meses.');
END $$;

COMMIT;
