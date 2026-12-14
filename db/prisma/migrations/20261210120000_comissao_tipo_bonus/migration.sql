-- Bônus de comissão (usuário com a Deny, 10/12/2026): campanha/bônus da seguradora não é de uma apólice. Os tipos de
-- linha do extrato que são bônus ficam nesta tabela (por seguradora); essas linhas saem da dashboard "Comissão sem
-- vínculo" e somam no card "Bônus de comissão" da dashboard Comparativo. Porto "24 - ACERTO COMPLEMENTAR" e Zurich
-- "Ajuste" ficam de fora: o usuário valida na mão.
CREATE TABLE app.comissao_tipo_bonus (
  seguradora_id integer NOT NULL CONSTRAINT comissao_tipo_bonus_seguradora_fk REFERENCES app.seguradora (id) ON DELETE RESTRICT ON UPDATE NO ACTION,
  tipo_parcela  text    NOT NULL,
  CONSTRAINT comissao_tipo_bonus_pk PRIMARY KEY (seguradora_id, tipo_parcela)
);
COMMENT ON TABLE app.comissao_tipo_bonus IS 'Tipo de linha do extrato (comissao_recebida.tipo_parcela) que é bônus, por seguradora do arquivo';

INSERT INTO app.comissao_tipo_bonus (seguradora_id, tipo_parcela)
SELECT s.id, t.tipo FROM (VALUES ('Tokio Marine', 'GANHE MAIS'), ('Tokio Marine', 'CAMPANHA'),
                                 ('Yelum', 'Comissao Adicional'), ('Allianz', 'Sem detalhamento')) t(seg, tipo)
  JOIN app.seguradora s ON s.nome = t.seg;
