-- ATALHOS DO INÍCIO (usuário, 09/12/2026: "esses atalhos não seria melhor o usuário salvar? tipo como uma estrela na
-- opção, aí ele vai aparecer na tela inicial"; salvar no banco). Cada usuário marca ★ numa tela do menu lateral e ela
-- vira atalho no Início dele, em qualquer computador. Sem nenhum marcado, o Início mostra os atalhos padrão do perfil.
-- "para" = rota da tela no frontend (/dashboard/producao...). Preferência, não é auditada.

BEGIN;

CREATE TABLE acesso.usuario_atalho (
  usuario_id  text         NOT NULL,
  para        varchar(120) NOT NULL CHECK (para ~ '^/[a-z0-9/-]*$'),
  criado_em   timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT usuario_atalho_pkey PRIMARY KEY (usuario_id, para),
  CONSTRAINT usuario_atalho_usuario_fk FOREIGN KEY (usuario_id) REFERENCES auth."user" (id) ON DELETE CASCADE ON UPDATE CASCADE
);
COMMENT ON TABLE acesso.usuario_atalho IS 'Atalhos do Início marcados com estrela por cada usuário (ordem = criado_em)';
COMMENT ON COLUMN acesso.usuario_atalho.para IS 'Rota da tela no frontend (ex.: /dashboard/producao)';

GRANT SELECT, INSERT, UPDATE, DELETE ON acesso.usuario_atalho TO minhacorretora_app;

COMMIT;
