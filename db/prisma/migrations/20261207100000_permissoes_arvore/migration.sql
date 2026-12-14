-- =====================================================================
-- Permissões em árvore (usuário, 07/12/2026: "cada item, cada dashboard deve ter permissão e elas devem se comportar
-- parecido com o print" — árvore de módulos à esquerda, Visualizar/Criar/Editar/Excluir do item à direita).
--
--  1. acesso.tela ganha grupo (módulo da árvore) e ordem.
--  2. Um item por dashboard: a tela única "dashboard" vira dashboard_producao, _projecao, _comparativo, _vendas e
--     _sem_vinculo. Quem via o dashboard continua vendo todos.
--  3. Base no PERFIL; no USUÁRIO só liberações EXTRAS (acesso.usuario_tela_permissao), somando ao perfil. Só quem tem
--     perfil administrador concede (regra no backend).
--  4. EXCLUIR: os perfis que não são administrador perdem o excluir que tinham; daqui em diante só o administrador
--     libera excluir (para um perfil ou um usuário) — "a não ser que o administrador libere isso". Regra no backend;
--     acesso.perfil.administrador marca quem é.
-- =====================================================================
BEGIN;

-- 1. Árvore -----------------------------------------------------------
ALTER TABLE acesso.tela
  ADD COLUMN grupo text NOT NULL DEFAULT 'Outros',
  ADD COLUMN ordem integer NOT NULL DEFAULT 9999;

COMMENT ON COLUMN acesso.tela.grupo IS 'Módulo da árvore de permissões (o mesmo grupo do menu lateral ou "Configurações › <card>").';
COMMENT ON COLUMN acesso.tela.ordem IS 'Ordem na árvore de permissões (grupos em blocos de 100).';

-- 2. Um item por dashboard ---------------------------------------------
INSERT INTO acesso.tela (codigo, nome, rota) VALUES
  ('dashboard_producao',    'Produção',             '/dashboard/producao'),
  ('dashboard_projecao',    'Projeção',             '/dashboard/projecao'),
  ('dashboard_comparativo', 'Comparativo',          '/dashboard/comparativo'),
  ('dashboard_vendas',      'Vendas × Seguros',     '/dashboard/vendas'),
  ('dashboard_sem_vinculo', 'Comissão sem vínculo', '/dashboard/sem-vinculo')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar)
SELECT ptp.perfil_id, n.id, ptp.pode_visualizar
  FROM acesso.perfil_tela_permissao ptp
  JOIN acesso.tela d ON d.id = ptp.tela_id AND d.codigo = 'dashboard'
 CROSS JOIN acesso.tela n
 WHERE n.codigo LIKE 'dashboard\_%'
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

DELETE FROM acesso.tela WHERE codigo = 'dashboard';

-- Grupos e ordem: o menu lateral e os cards de Configurações.
UPDATE acesso.tela t SET grupo = v.grupo, ordem = v.ordem, nome = coalesce(v.nome, t.nome)
  FROM (VALUES
    ('dashboard_producao',    'Dashboard', 101, NULL),
    ('dashboard_projecao',    'Dashboard', 102, NULL),
    ('dashboard_comparativo', 'Dashboard', 103, NULL),
    ('dashboard_vendas',      'Dashboard', 104, NULL),
    ('dashboard_sem_vinculo', 'Dashboard', 105, NULL),
    ('pessoa',                'Clientes', 201, NULL),
    ('cotacao',               'Clientes', 202, NULL),
    ('apolice',               'Clientes', 203, NULL),
    ('atendimento',           'Atendimentos', 301, NULL),
    ('parcelas_pendentes',    'Financeiro', 401, 'Parcelas pendentes'),
    ('pendencia_pagamento',   'Financeiro', 402, NULL),
    ('relatorio_clientes',    'Relatórios', 501, NULL),
    ('relatorio_comissao',    'Relatórios', 502, NULL),
    ('relatorio_pendencias',  'Relatórios', 503, NULL),
    ('importacao_pendente',   'Administrativo', 601, NULL),
    ('pendencia_documento',   'Administrativo', 602, NULL),
    ('importacao',            'Administrativo', 603, NULL),
    ('seguradora',            'Configurações › Seguradoras', 701, NULL),
    ('ramo',                  'Configurações › Seguradoras', 702, NULL),
    ('status_apolice',        'Configurações › Seguradoras', 703, NULL),
    ('tipo_seguro',           'Configurações › Seguradoras', 704, NULL),
    ('forma_recebimento',     'Configurações › Seguradoras', 705, NULL),
    ('grupo_producao',        'Configurações › Apólices', 711, NULL),
    ('canal_venda',           'Configurações › Apólices', 712, NULL),
    ('pa_credi',              'Configurações › Apólices', 713, NULL),
    ('status_cliente',        'Configurações › Clientes', 721, NULL),
    ('grupo_cliente',         'Configurações › Clientes', 722, NULL),
    ('assunto_atendimento',   'Configurações › Atendimento', 731, NULL),
    ('tipo_sinistro',         'Configurações › Atendimento', 732, NULL),
    ('loja',                  'Configurações › Lojas', 741, NULL),
    ('bandeira',              'Configurações › Lojas', 742, NULL),
    ('funcionario_loja',      'Configurações › Lojas', 743, NULL),
    ('produtor_loja',         'Configurações › Lojas', 744, NULL),
    ('estado',                'Configurações › Endereços', 751, NULL),
    ('municipio',             'Configurações › Endereços', 752, NULL),
    ('logradouro',            'Configurações › Endereços', 753, NULL),
    ('usuario',               'Configurações › Acessos', 761, NULL),
    ('perfil',                'Configurações › Acessos', 762, NULL),
    ('funcionario',           'Configurações › Acessos', 763, NULL),
    ('setor',                 'Configurações › Acessos', 764, NULL),
    ('integracao',            'Configurações › Integrações', 771, NULL),
    ('importacao_modelo',     'Configurações › Importação', 781, NULL),
    ('variavel_controle',     'Configurações › Sistema', 791, NULL),
    ('auditoria',             'Configurações › Sistema', 792, NULL)
  ) AS v (codigo, grupo, ordem, nome)
 WHERE t.codigo = v.codigo;

-- 4. Excluir: só o administrador libera ---------------------------------
ALTER TABLE acesso.perfil ADD COLUMN administrador boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN acesso.perfil.administrador IS 'Perfil administrador: só ele libera EXCLUIR (a perfis e usuários) e concede liberações extras a usuários. Só muda pelo banco.';
UPDATE acesso.perfil SET administrador = true WHERE nome = 'Administrador';

UPDATE acesso.perfil_tela_permissao ptp SET pode_excluir = false
  FROM acesso.perfil p
 WHERE p.id = ptp.perfil_id AND NOT p.administrador AND ptp.pode_excluir;

-- 3. Liberações extras do usuário ---------------------------------------
CREATE TABLE acesso.usuario_tela_permissao (
  usuario_id      text        NOT NULL,
  tela_id         integer     NOT NULL,
  pode_visualizar boolean     NOT NULL DEFAULT false,
  pode_incluir    boolean     NOT NULL DEFAULT false,
  pode_editar     boolean     NOT NULL DEFAULT false,
  pode_excluir    boolean     NOT NULL DEFAULT false,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  atualizado_em   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT usuario_tela_permissao_pkey PRIMARY KEY (usuario_id, tela_id),
  CONSTRAINT usuario_tela_permissao_usuario_fk FOREIGN KEY (usuario_id) REFERENCES auth."user" (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT usuario_tela_permissao_tela_fk FOREIGN KEY (tela_id) REFERENCES acesso.tela (id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX usuario_tela_permissao_tela_ix ON acesso.usuario_tela_permissao (tela_id);
COMMENT ON TABLE acesso.usuario_tela_permissao IS 'Liberações EXTRAS de um usuário, além do perfil (soma). Só o perfil administrador concede.';

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON acesso.usuario_tela_permissao
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('acesso.usuario_tela_permissao', ARRAY['usuario_id', 'tela_id']);

GRANT SELECT, INSERT, UPDATE, DELETE ON acesso.usuario_tela_permissao TO minhacorretora_app;

-- View e função: perfil OU extra do usuário ------------------------------
DROP VIEW acesso.vw_usuario_permissao;
CREATE VIEW acesso.vw_usuario_permissao AS
SELECT u.id AS usuario_id,
       u.name AS usuario,
       u.email,
       s.nome::text AS setor,
       p.nome::text AS perfil,
       t.codigo::text AS tela_codigo,
       t.nome AS tela,
       t.rota,
       t.grupo,
       t.ordem,
       (coalesce(ptp.pode_visualizar, false) OR coalesce(utp.pode_visualizar, false)) AS pode_visualizar,
       (coalesce(ptp.pode_incluir, false)    OR coalesce(utp.pode_incluir, false))    AS pode_incluir,
       (coalesce(ptp.pode_editar, false)     OR coalesce(utp.pode_editar, false))     AS pode_editar,
       (coalesce(ptp.pode_excluir, false)    OR coalesce(utp.pode_excluir, false))    AS pode_excluir
  FROM auth."user" u
  LEFT JOIN acesso.perfil p ON p.id = u.perfil_id AND p.ativo
  LEFT JOIN acesso.setor s ON s.id = u.setor_id
 CROSS JOIN acesso.tela t
  LEFT JOIN acesso.perfil_tela_permissao ptp ON ptp.perfil_id = p.id AND ptp.tela_id = t.id
  LEFT JOIN acesso.usuario_tela_permissao utp ON utp.usuario_id = u.id AND utp.tela_id = t.id
 WHERE u.ativo
   AND (ptp.perfil_id IS NOT NULL OR utp.usuario_id IS NOT NULL);

GRANT SELECT ON acesso.vw_usuario_permissao TO minhacorretora_app;

CREATE OR REPLACE FUNCTION acesso.fn_usuario_pode(p_usuario_id text, p_codigo_tela text, p_acao text)
RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_acao NOT IN ('visualizar', 'incluir', 'editar', 'excluir') THEN
    RAISE EXCEPTION 'Ação inválida: "%". Use visualizar, incluir, editar ou excluir.', p_acao;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM acesso.vw_usuario_permissao v
     WHERE v.usuario_id = p_usuario_id
       AND v.tela_codigo = p_codigo_tela
       AND CASE p_acao
             WHEN 'visualizar' THEN v.pode_visualizar
             WHEN 'incluir'    THEN v.pode_incluir
             WHEN 'editar'     THEN v.pode_editar
             WHEN 'excluir'    THEN v.pode_excluir
           END);
END;
$$;

COMMIT;
