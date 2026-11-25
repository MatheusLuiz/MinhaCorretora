BEGIN;

-- CreateTable
CREATE TABLE "app"."variavel_controle" (
    "id" SERIAL NOT NULL,
    "chave" CITEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "tipo" TEXT NOT NULL DEFAULT 'booleano',
    "valor" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "variavel_controle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "variavel_controle_chave_uk" ON "app"."variavel_controle"("chave");

-- =====================================================================
-- SQL MANUAL (não gerado pelo Prisma)
-- =====================================================================

ALTER TABLE app.variavel_controle
  ADD CONSTRAINT variavel_controle_tipo_ck  CHECK (tipo IN ('booleano')),
  ADD CONSTRAINT variavel_controle_valor_ck CHECK (tipo <> 'booleano' OR valor IN ('true', 'false')),
  ADD CONSTRAINT variavel_controle_chave_ck CHECK (chave ~ '^[a-z][a-z0-9_]*$');

COMMENT ON TABLE app.variavel_controle IS 'Variáveis de controle do sistema (Configurações › Sistema). Criadas pelas migrations; a tela só liga/desliga';

CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.variavel_controle
  FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.variavel_controle');

INSERT INTO app.variavel_controle (chave, nome, descricao, tipo, valor) VALUES
  ('cep_api_habilitada',
   'Consulta de CEP por API',
   'Ligada: o CEP é procurado primeiro no banco do sistema e, se não estiver lá, nas APIs de CEP (Integrações), e o endereço encontrado é cadastrado na base; o município é preenchido pelo código IBGE; o código IBGE de estados e municípios é obrigatório. Desligada: a busca de CEP usa só o que está cadastrado no banco e o cadastro de município é manual.',
   'booleano',
   'true');

-- API do IBGE (localidades): preenche município/estado pelo código IBGE.
ALTER TABLE integracao.integracao DROP CONSTRAINT integracao_tipo_ck;
ALTER TABLE integracao.integracao
  ADD CONSTRAINT integracao_tipo_ck CHECK (tipo IN ('CEP', 'CPF', 'CNPJ', 'SEGURADORA', 'IBGE'));

INSERT INTO integracao.integracao (codigo, nome, tipo, base_url, ativo, prioridade, timeout_ms, observacao) VALUES
  ('ibge_localidades', 'IBGE - Localidades', 'IBGE', 'https://servicodados.ibge.gov.br/api/v1/localidades', true, 1, 8000,
   'GET {base_url}/municipios/{codigo}. Pública, sem chave.');

-- Permissão da opção Configurações › Sistema › Variáveis de controle.
INSERT INTO acesso.tela (codigo, nome, rota) VALUES ('variavel_controle', 'Variáveis de controle', NULL);

INSERT INTO acesso.perfil_tela_permissao (perfil_id, tela_id, pode_visualizar, pode_incluir, pode_editar, pode_excluir)
SELECT p.id, t.id, true, true, true, true
  FROM acesso.perfil p CROSS JOIN acesso.tela t
 WHERE p.nome = 'Administrador' AND t.codigo = 'variavel_controle';

COMMIT;
