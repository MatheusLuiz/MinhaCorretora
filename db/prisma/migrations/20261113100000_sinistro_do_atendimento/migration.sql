-- O SINISTRO É DO ATENDIMENTO (usuário, 13/11/2026: "lembre-se o sinistro está para o atendimento,
-- então somente será possível abrir o sinistro por dentro do atendimento ou quando estiver abrindo o
-- atendimento, não à parte").
--
-- app.sinistro: no máximo um por atendimento (atendimento_id único). Aberto junto com o atendimento ou
-- depois, de dentro dele (atendimento em aberto). Guarda a ocorrência, o nº do sinistro na seguradora
-- e a integração (envio direto às seguradoras, futuro).
-- app.atendimento perde tipo / data_ocorrencia / local_ocorrencia / integracao_* (criadas na migration
-- anterior, hoje, sem nenhum dado) — passaram para app.sinistro.
BEGIN;

CREATE TABLE app.sinistro (
  id serial PRIMARY KEY,
  atendimento_id integer NOT NULL REFERENCES app.atendimento (id) ON DELETE CASCADE,
  data_ocorrencia date NOT NULL,
  local_ocorrencia text,
  descricao text,
  numero text,
  integracao_status text,
  integracao_em timestamptz(6),
  usuario_id text NOT NULL REFERENCES auth."user" (id) ON DELETE RESTRICT,
  criado_em timestamptz(6) NOT NULL DEFAULT now(),
  atualizado_em timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT sinistro_atendimento_uk UNIQUE (atendimento_id)
);
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.sinistro FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.sinistro');
COMMENT ON TABLE app.sinistro IS 'Sinistro do atendimento (no máximo um): aberto junto com o atendimento ou de dentro dele';
COMMENT ON COLUMN app.sinistro.numero IS 'Nº do sinistro na seguradora';
COMMENT ON COLUMN app.sinistro.integracao_status IS 'Envio direto à seguradora (futuro); NULL = não enviado';
COMMENT ON COLUMN app.sinistro.usuario_id IS 'Quem abriu o sinistro';

ALTER TABLE app.atendimento
  DROP CONSTRAINT atendimento_sinistro_ck,
  DROP CONSTRAINT atendimento_tipo_ck,
  DROP COLUMN tipo,
  DROP COLUMN data_ocorrencia,
  DROP COLUMN local_ocorrencia,
  DROP COLUMN integracao_status,
  DROP COLUMN integracao_em;
COMMENT ON COLUMN app.atendimento.protocolo IS 'Protocolo do atendimento na seguradora';

COMMIT;
