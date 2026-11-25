-- Pendências de importação (usuário, 13/11/2026: "quando for teleport - loja, teleport escritório e
-- porto atendimento, o sistema deve cadastrar o cliente sem seguir com uma cotação em si. neste caso
-- deve ter um outro kanban da parte do administrativo com as informações pendentes de importação").
--   - grupo_producao.sem_cotacao: o grupo não abre cotação no cadastro; vira uma pendência;
--   - app.importacao_pendente: o que foi informado no cadastro (tipo, ramo, grupo, loja, produtor),
--     esperando a apólice chegar pela importação (Quiver/Teleport). Ao chegar uma apólice do mesmo
--     cliente e ramo, a pendência passa sozinha para "importada";
--   - tela "Pendências de importação" (/pendencias): o quadro do administrativo.
BEGIN;

ALTER TABLE app.grupo_producao ADD COLUMN sem_cotacao BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN app.grupo_producao.sem_cotacao IS 'Não abre cotação no cadastro: o cliente é salvo e vira pendência de importação (Teleport, Porto Atendimento) — 13/11/2026';
UPDATE app.grupo_producao SET sem_cotacao = true WHERE codigo IN ('TELEPORT_LOJA', 'TELEPORT_ESCRITORIO') OR nome = 'Porto Atendimento';

CREATE TABLE "app"."importacao_pendente" (
    "id" SERIAL NOT NULL,
    "pessoa_id" INTEGER NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "tipo_seguro_id" INTEGER NOT NULL,
    "ramo_id" INTEGER NOT NULL,
    "grupo_producao_id" INTEGER NOT NULL,
    "canal_venda_id" INTEGER,
    "loja_id" INTEGER,
    "pa_credi_id" INTEGER,
    "funcionario_id" INTEGER,
    "produtor_loja_id" INTEGER,
    "observacao" TEXT,
    "status" VARCHAR(12) NOT NULL DEFAULT 'pendente',
    "apolice_id" INTEGER,
    "resolvido_em" TIMESTAMPTZ(6),
    "resolvido_por" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "importacao_pendente_pkey" PRIMARY KEY ("id"),
    CONSTRAINT importacao_pendente_status_ck CHECK (status IN ('pendente', 'importada', 'descartada')),
    CONSTRAINT importacao_pendente_produtor_ck CHECK (funcionario_id IS NULL OR produtor_loja_id IS NULL),
    CONSTRAINT "importacao_pendente_pessoa_fk" FOREIGN KEY ("pessoa_id") REFERENCES "app"."pessoa"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_resolvido_por_fk" FOREIGN KEY ("resolvido_por") REFERENCES "auth"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_tipo_seguro_fk" FOREIGN KEY ("tipo_seguro_id") REFERENCES "app"."tipo_seguro"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_ramo_fk" FOREIGN KEY ("ramo_id") REFERENCES "app"."ramo"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_grupo_fk" FOREIGN KEY ("grupo_producao_id") REFERENCES "app"."grupo_producao"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_canal_fk" FOREIGN KEY ("canal_venda_id") REFERENCES "app"."canal_venda"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_loja_fk" FOREIGN KEY ("loja_id") REFERENCES "app"."loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_pa_fk" FOREIGN KEY ("pa_credi_id") REFERENCES "app"."pa_credi"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_funcionario_fk" FOREIGN KEY ("funcionario_id") REFERENCES "app"."funcionario"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_produtor_loja_fk" FOREIGN KEY ("produtor_loja_id") REFERENCES "app"."produtor_loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "importacao_pendente_apolice_fk" FOREIGN KEY ("apolice_id") REFERENCES "app"."apolice"("id") ON DELETE SET NULL ON UPDATE NO ACTION
);
CREATE INDEX "importacao_pendente_status_ix" ON "app"."importacao_pendente"("status");
CREATE INDEX "importacao_pendente_pessoa_ix" ON "app"."importacao_pendente"("pessoa_id");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.importacao_pendente FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.importacao_pendente');
COMMENT ON TABLE app.importacao_pendente IS 'Cliente cadastrado em grupo sem cotação (Teleport, Porto Atendimento) esperando a apólice chegar pela importação — quadro do administrativo';
COMMENT ON COLUMN app.importacao_pendente.status IS 'pendente | importada (apólice do mesmo cliente e ramo chegou, ou marcada à mão) | descartada';
COMMENT ON COLUMN app.importacao_pendente.apolice_id IS 'Apólice importada que resolveu a pendência (preenchida sozinha ao casar cliente + ramo)';

-- Tela e permissão do Administrador
INSERT INTO acesso.tela (codigo, nome, rota) VALUES ('importacao_pendente', 'Pendências de importação', '/pendencias') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo = 'importacao_pendente'
ON CONFLICT DO NOTHING;

COMMIT;
