-- Grupo Porto (usuário, 24/11/2026: "dentro da porto ela tem mais 3 seguradoras... aqueles 3 não entra
-- daquela forma ali" / "Azul, Itaú, Porto Vida, Mitsui Sumitomo, entra tudo como um só.... porto"):
-- a comissão dessas seguradoras vem no extrato da Porto Seguro. Elas não têm relatório próprio:
-- o sistema de importação delas fica DESABILITADO (ocultar não é remover) e o da Porto cobre as cinco.
BEGIN;

ALTER TABLE app.seguradora ADD COLUMN comissao_por_id INTEGER;
ALTER TABLE app.seguradora ADD CONSTRAINT seguradora_comissao_por_fk
  FOREIGN KEY (comissao_por_id) REFERENCES app.seguradora(id) ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE app.seguradora ADD CONSTRAINT seguradora_comissao_por_ck CHECK (comissao_por_id <> id);
COMMENT ON COLUMN app.seguradora.comissao_por_id IS
  'A comissão desta seguradora vem no extrato de outra (grupo Porto: Azul, Itaú, Porto Vida, Mitsui Sumitomo → Porto Seguro)';

DO $$
DECLARE porto INTEGER;
BEGIN
  SELECT id INTO STRICT porto FROM app.seguradora WHERE nome = 'Porto Seguro';
  UPDATE app.seguradora SET comissao_por_id = porto
   WHERE nome IN ('Azul', 'Itaú', 'Porto Vida', 'Mitsui Sumitomo');
  IF (SELECT count(*) FROM app.seguradora WHERE comissao_por_id = porto) <> 4 THEN
    RAISE EXCEPTION 'grupo Porto: esperava 4 seguradoras';
  END IF;

  UPDATE app.importacao_sistema SET ativo = false,
         descricao = 'Comissão vem no extrato da Porto Seguro (grupo Porto): importar pela Porto Seguro.'
   WHERE seguradora_id IN (SELECT id FROM app.seguradora WHERE comissao_por_id = porto);
  UPDATE app.importacao_modelo SET ativo = false
   WHERE sistema IN (SELECT codigo FROM app.importacao_sistema WHERE seguradora_id IN (SELECT id FROM app.seguradora WHERE comissao_por_id = porto));

  UPDATE app.importacao_sistema
     SET descricao = 'Relatórios de comissão do grupo Porto (Porto Seguro, Azul, Itaú, Porto Vida e Mitsui Sumitomo), baixados do portal da Porto.'
   WHERE seguradora_id = porto;
  UPDATE app.importacao_modelo
     SET descricao = 'Extrato de comissões do grupo Porto: Porto Seguro, Azul, Itaú, Porto Vida e Mitsui Sumitomo entram como um só. As colunas são definidas quando o primeiro relatório for enviado.'
   WHERE sistema = 'seg_' || porto AND tipo = 'comissao';
END $$;

-- Seguradora nova já ligada a outra (comissao_por_id) não ganha sistema próprio.
CREATE OR REPLACE FUNCTION app.trg_seguradora_importacao_sistema() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.comissao_por_id IS NULL THEN
    PERFORM app.fn_importacao_sistema_da_seguradora(NEW.id, NEW.nome::text);
  END IF;
  RETURN NEW;
END $$;

COMMIT;
