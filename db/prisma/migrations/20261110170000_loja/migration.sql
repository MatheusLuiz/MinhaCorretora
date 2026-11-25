-- Estrutura de lojas (usuário, 10/11/2026: recomeço do zero, normalizado).
-- Fonte: DTWH (banco "seguradora", view dealers."UNION_VIEW_VENDA_VEICULOS"), que
-- não tem cadastro de loja: a loja sai das notas de venda (backend/scripts/importar-lojas-dtwh.ts).
--   bandeira = marca/rede da loja no BI (VW, BYD, HONDA, AUDI...)
--   loja     = a concessionária, chave = código do BI ("1.1" de "1.1 LOJA MATRIZ")
-- funcionario_loja.loja (texto livre) vira funcionario_loja.loja_id (FK).
BEGIN;

-- 1) Bandeiras
CREATE TABLE "app"."bandeira" (
    "id" SERIAL NOT NULL,
    "nome" CITEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bandeira_pkey" PRIMARY KEY ("id"),
    CONSTRAINT bandeira_nome_ck CHECK (btrim(nome::text) <> '')
);
CREATE UNIQUE INDEX "bandeira_nome_uk" ON "app"."bandeira"("nome");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.bandeira FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.bandeira');
COMMENT ON TABLE app.bandeira IS 'Marca/rede das lojas (BANDEIRA_BI do DTWH: VW, BYD, HONDA, AUDI, CAM...)';

-- 2) Lojas
CREATE TABLE "app"."loja" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nome" CITEXT NOT NULL,
    "bandeira_id" INTEGER NOT NULL,
    "empresa" INTEGER,
    "revenda" INTEGER,
    "cnpj" TEXT,
    "municipio_id" INTEGER,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "loja_pkey" PRIMARY KEY ("id"),
    CONSTRAINT loja_codigo_ck CHECK (codigo ~ '^\d+\.\d+$'),
    CONSTRAINT loja_nome_ck CHECK (btrim(nome::text) <> ''),
    CONSTRAINT loja_cnpj_ck CHECK (cnpj IS NULL OR app.cpf_cnpj_valido(cnpj, 'PJ')),
    CONSTRAINT "loja_bandeira_fk" FOREIGN KEY ("bandeira_id") REFERENCES "app"."bandeira"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "loja_municipio_fk" FOREIGN KEY ("municipio_id") REFERENCES "app"."municipio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "loja_codigo_uk" ON "app"."loja"("codigo");
CREATE UNIQUE INDEX "loja_nome_uk" ON "app"."loja"("nome");
CREATE UNIQUE INDEX "loja_cnpj_uk" ON "app"."loja"("cnpj");
CREATE INDEX "loja_bandeira_ix" ON "app"."loja"("bandeira_id");
CREATE INDEX "loja_municipio_ix" ON "app"."loja"("municipio_id");
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.loja FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
CREATE TRIGGER trg_normaliza_cnpj BEFORE INSERT OR UPDATE OF cnpj ON app.loja FOR EACH ROW EXECUTE FUNCTION app.seguradora_normaliza_cnpj();
SELECT auditoria.fn_habilitar_auditoria('app.loja');
COMMENT ON TABLE app.loja IS 'Concessionárias/lojas do grupo. Carga do DTWH (código, nome, bandeira, empresa/revenda); CNPJ, município e situação são da tela.';
COMMENT ON COLUMN app.loja.codigo IS 'Código do BI: prefixo do NOME_EMPRESA ("1.1" de "1.1 LOJA MATRIZ"). Único; é a chave da carga';
COMMENT ON COLUMN app.loja.empresa IS 'EMPRESA do DMS (informativo: NÃO é único entre sistemas; 900.1 Harley Ribeirão e 100.1 Freedom são ambas 100/1)';
COMMENT ON COLUMN app.loja.revenda IS 'REVENDA do DMS (informativo)';
COMMENT ON COLUMN app.loja.ativo IS 'Na carga, loja nova sem venda há mais de 180 dias nasce inativa; depois a tela manda';

-- 3) Funcionário de loja: loja em texto -> FK
ALTER TABLE "app"."funcionario_loja" DROP COLUMN "loja";
ALTER TABLE "app"."funcionario_loja" ADD COLUMN "loja_id" INTEGER;
ALTER TABLE "app"."funcionario_loja" ADD CONSTRAINT "funcionario_loja_loja_fk" FOREIGN KEY ("loja_id") REFERENCES "app"."loja"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "funcionario_loja_loja_ix" ON "app"."funcionario_loja"("loja_id");
COMMENT ON COLUMN app.funcionario_loja.loja_id IS 'Loja onde trabalha (app.loja)';

-- 4) Telas (Configurações › Lojas): Administrador com tudo
INSERT INTO acesso.tela (codigo, nome) VALUES ('bandeira', 'Bandeiras'), ('loja', 'Lojas') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true FROM acesso.perfil p CROSS JOIN acesso.tela t
WHERE p.nome = 'Administrador' AND t.codigo IN ('bandeira', 'loja')
ON CONFLICT (perfil_id, tela_id) DO NOTHING;

COMMIT;
