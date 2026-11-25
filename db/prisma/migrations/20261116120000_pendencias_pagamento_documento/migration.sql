-- Pendências (usuário, 16/11/2026: "administrativo >> pendencias, deve ser renomeada para pendencias de
-- importação. crie outra parte de pendentes do primeiro pagamento na parte de financeiro. Em administrativo
-- deve criar um pendencias documentais, para os casos que tiverem faltando realizar algum tipo de envio de
-- documento/fazer a vistoria do carro").
--   - app.pendencia_pagamento: 1º pagamento de cada apólice importada do Quiver (vencimento e forma da 1ª
--     parcela vêm do relatório). Nasce sozinha na importação; o financeiro dá a baixa (paga / cancelada);
--   - app.pendencia_documento: documento a enviar ou vistoria do carro. Cadastro manual no quadro, e
--     automática (vistoria) para apólice nova de Auto, seguro novo, que não é zero km;
--   - telas "pendencia_pagamento" (Financeiro) e "pendencia_documento" (Administrativo).
BEGIN;

CREATE TABLE "app"."pendencia_pagamento" (
    "id" SERIAL NOT NULL,
    "apolice_id" INTEGER NOT NULL,
    "vencimento" DATE,
    "forma_pagamento" VARCHAR(40),
    "quantidade_parcelas" SMALLINT,
    "status" VARCHAR(12) NOT NULL DEFAULT 'pendente',
    "observacao" TEXT,
    "resolvido_em" TIMESTAMPTZ(6),
    "resolvido_por" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pendencia_pagamento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT pendencia_pagamento_status_ck CHECK (status IN ('pendente', 'paga', 'cancelada')),
    CONSTRAINT "pendencia_pagamento_apolice_fk" FOREIGN KEY ("apolice_id") REFERENCES "app"."apolice"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "pendencia_pagamento_resolvido_por_fk" FOREIGN KEY ("resolvido_por") REFERENCES "auth"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "pendencia_pagamento_apolice_uk" ON "app"."pendencia_pagamento"("apolice_id");
CREATE INDEX "pendencia_pagamento_status_ix" ON "app"."pendencia_pagamento"("status", "vencimento");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.pendencia_pagamento FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.pendencia_pagamento');
COMMENT ON TABLE app.pendencia_pagamento IS 'Pendente do 1º pagamento: uma por apólice importada do Quiver; o financeiro dá a baixa (16/11/2026)';
COMMENT ON COLUMN app.pendencia_pagamento.vencimento IS 'Quiver: "Data vencimento 1ª parcela"';
COMMENT ON COLUMN app.pendencia_pagamento.forma_pagamento IS 'Quiver: "Forma de pagto 1ª parc" (A Vista, 30 dias)';
COMMENT ON COLUMN app.pendencia_pagamento.quantidade_parcelas IS 'Quiver: "Quantidade de Parcelas"';
COMMENT ON COLUMN app.pendencia_pagamento.status IS 'pendente | paga | cancelada (não vai ser paga). A importação nunca recria nem muda uma baixa.';

CREATE TABLE "app"."pendencia_documento" (
    "id" SERIAL NOT NULL,
    "pessoa_id" INTEGER NOT NULL,
    "apolice_id" INTEGER,
    "tipo" VARCHAR(12) NOT NULL,
    "descricao" TEXT NOT NULL,
    "prazo" DATE,
    "status" VARCHAR(12) NOT NULL DEFAULT 'pendente',
    "origem" VARCHAR(12) NOT NULL DEFAULT 'manual',
    "usuario_id" TEXT,
    "resolvido_em" TIMESTAMPTZ(6),
    "resolvido_por" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pendencia_documento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT pendencia_documento_tipo_ck CHECK (tipo IN ('documento', 'vistoria')),
    CONSTRAINT pendencia_documento_status_ck CHECK (status IN ('pendente', 'enviado', 'concluida', 'descartada')),
    CONSTRAINT pendencia_documento_origem_ck CHECK (origem IN ('manual', 'automatica')),
    CONSTRAINT pendencia_documento_descricao_ck CHECK (length(btrim(descricao)) BETWEEN 1 AND 500),
    CONSTRAINT "pendencia_documento_pessoa_fk" FOREIGN KEY ("pessoa_id") REFERENCES "app"."pessoa"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "pendencia_documento_apolice_fk" FOREIGN KEY ("apolice_id") REFERENCES "app"."apolice"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT "pendencia_documento_usuario_fk" FOREIGN KEY ("usuario_id") REFERENCES "auth"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT "pendencia_documento_resolvido_por_fk" FOREIGN KEY ("resolvido_por") REFERENCES "auth"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION
);
CREATE INDEX "pendencia_documento_status_ix" ON "app"."pendencia_documento"("status");
CREATE INDEX "pendencia_documento_pessoa_ix" ON "app"."pendencia_documento"("pessoa_id");
-- A automática é uma por apólice e tipo: importar de novo não recria (nem a descartada).
CREATE UNIQUE INDEX "pendencia_documento_automatica_uk" ON "app"."pendencia_documento"("apolice_id", "tipo") WHERE origem = 'automatica';
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.pendencia_documento FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.pendencia_documento');
COMMENT ON TABLE app.pendencia_documento IS 'Pendência documental: documento a enviar ou vistoria do carro — quadro do administrativo (16/11/2026)';
COMMENT ON COLUMN app.pendencia_documento.status IS 'pendente | enviado (enviado/agendado, esperando retorno) | concluida | descartada';
COMMENT ON COLUMN app.pendencia_documento.origem IS 'manual (cadastrada no quadro) | automatica (vistoria de apólice nova de Auto, seguro novo, não zero km, na importação)';

-- Telas e permissão do Administrador
INSERT INTO acesso.tela (codigo, nome, rota) VALUES
  ('pendencia_pagamento', 'Pendentes do 1º pagamento', '/financeiro/primeiro-pagamento'),
  ('pendencia_documento', 'Pendências documentais', '/administrativo/pendencias-documentais')
ON CONFLICT (codigo) DO NOTHING;
UPDATE acesso.tela SET nome = 'Pendências de importação' WHERE codigo = 'importacao_pendente';
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo IN ('pendencia_pagamento', 'pendencia_documento')
ON CONFLICT DO NOTHING;

COMMIT;
