-- Usuário, 11/11/2026: VIP volta a ser GRUPO (de origem) e a caixinha que era VIP vira ESPECIAL:
-- uma vez marcado, o cliente fica Especial para sempre (não desmarca), com o MOTIVO, quando e quem
-- marcou — aparece no histórico do cliente (aba Atendimento).

-- VIP volta como grupo de origem; quem estava marcado VIP vai para ele (Diretoria 1 / Diretoria 2 vencem).
INSERT INTO app.grupo_cliente (nome, descricao)
VALUES ('VIP', 'Cliente VIP: fica fora da lista de renovação que vai para a Porto Atendimento')
ON CONFLICT (nome) DO UPDATE SET ativo = true;
UPDATE app.pessoa p SET grupo_cliente_id = (SELECT id FROM app.grupo_cliente WHERE nome = 'VIP')
  FROM app.grupo_cliente g
 WHERE g.id = p.grupo_cliente_id AND p.vip AND g.nome NOT IN ('Diretoria 1', 'Diretoria 2');
ALTER TABLE app.pessoa DROP COLUMN vip;
COMMENT ON TABLE app.grupo_cliente IS 'Grupo de ORIGEM do cliente: Escritório (padrão), Loja, Credi, Diretoria 1, Diretoria 2, VIP';

-- Especial
ALTER TABLE app.pessoa
  ADD COLUMN especial boolean NOT NULL DEFAULT false,
  ADD COLUMN especial_motivo text,
  ADD COLUMN especial_em timestamptz,
  ADD COLUMN especial_usuario_id text REFERENCES auth."user"(id) ON DELETE SET NULL ON UPDATE NO ACTION,
  ADD CONSTRAINT pessoa_especial_ck CHECK (especial = (especial_motivo IS NOT NULL AND btrim(especial_motivo) <> '' AND especial_em IS NOT NULL));
COMMENT ON COLUMN app.pessoa.especial IS 'Cliente Especial: uma vez marcado não desmarca (trigger trg_especial)';
COMMENT ON COLUMN app.pessoa.especial_motivo IS 'Por que foi marcado Especial (não muda depois)';
COMMENT ON COLUMN app.pessoa.especial_em IS 'Quando foi marcado Especial';
COMMENT ON COLUMN app.pessoa.especial_usuario_id IS 'Quem marcou (current_setting app.usuario_id)';

CREATE FUNCTION app.trg_especial() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.especial THEN
    -- Marcado uma vez, fica: não desmarca e o motivo / data / quem não mudam.
    IF NOT NEW.especial OR NEW.especial_motivo IS DISTINCT FROM OLD.especial_motivo
       OR NEW.especial_em IS DISTINCT FROM OLD.especial_em OR NEW.especial_usuario_id IS DISTINCT FROM OLD.especial_usuario_id THEN
      RAISE EXCEPTION 'Cliente Especial não pode ser desmarcado nem ter o motivo alterado.';
    END IF;
  ELSIF NEW.especial THEN
    NEW.especial_motivo := btrim(NEW.especial_motivo);
    NEW.especial_em := coalesce(NEW.especial_em, now());
    NEW.especial_usuario_id := coalesce(NEW.especial_usuario_id, nullif(current_setting('app.usuario_id', true), ''));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_especial BEFORE INSERT OR UPDATE ON app.pessoa FOR EACH ROW EXECUTE FUNCTION app.trg_especial();
CREATE INDEX pessoa_especial_usuario_ix ON app.pessoa (especial_usuario_id);

-- A view de situação passa a dizer Especial pela marcação (antes: ocorrência ativa).
CREATE OR REPLACE VIEW app.vw_pessoa_situacao AS
 WITH base AS (
         SELECT p.id, p.nome, p.tipo_pessoa, p.cpf_cnpj, p.grupo_cliente_id, p.especial,
                CASE
                    WHEN (EXISTS ( SELECT 1 FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
                      WHERE a.pessoa_id = p.id AND s.efeito = 'vigente'::text)) THEN 'apolice_vigente'::text
                    WHEN (EXISTS ( SELECT 1 FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
                      WHERE a.pessoa_id = p.id AND s.efeito = 'encerrada'::text)) THEN 'apolice_encerrada'::text
                    ELSE 'sem_apolice'::text
                END AS regra
           FROM app.pessoa p
        )
 SELECT b.id AS pessoa_id,
    b.nome AS pessoa,
    b.tipo_pessoa,
    b.cpf_cnpj,
    (g.nome)::text AS grupo,
    b.especial,
    sc.id AS status_cliente_id,
    (sc.nome)::text AS situacao,
    b.regra,
    ( SELECT count(*) AS count FROM app.cotacao c WHERE c.pessoa_id = b.id AND c.status = 'Em andamento'::text) AS cotacoes_em_andamento
   FROM base b
     JOIN app.grupo_cliente g ON g.id = b.grupo_cliente_id
     LEFT JOIN app.status_cliente sc ON sc.regra = b.regra AND sc.ativo;
