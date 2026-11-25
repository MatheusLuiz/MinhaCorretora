-- Seguradoras e ramos do sistema antigo (MySQL sistema_antigo, 06/11/2026), a pedido do usuário.
--  - ramos  = antigos "tipos de seguro" (código = chave antiga);
--  - seguradoras = as 39 do sistema antigo (vieram sem CNPJ: a coluna passa a ser opcional);
--  - seguradora_ramo = ramos que cada seguradora opera: os vínculos marcados no
--    sistema antigo + os deduzidos dos produtos que ela vendia (ex.: "HDI RESIDENCIAL").
--    Ajustáveis em Configurações › Seguradoras.
BEGIN;

ALTER TABLE "app"."seguradora" ALTER COLUMN "cnpj" DROP NOT NULL;

CREATE TABLE "app"."seguradora_ramo" (
    "id" SERIAL NOT NULL,
    "seguradora_id" INTEGER NOT NULL,
    "ramo_id" INTEGER NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "seguradora_ramo_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "seguradora_ramo_ramo_ix" ON "app"."seguradora_ramo"("ramo_id");
CREATE UNIQUE INDEX "seguradora_ramo_uk" ON "app"."seguradora_ramo"("seguradora_id", "ramo_id");
ALTER TABLE "app"."seguradora_ramo" ADD CONSTRAINT "seguradora_ramo_seguradora_fk" FOREIGN KEY ("seguradora_id") REFERENCES "app"."seguradora"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "app"."seguradora_ramo" ADD CONSTRAINT "seguradora_ramo_ramo_fk" FOREIGN KEY ("ramo_id") REFERENCES "app"."ramo"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

SELECT auditoria.fn_habilitar_auditoria('app.seguradora_ramo');
GRANT SELECT, INSERT, UPDATE, DELETE ON app.seguradora_ramo TO minhacorretora_app;
GRANT USAGE, SELECT ON SEQUENCE app.seguradora_ramo_id_seq TO minhacorretora_app;

-- Ramos (nome já existente: só completa código e descrição vazios)
INSERT INTO app.ramo (codigo, nome, descricao) VALUES
  ('auto', 'Auto', NULL),
  ('frota', 'Frota', 'Cada veículo da frota é uma apólice própria'),
  ('carta_verde', 'Carta Verde', 'Responsabilidade civil do veículo no Mercosul'),
  ('residencial', 'Residencial', NULL),
  ('empresarial', 'Empresarial', NULL),
  ('patrimonial', 'Patrimonial', NULL),
  ('fianca', 'Seguro Fiança', 'Garantia de aluguel'),
  ('rc_obra', 'RC Obra', 'Responsabilidade civil de obra'),
  ('vida', 'Vida', NULL),
  ('acidentes_pessoais', 'Acidentes Pessoais', NULL),
  ('prestamista', 'Prestamista', 'Quita a dívida em caso de morte ou invalidez'),
  ('saude', 'Saúde', NULL),
  ('previdencia', 'Previdência', 'PGBL e VGBL'),
  ('portateis', 'Portáteis', 'Celular, notebook, tablet'),
  ('bicicleta', 'Bicicleta', NULL),
  ('pet', 'Pet', NULL),
  ('viagem', 'Seguro Viagem', NULL),
  ('transporte', 'Transporte', 'Carga transportada'),
  ('rc', 'Responsabilidade Civil', NULL),
  ('consorcio', 'Consórcio', NULL),
  ('eventos', 'Eventos', NULL)
ON CONFLICT (nome) DO UPDATE SET codigo = COALESCE(app.ramo.codigo, EXCLUDED.codigo), descricao = COALESCE(app.ramo.descricao, EXCLUDED.descricao);

-- Seguradoras
INSERT INTO app.seguradora (nome) VALUES
  ('AIG'),
  ('Akad'),
  ('Aliro'),
  ('Allianz'),
  ('Allianz Vida'),
  ('Allseg'),
  ('Amil'),
  ('AXA'),
  ('Azul'),
  ('Bradesco'),
  ('Bradesco Vida e Previdência'),
  ('C6 Bank'),
  ('Centauro'),
  ('Chubb'),
  ('Cia de Seguros Gralha Azul'),
  ('Essor'),
  ('Ezze'),
  ('Fairfax'),
  ('GTA'),
  ('HDI'),
  ('HSBC'),
  ('Icatu'),
  ('Indiana'),
  ('Itaú'),
  ('Mapfre'),
  ('MBM'),
  ('Mitsui'),
  ('Porto Seguro'),
  ('Pottencial'),
  ('Sancor'),
  ('Santander'),
  ('Sompo'),
  ('Suhai'),
  ('Sul América'),
  ('Sul América Vida'),
  ('Sura'),
  ('Tokio Marine'),
  ('Yelum'),
  ('Zurich')
ON CONFLICT (nome) DO NOTHING;

-- Ramos habilitados por seguradora
INSERT INTO app.seguradora_ramo (seguradora_id, ramo_id)
SELECT s.id, r.id
FROM (VALUES
  ('AIG', 'rc'),
  ('Akad', 'rc'),
  ('Aliro', 'auto'),
  ('Allianz Vida', 'vida'),
  ('Allianz', 'auto'),
  ('Allianz', 'empresarial'),
  ('Allianz', 'frota'),
  ('Allianz', 'patrimonial'),
  ('Allianz', 'residencial'),
  ('Allianz', 'vida'),
  ('Allseg', 'rc'),
  ('Amil', 'saude'),
  ('AXA', 'empresarial'),
  ('AXA', 'rc'),
  ('AXA', 'transporte'),
  ('Azul', 'auto'),
  ('Azul', 'empresarial'),
  ('Azul', 'residencial'),
  ('Bradesco Vida e Previdência', 'prestamista'),
  ('Bradesco Vida e Previdência', 'vida'),
  ('Bradesco', 'acidentes_pessoais'),
  ('Bradesco', 'auto'),
  ('Bradesco', 'empresarial'),
  ('Bradesco', 'frota'),
  ('Bradesco', 'residencial'),
  ('Centauro', 'acidentes_pessoais'),
  ('Centauro', 'vida'),
  ('Chubb', 'auto'),
  ('Chubb', 'empresarial'),
  ('Chubb', 'rc'),
  ('Chubb', 'viagem'),
  ('Cia de Seguros Gralha Azul', 'saude'),
  ('Essor', 'rc'),
  ('Ezze', 'auto'),
  ('Fairfax', 'bicicleta'),
  ('Fairfax', 'rc'),
  ('GTA', 'viagem'),
  ('HDI', 'auto'),
  ('HDI', 'empresarial'),
  ('HDI', 'frota'),
  ('HDI', 'residencial'),
  ('HSBC', 'acidentes_pessoais'),
  ('HSBC', 'vida'),
  ('Icatu', 'previdencia'),
  ('Icatu', 'vida'),
  ('Indiana', 'auto'),
  ('Itaú', 'auto'),
  ('Itaú', 'empresarial'),
  ('Itaú', 'vida'),
  ('Mapfre', 'auto'),
  ('Mapfre', 'empresarial'),
  ('Mapfre', 'previdencia'),
  ('Mapfre', 'residencial'),
  ('Mapfre', 'vida'),
  ('MBM', 'acidentes_pessoais'),
  ('Mitsui', 'auto'),
  ('Mitsui', 'rc'),
  ('Mitsui', 'residencial'),
  ('Porto Seguro', 'acidentes_pessoais'),
  ('Porto Seguro', 'auto'),
  ('Porto Seguro', 'empresarial'),
  ('Porto Seguro', 'eventos'),
  ('Porto Seguro', 'fianca'),
  ('Porto Seguro', 'frota'),
  ('Porto Seguro', 'patrimonial'),
  ('Porto Seguro', 'pet'),
  ('Porto Seguro', 'portateis'),
  ('Porto Seguro', 'residencial'),
  ('Porto Seguro', 'viagem'),
  ('Porto Seguro', 'vida'),
  ('Pottencial', 'fianca'),
  ('Pottencial', 'residencial'),
  ('Sancor', 'auto'),
  ('Sancor', 'prestamista'),
  ('Sancor', 'vida'),
  ('Santander', 'auto'),
  ('Suhai', 'auto'),
  ('Sul América Vida', 'vida'),
  ('Sul América', 'previdencia'),
  ('Sul América', 'vida'),
  ('Sura', 'empresarial'),
  ('Tokio Marine', 'acidentes_pessoais'),
  ('Tokio Marine', 'auto'),
  ('Tokio Marine', 'empresarial'),
  ('Tokio Marine', 'fianca'),
  ('Tokio Marine', 'patrimonial'),
  ('Tokio Marine', 'rc'),
  ('Tokio Marine', 'residencial'),
  ('Tokio Marine', 'transporte'),
  ('Tokio Marine', 'viagem'),
  ('Tokio Marine', 'vida'),
  ('Yelum', 'acidentes_pessoais'),
  ('Yelum', 'auto'),
  ('Yelum', 'frota'),
  ('Yelum', 'prestamista'),
  ('Yelum', 'rc_obra'),
  ('Yelum', 'residencial'),
  ('Yelum', 'transporte'),
  ('Yelum', 'vida'),
  ('Zurich', 'auto'),
  ('Zurich', 'portateis'),
  ('Zurich', 'rc'),
  ('Zurich', 'residencial'),
  ('Zurich', 'vida')
) AS v(seguradora, ramo)
JOIN app.seguradora s ON s.nome = v.seguradora::citext
JOIN app.ramo r ON r.codigo = v.ramo
ON CONFLICT DO NOTHING;

COMMIT;