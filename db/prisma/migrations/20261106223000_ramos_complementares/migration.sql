-- Ramos que faltavam (usuário, 06/11/2026): os produtos do sistema antigo que
-- não encaixavam nos 21 ramos importados viram ramos próprios, ligados às
-- seguradoras que vendiam cada um. Só dados.
BEGIN;

INSERT INTO app.ramo (codigo, nome, descricao) VALUES
  ('cartao', 'Cartão', 'Cartão de crédito da seguradora (Cartão Porto, C6...)'),
  ('garantia_estendida', 'Garantia Estendida', 'Extensão da garantia de fábrica de produtos'),
  ('seguro_garantia', 'Seguro Garantia', 'Garantia judicial, de contratos e do setor público'),
  ('riscos_diversos', 'Riscos Diversos', NULL),
  ('equipamentos', 'Equipamentos', 'Equipamentos e máquinas, inclusive arrendados'),
  ('placa_solar', 'Placa Solar', 'Sistemas de energia solar fotovoltaica'),
  ('embarcacao', 'Embarcação', 'Barcos, lanchas e jet skis'),
  ('cyber', 'Cyber', 'Riscos cibernéticos'),
  ('riscos_engenharia', 'Riscos de Engenharia', 'Obras civis e instalação/montagem'),
  ('imobiliaria', 'Imobiliária', 'Seguros para imobiliárias e imóveis administrados')
ON CONFLICT (nome) DO UPDATE SET codigo = COALESCE(app.ramo.codigo, EXCLUDED.codigo), descricao = COALESCE(app.ramo.descricao, EXCLUDED.descricao);

INSERT INTO app.seguradora_ramo (seguradora_id, ramo_id)
SELECT s.id, r.id
FROM (VALUES
  ('Azul', 'cartao'), ('Porto Seguro', 'cartao'), ('C6 Bank', 'cartao'),
  ('Indiana', 'garantia_estendida'),
  ('Ezze', 'seguro_garantia'), ('Sancor', 'seguro_garantia'),
  ('HDI', 'riscos_diversos'), ('Porto Seguro', 'riscos_diversos'), ('Tokio Marine', 'riscos_diversos'), ('Yelum', 'riscos_diversos'),
  ('AIG', 'equipamentos'), ('Bradesco', 'equipamentos'), ('HDI', 'equipamentos'), ('Yelum', 'equipamentos'), ('Sancor', 'equipamentos'), ('Sompo', 'equipamentos'),
  ('Porto Seguro', 'placa_solar'), ('Yelum', 'placa_solar'),
  ('Yelum', 'embarcacao'),
  ('AXA', 'cyber'),
  ('Yelum', 'riscos_engenharia'),
  ('Porto Seguro', 'imobiliaria')
) AS v(seguradora, ramo)
JOIN app.seguradora s ON s.nome = v.seguradora::citext
JOIN app.ramo r ON r.codigo = v.ramo
ON CONFLICT DO NOTHING;

COMMIT;
