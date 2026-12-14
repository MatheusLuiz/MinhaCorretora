-- Troca de senha no PRIMEIRO ACESSO (usuário, 04/12/2026: "ao fazer o login a primeira vez ele não está pedindo para
-- fazer a alteração de senha"). true = a senha é provisória (criada ou redefinida pelo administrador): o usuário só
-- usa o sistema depois de trocar.
ALTER TABLE auth."user" ADD COLUMN trocar_senha boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN auth."user".trocar_senha IS 'true = senha provisória (criada ou redefinida pelo administrador): no próximo login o usuário é obrigado a trocar.';

-- Quem já está cadastrado e nunca entrou no sistema ainda está com a senha provisória.
UPDATE auth."user" u SET trocar_senha = true
 WHERE NOT EXISTS (SELECT 1 FROM auditoria.log_acesso l WHERE l.usuario_id = u.id AND l.evento = 'login');
