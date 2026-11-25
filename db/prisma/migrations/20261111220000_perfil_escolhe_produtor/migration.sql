-- Usuário, 11/11/2026: o produtor da cotação é, automático e travado, o funcionário de quem está
-- operando o sistema — a não ser em perfis específicos (Administrador, Gestão, Supervisor...), que
-- podem escolher. Fica no perfil (Configurações › Acessos › Perfis).
ALTER TABLE acesso.perfil ADD COLUMN escolhe_produtor boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN acesso.perfil.escolhe_produtor IS 'Pode escolher o produtor da cotação (senão é o funcionário do próprio usuário, travado)';
UPDATE acesso.perfil SET escolhe_produtor = true WHERE nome = 'Administrador';

-- Liga o funcionário ao usuário pelo e-mail (quem ainda não tem ligação).
UPDATE app.funcionario f SET usuario_id = u.id
  FROM auth."user" u
 WHERE f.usuario_id IS NULL AND f.email IS NOT NULL AND lower(f.email) = lower(u.email)
   AND NOT EXISTS (SELECT 1 FROM app.funcionario x WHERE x.usuario_id = u.id);
