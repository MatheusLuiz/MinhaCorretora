-- Código IBGE obrigatório em estado e município (com ou sem consulta por API).
-- Falha (e nada é aplicado) se existir algum sem código.
BEGIN;

-- AlterTable
ALTER TABLE "app"."estado" ALTER COLUMN "codigo_ibge" SET NOT NULL;

-- AlterTable
ALTER TABLE "app"."municipio" ALTER COLUMN "codigo_ibge" SET NOT NULL;

-- A descrição da variável de CEP deixa de dizer que o IBGE é opcional.
UPDATE app.variavel_controle
   SET descricao = 'Ligada: o CEP é procurado primeiro no banco do sistema e, se não estiver lá, nas APIs de CEP (Integrações), e o endereço encontrado é cadastrado na base; no cadastro de município, o código IBGE preenche nome e estado pela API do IBGE. Desligada: a busca de CEP usa só o que está cadastrado no banco e o município é digitado à mão. Em ambos os casos o código IBGE de estados e municípios é obrigatório.'
 WHERE chave = 'cep_api_habilitada';

COMMIT;
