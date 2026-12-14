-- CARDS DO INÍCIO POR PERFIL E POR USUÁRIO (usuário, 09/12/2026: "cards padrões por perfil, ao acessar perfil e
-- permissões tenha uma aba de início, para que possa liberar isso no perfil do usuário. ou que possa liberar também
-- no usuário diretamente"). O usuário vê os cards do perfil MAIS os marcados nele (soma), e só os das telas que pode
-- ver. "cartao" = chave do card no código (backend/src/services/inicio.ts). Os perfis que já existem começam com
-- todos os cards (o Início de hoje não muda); perfil novo começa sem nenhum.

BEGIN;

CREATE TABLE acesso.perfil_cartao_inicio (
  perfil_id  integer      NOT NULL,
  cartao     varchar(40)  NOT NULL CHECK (cartao ~ '^[a-z0-9-]+$'),
  criado_em  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT perfil_cartao_inicio_pkey PRIMARY KEY (perfil_id, cartao),
  CONSTRAINT perfil_cartao_inicio_perfil_fk FOREIGN KEY (perfil_id) REFERENCES acesso.perfil (id) ON DELETE CASCADE ON UPDATE CASCADE
);
COMMENT ON TABLE acesso.perfil_cartao_inicio IS 'Cards do Início que o perfil mostra (só os das telas que o usuário pode ver)';

CREATE TABLE acesso.usuario_cartao_inicio (
  usuario_id text         NOT NULL,
  cartao     varchar(40)  NOT NULL CHECK (cartao ~ '^[a-z0-9-]+$'),
  criado_em  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT usuario_cartao_inicio_pkey PRIMARY KEY (usuario_id, cartao),
  CONSTRAINT usuario_cartao_inicio_usuario_fk FOREIGN KEY (usuario_id) REFERENCES auth."user" (id) ON DELETE CASCADE ON UPDATE CASCADE
);
COMMENT ON TABLE acesso.usuario_cartao_inicio IS 'Cards do Início a mais para um usuário, além dos do perfil (soma)';

INSERT INTO acesso.perfil_cartao_inicio (perfil_id, cartao)
SELECT p.id, c.cartao
  FROM acesso.perfil p
 CROSS JOIN (VALUES ('producao'), ('sem-vinculo'), ('parcelas'), ('primeiro-pagamento'), ('documentais'), ('importacao')) AS c (cartao);

SELECT auditoria.fn_habilitar_auditoria('acesso.perfil_cartao_inicio', ARRAY['perfil_id', 'cartao']);
SELECT auditoria.fn_habilitar_auditoria('acesso.usuario_cartao_inicio', ARRAY['usuario_id', 'cartao']);

GRANT SELECT, INSERT, UPDATE, DELETE ON acesso.perfil_cartao_inicio, acesso.usuario_cartao_inicio TO minhacorretora_app;

COMMIT;
