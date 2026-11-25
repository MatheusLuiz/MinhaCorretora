-- Quadro de cotações (usuário, 09/11/2026): colunas A renovar › Em cotação ›
-- Aguardando retorno › Fechadas › Perdidas.
--  * Situação nova "Aguardando retorno" (proposta enviada, esperando o cliente).
--    "Em andamento" continua sendo o valor gravado de "Em cotação".
--  * cotacao.apolice_renovada_id: a apólice que esta cotação renova. A coluna
--    "A renovar" lista apólices vigentes perto do fim SEM cotação ligada a elas.
BEGIN;
ALTER TABLE app.cotacao DROP CONSTRAINT cotacao_status_ck;
ALTER TABLE app.cotacao ADD CONSTRAINT cotacao_status_ck CHECK (status IN ('Em andamento', 'Aguardando retorno', 'Fechada', 'Perdida'));
COMMENT ON COLUMN app.cotacao.status IS 'Em andamento (= "Em cotação" na tela), Aguardando retorno (proposta com o cliente), Fechada, Perdida';

ALTER TABLE app.cotacao ADD COLUMN apolice_renovada_id integer;
ALTER TABLE app.cotacao ADD CONSTRAINT cotacao_apolice_renovada_fk FOREIGN KEY (apolice_renovada_id) REFERENCES app.apolice(id) ON DELETE SET NULL;
CREATE INDEX cotacao_apolice_renovada_ix ON app.cotacao (apolice_renovada_id);
COMMENT ON COLUMN app.cotacao.apolice_renovada_id IS 'Apólice que esta cotação renova (coluna "A renovar" do quadro)';
COMMIT;
