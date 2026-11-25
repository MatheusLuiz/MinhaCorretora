-- Funcionários da corretora: cadastro SEM login.
-- Setores que faltavam: Pós-venda, Pendências, Endosso, Parcelas, Administração.
-- Nenhuma senha é migrada.
BEGIN;

CREATE TABLE "app"."funcionario" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,
    "cargo" TEXT,
    "setor_id" INTEGER,
    "email" CITEXT,
    "data_nascimento" DATE,
    "usuario_id" TEXT,
    "observacao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "funcionario_pkey" PRIMARY KEY ("id"),
    CONSTRAINT funcionario_nome_ck CHECK (btrim(nome) <> ''),
    CONSTRAINT funcionario_email_ck CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    CONSTRAINT funcionario_nascimento_ck CHECK (data_nascimento BETWEEN DATE '1900-01-01' AND CURRENT_DATE)
);
CREATE UNIQUE INDEX "funcionario_email_uk" ON "app"."funcionario"("email");
CREATE UNIQUE INDEX "funcionario_usuario_uk" ON "app"."funcionario"("usuario_id");
CREATE INDEX "funcionario_setor_ix" ON "app"."funcionario"("setor_id");
ALTER TABLE "app"."funcionario" ADD CONSTRAINT "funcionario_setor_fk" FOREIGN KEY ("setor_id") REFERENCES "acesso"."setor"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "app"."funcionario" ADD CONSTRAINT "funcionario_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.funcionario FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.funcionario');
GRANT SELECT, INSERT, UPDATE, DELETE ON app.funcionario TO minhacorretora_app;
GRANT USAGE, SELECT ON SEQUENCE app.funcionario_id_seq TO minhacorretora_app;

-- Setores que faltavam
INSERT INTO acesso.setor (nome) VALUES ('Pós-venda'), ('Pendências'), ('Endosso'), ('Parcelas'), ('Administração')
ON CONFLICT (nome) DO NOTHING;

-- Tela (permissão) de Funcionários: Administrador com tudo
INSERT INTO acesso.tela (codigo, nome) VALUES ('funcionario', 'Funcionários') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo = 'funcionario'
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

-- Os funcionários são cadastrados pela tela (Configurações › Funcionários); o banco nasce vazio.

COMMIT;