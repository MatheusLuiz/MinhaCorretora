-- Atendimentos (usuário, 13/11/2026: "crie agora a opção de atendimentos, dentro dessa opção eu tenho
-- uma opção para listar atendimentos e outra para criar atendimento [...] essa tela terá uma opção de
-- abrir sinistro também que futuramente será integrado diretamente com as seguradoras, lembrando que
-- para abrir o sinistro ou atendimento eu tenho que ter um produto ativado no cliente").
--
-- app.atendimento (já existia para a ficha do cliente, ainda vazia) ganha:
--  - tipo: atendimento | sinistro;
--  - apolice_id: o PRODUTO ATIVO do cliente (apólice de status com efeito "vigente" e fim de vigência
--    >= hoje — conferido no backend ao abrir); FK composta garante que é do mesmo cliente;
--  - status: aberto › em_andamento › concluido | cancelado (+ encerrado_em/por);
--  - sinistro: data e local da ocorrência; protocolo = nº do atendimento/sinistro na seguradora;
--  - integracao_status/integracao_em: reservado para o envio direto às seguradoras (NULL = não enviado).
-- app.atendimento_andamento: histórico do atendimento (texto e/ou mudança de status), imutável.
-- Tela "atendimento" (/atendimentos): grupo Atendimentos do menu.
BEGIN;

ALTER TABLE app.atendimento
  ADD COLUMN tipo text NOT NULL DEFAULT 'atendimento',
  ADD COLUMN apolice_id integer,
  ADD COLUMN status text NOT NULL DEFAULT 'aberto',
  ADD COLUMN data_ocorrencia date,
  ADD COLUMN local_ocorrencia text,
  ADD COLUMN protocolo text,
  ADD COLUMN integracao_status text,
  ADD COLUMN integracao_em timestamptz(6),
  ADD COLUMN encerrado_em timestamptz(6),
  ADD COLUMN encerrado_por text,
  ADD CONSTRAINT atendimento_tipo_ck CHECK (tipo IN ('atendimento', 'sinistro')),
  ADD CONSTRAINT atendimento_status_ck CHECK (status IN ('aberto', 'em_andamento', 'concluido', 'cancelado')),
  ADD CONSTRAINT atendimento_sinistro_ck CHECK (tipo <> 'sinistro' OR data_ocorrencia IS NOT NULL),
  ADD CONSTRAINT atendimento_apolice_fk FOREIGN KEY (apolice_id, pessoa_id) REFERENCES app.apolice (id, pessoa_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT atendimento_encerrado_por_fk FOREIGN KEY (encerrado_por) REFERENCES auth."user" (id) ON DELETE SET NULL ON UPDATE NO ACTION;
CREATE INDEX atendimento_apolice_ix ON app.atendimento (apolice_id);
CREATE INDEX atendimento_status_ix ON app.atendimento (status, data_hora DESC);
COMMENT ON COLUMN app.atendimento.tipo IS 'atendimento ou sinistro';
COMMENT ON COLUMN app.atendimento.apolice_id IS 'Produto ativo do cliente ao abrir (obrigatório nos novos; conferido no backend)';
COMMENT ON COLUMN app.atendimento.status IS 'aberto, em_andamento, concluido, cancelado';
COMMENT ON COLUMN app.atendimento.protocolo IS 'Nº do atendimento/sinistro na seguradora';
COMMENT ON COLUMN app.atendimento.integracao_status IS 'Envio direto à seguradora (futuro); NULL = não enviado';

CREATE TABLE app.atendimento_andamento (
  id serial PRIMARY KEY,
  atendimento_id integer NOT NULL REFERENCES app.atendimento (id) ON DELETE CASCADE,
  data_hora timestamptz(6) NOT NULL DEFAULT now(),
  usuario_id text NOT NULL REFERENCES auth."user" (id) ON DELETE RESTRICT,
  texto text,
  status text,
  CONSTRAINT atendimento_andamento_status_ck CHECK (status IS NULL OR status IN ('aberto', 'em_andamento', 'concluido', 'cancelado')),
  CONSTRAINT atendimento_andamento_vazio_ck CHECK (status IS NOT NULL OR btrim(coalesce(texto, '')) <> '')
);
CREATE INDEX atendimento_andamento_atendimento_ix ON app.atendimento_andamento (atendimento_id, data_hora);
SELECT auditoria.fn_habilitar_auditoria('app.atendimento_andamento');
COMMENT ON TABLE app.atendimento_andamento IS 'Histórico do atendimento: anotação e/ou mudança de status (status = novo status)';

INSERT INTO acesso.tela (codigo, nome, rota) VALUES ('atendimento', 'Atendimentos', '/atendimentos');
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true
FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo = 'atendimento';

COMMIT;
