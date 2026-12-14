-- Tema da tela como PREFERÊNCIA DO USUÁRIO (usuário, 04/12/2026: "deve salvar isso como preferência do usuário
-- para sempre que ele fizer o login ele possa visualizar isso"). Nulo = ainda não escolheu (segue o Windows).
ALTER TABLE auth."user"
  ADD COLUMN tema text CONSTRAINT user_tema_ck CHECK (tema IN ('claro', 'escuro', 'rosa'));

COMMENT ON COLUMN auth."user".tema IS 'Tema escolhido pelo usuário (claro, escuro, rosa). Nulo = segue o sistema operacional.';
