-- Grupo de ORIGEM do cliente (usuário, 11/11/2026). O antigo "grupo de cliente" (Normal, VIP,
-- Diretoria) vira o grupo de origem: Escritório (padrão), Loja, Credi, Diretoria 1, Diretoria 2.
-- A "origem" do cliente (pessoa.origem_id + loja/PA) sai da tela: loja e PA da Credi ficam na
-- produção (canal da cotação/apólice). As colunas pessoa.origem_* ficam no banco, sem uso.
-- VIP deixa de ser grupo e vira marcação (pessoa.vip): serve de filtro para a lista da Porto
-- Atendimento; o sistema não bloqueia mais o canal.

ALTER TABLE app.pessoa ADD COLUMN vip boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN app.pessoa.vip IS 'Cliente VIP: fica fora da lista de renovação da Porto Atendimento (filtro do relatório)';
UPDATE app.pessoa p SET vip = true FROM app.grupo_cliente g WHERE g.id = p.grupo_cliente_id AND g.nome = 'VIP';

-- "Normal" vira "Escritório" (continua padrão); os outros grupos novos
UPDATE app.grupo_cliente SET nome = 'Escritório', descricao = 'Cliente da corretora', padrao = true, ativo = true WHERE nome = 'Normal';
INSERT INTO app.grupo_cliente (nome, descricao, padrao) VALUES ('Escritório', 'Cliente da corretora', true) ON CONFLICT (nome) DO NOTHING;
INSERT INTO app.grupo_cliente (nome, descricao) VALUES
  ('Loja', 'Veio das lojas (Teleport / concessionária)'),
  ('Credi', 'Veio da Credi: a corretora atende, mas não pode vender outros seguros ou serviços'),
  ('Diretoria 1', 'Cliente da diretoria: Diretoria 1'),
  ('Diretoria 2', 'Cliente da diretoria: Diretoria 2')
ON CONFLICT (nome) DO NOTHING;

-- Cada cliente vai para o grupo da origem que tinha (Teleport → Loja). Diretoria: Diretoria 1 ou
-- Diretoria 2 vem dos relatórios (npm run importar:producao -w backend -- --grupos).
UPDATE app.pessoa p SET grupo_cliente_id = (SELECT id FROM app.grupo_cliente WHERE nome = CASE
         WHEN go.codigo = 'CREDI' THEN 'Credi'
         WHEN go.origem_detalhe = 'loja' THEN 'Loja'
         ELSE 'Escritório' END)
  FROM app.grupo_cliente g, app.grupo_producao go
 WHERE g.id = p.grupo_cliente_id AND go.id = p.origem_id AND g.nome IN ('VIP', 'Diretoria', 'Escritório');
UPDATE app.pessoa p SET grupo_cliente_id = (SELECT id FROM app.grupo_cliente WHERE nome = 'Escritório')
  FROM app.grupo_cliente g
 WHERE g.id = p.grupo_cliente_id AND g.nome IN ('VIP', 'Diretoria');

DELETE FROM app.grupo_cliente WHERE nome IN ('VIP', 'Diretoria');

COMMENT ON TABLE app.grupo_cliente IS 'Grupo de ORIGEM do cliente: Escritório (padrão), Loja, Credi, Diretoria 1, Diretoria 2';
COMMENT ON COLUMN app.pessoa.grupo_cliente_id IS 'Grupo de origem do cliente (tela: "Grupo de origem")';
COMMENT ON COLUMN app.pessoa.origem_id IS 'SEM USO desde 11/11/2026 (substituída pelo grupo de origem); loja/PA ficam na apólice';

CREATE OR REPLACE FUNCTION app.grupo_cliente_padrao() RETURNS integer
 LANGUAGE plpgsql STABLE AS $function$
DECLARE v_id integer;
BEGIN
  SELECT id INTO v_id FROM app.grupo_cliente WHERE padrao AND ativo;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Nenhum grupo de origem padrão ativo. Marque um grupo como padrão em Configurações › Clientes › Grupos de origem.';
  END IF;
  RETURN v_id;
END;
$function$;

-- A lista grupo_producao volta a ser só GRUPO DE PRODUÇÃO da apólice: o item que era só origem
-- (Teleport) fica desativado; uso_origem / origem_detalhe ficam no banco, sem uso.
UPDATE app.grupo_producao SET ativo = false WHERE uso_origem AND NOT uso_producao;
COMMENT ON COLUMN app.grupo_producao.uso_origem IS 'SEM USO desde 11/11/2026 (origem do cliente virou o grupo de origem: app.grupo_cliente)';
