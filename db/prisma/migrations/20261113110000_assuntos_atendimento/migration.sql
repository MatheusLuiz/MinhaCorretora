-- Assuntos de atendimento e tipos de sinistro PRÉ-CADASTRADOS (usuário, 13/11/2026: "vamos melhorar essa
-- modal de atendimento [...] além de assuntos que não conseguimos pré-cadastrar nas configurações").
--
-- app.assunto_atendimento: lista do campo Assunto (Configurações › Atendimento › Assuntos). abre_sinistro
--   = ao escolher o assunto, a tela já marca "Abrir sinistro neste atendimento" (ex.: Aviso de sinistro).
-- app.tipo_sinistro: lista do tipo do sinistro (Colisão, Roubo...), base para a integração com as seguradoras.
-- app.atendimento.assunto_id (obrigatório) — atendimento.assunto continua como o nome do assunto na
--   abertura (fica no histórico mesmo se o cadastro for renomeado). app.sinistro.tipo_sinistro_id (obrigatório).
BEGIN;

CREATE TABLE app.assunto_atendimento (
  id serial PRIMARY KEY,
  nome citext NOT NULL,
  descricao text,
  abre_sinistro boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT assunto_atendimento_nome_ck CHECK (btrim(nome::text) <> '')
);
CREATE UNIQUE INDEX assunto_atendimento_nome_uk ON app.assunto_atendimento (nome);
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.assunto_atendimento FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.assunto_atendimento');
COMMENT ON TABLE app.assunto_atendimento IS 'Assuntos de atendimento (Configurações › Atendimento › Assuntos)';
COMMENT ON COLUMN app.assunto_atendimento.abre_sinistro IS 'Ao escolher, a tela já marca "Abrir sinistro neste atendimento"';

CREATE TABLE app.tipo_sinistro (
  id serial PRIMARY KEY,
  nome citext NOT NULL,
  descricao text,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tipo_sinistro_nome_ck CHECK (btrim(nome::text) <> '')
);
CREATE UNIQUE INDEX tipo_sinistro_nome_uk ON app.tipo_sinistro (nome);
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.tipo_sinistro FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.tipo_sinistro');
COMMENT ON TABLE app.tipo_sinistro IS 'Tipos de sinistro (Configurações › Atendimento › Tipos de sinistro)';

INSERT INTO app.assunto_atendimento (nome, descricao, abre_sinistro) VALUES
  ('Aviso de sinistro', 'Cliente comunica um sinistro: o atendimento já abre com o sinistro', true),
  ('Acompanhamento de sinistro', 'Andamento de um sinistro já avisado', false),
  ('Assistência 24h', 'Guincho, chaveiro, vidraceiro, socorro', false),
  ('2ª via de boleto / parcela', NULL, false),
  ('Endosso / alteração na apólice', 'Troca de veículo, condutor, endereço, coberturas', false),
  ('Dúvida sobre cobertura', NULL, false),
  ('Cancelamento', NULL, false),
  ('Renovação', NULL, false),
  ('Atualização cadastral', NULL, false),
  ('Reclamação', NULL, false),
  ('Outros', NULL, false);

INSERT INTO app.tipo_sinistro (nome) VALUES
  ('Colisão'), ('Roubo'), ('Furto'), ('Vidros'), ('Incêndio'), ('Alagamento / fenômenos naturais'),
  ('Danos a terceiros'), ('Danos elétricos'), ('Outros');

-- Atendimentos que já existam: assunto de mesmo nome, senão "Outros" (o texto original continua em assunto).
ALTER TABLE app.atendimento ADD COLUMN assunto_id integer
  CONSTRAINT atendimento_assunto_fk REFERENCES app.assunto_atendimento (id) ON DELETE RESTRICT ON UPDATE NO ACTION;
UPDATE app.atendimento a
SET assunto_id = coalesce((SELECT s.id FROM app.assunto_atendimento s WHERE s.nome = a.assunto::citext),
                          (SELECT s.id FROM app.assunto_atendimento s WHERE s.nome = 'Outros'));
ALTER TABLE app.atendimento ALTER COLUMN assunto_id SET NOT NULL;
CREATE INDEX atendimento_assunto_ix ON app.atendimento (assunto_id);
COMMENT ON COLUMN app.atendimento.assunto IS 'Nome do assunto na abertura (histórico; o cadastro é assunto_id)';

ALTER TABLE app.sinistro ADD COLUMN tipo_sinistro_id integer
  CONSTRAINT sinistro_tipo_fk REFERENCES app.tipo_sinistro (id) ON DELETE RESTRICT ON UPDATE NO ACTION;
UPDATE app.sinistro SET tipo_sinistro_id = (SELECT id FROM app.tipo_sinistro WHERE nome = 'Outros');
ALTER TABLE app.sinistro ALTER COLUMN tipo_sinistro_id SET NOT NULL;
CREATE INDEX sinistro_tipo_ix ON app.sinistro (tipo_sinistro_id);

-- Telas do modal Configurações (rota NULL); Administrador com tudo.
INSERT INTO acesso.tela (codigo, nome, rota) VALUES
  ('assunto_atendimento', 'Assuntos de atendimento', NULL),
  ('tipo_sinistro', 'Tipos de sinistro', NULL);
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo IN ('assunto_atendimento', 'tipo_sinistro');

COMMIT;
