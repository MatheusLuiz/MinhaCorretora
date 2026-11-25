-- Cotação integrada com as seguradoras (usuário, 24/11/2026: "a diretoria está abrindo as APIs para nós;
-- o que preciso é pré-fazer esse processo, para depois só ajustar os links, token etc.").
--
-- 1) integracao.integracao.configuracao (jsonb): parâmetros de cada seguradora que NÃO são segredo
--    (coberturas padrão, respostas do questionário, oferta preferida, SOAPAction...). O código tem os
--    valores padrão; o que estiver aqui sobrepõe. Segredos (client id/secret, chave, login/senha) ficam
--    SEMPRE no .env, com o prefixo gravado em variavel_ambiente (ex.: HDI → HDI_CLIENT_ID, HDI_API_KEY...).
-- 2) Integrações das 5 seguradoras (desligadas até chegarem as credenciais) e a ligação com a seguradora.
-- 3) integracao.cotacao_calculo: cada cálculo feito pela API (ofertas devolvidas, protocolo, erro).
BEGIN;

-- 1) Parâmetros sem segredo
ALTER TABLE integracao.integracao ADD COLUMN configuracao jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE integracao.integracao ADD CONSTRAINT integracao_configuracao_ck CHECK (jsonb_typeof(configuracao) = 'object');
COMMENT ON COLUMN integracao.integracao.configuracao IS 'Parâmetros sem segredo (ex.: coberturas padrão, respostas do questionário). Sobrepõem os padrões do código (backend/src/lib/cotadores). Segredos ficam no .env';

-- 2) Integrações de cotação (tipo SEGURADORA). URLs de HOMOLOGAÇÃO quando a documentação mostra;
--    produção = trocar a URL base em Configurações › Integrações.
INSERT INTO integracao.integracao (codigo, nome, tipo, base_url, ativo, prioridade, timeout_ms, variavel_ambiente, observacao)
VALUES
  ('hdi_cotacao', 'HDI - Cotação', 'SEGURADORA', 'https://openapi-int.hdi.com.br', false, 1, 60000, 'HDI',
   'REST/JSON (developers.hdi.com.br). Homologação: https://openapi-int.hdi.com.br; produção: https://openapi.hdi.com.br. .env: HDI_CLIENT_ID, HDI_CLIENT_SECRET, HDI_API_KEY, HDI_APPLICATION_ID, HDI_COMPANY_ID, HDI_USER_ID, HDI_SUCURSAL, HDI_SUSEP'),
  ('suhai_cotacao', 'Suhai - Cotação', 'SEGURADORA', NULL, false, 1, 60000, 'SUHAI',
   'SOAP/XML (suhai.atlassian.net/wiki/spaces/SUHAPI). URL do WebService: a Suhai informa junto com o acesso (libera por IP fixo). .env: SUHAI_LOGIN, SUHAI_SENHA (mesmos do Cotador Suhai)'),
  ('bradesco_cotacao', 'Bradesco - Cotação', 'SEGURADORA', NULL, false, 1, 60000, 'BRADESCO',
   'OAuth + certificado (mTLS) (apiportal.bradescoseguros.com.br). Aguardando liberação/documentação da API de cotação Auto. .env: BRADESCO_CLIENT_ID, BRADESCO_CLIENT_SECRET'),
  ('porto_cotacao', 'Porto - Cotação', 'SEGURADORA', 'https://portoapi-hml.portoseguro.com.br', false, 1, 60000, 'PORTO',
   'OAuth2 client_credentials (dev.portoseguro.com.br). Portal público só mostra o token; aguardando a API de cotação. .env: PORTO_CLIENT_ID, PORTO_CLIENT_SECRET'),
  ('tokio_cotacao', 'Tokio Marine - Cotação', 'SEGURADORA', NULL, false, 1, 60000, 'TOKIO',
   'Portal de parceiros (integracao.tokiomarine.com.br) sem documentação aberta; aguardando acesso.')
ON CONFLICT (codigo) DO NOTHING;

-- Liga cada seguradora à sua integração (só se ainda não tiver uma).
UPDATE app.seguradora s SET integracao_id = i.id
  FROM integracao.integracao i
 WHERE s.integracao_id IS NULL
   AND ((i.codigo = 'hdi_cotacao'      AND s.nome = 'HDI')
     OR (i.codigo = 'suhai_cotacao'    AND s.nome = 'Suhai')
     OR (i.codigo = 'bradesco_cotacao' AND s.nome IN ('Bradesco Seguros', 'Bradesco Auto/RE'))
     OR (i.codigo = 'porto_cotacao'    AND s.nome = 'Porto Seguro')
     OR (i.codigo = 'tokio_cotacao'    AND s.nome = 'Tokio Marine'));

-- 3) Histórico dos cálculos pela API
CREATE TABLE integracao.cotacao_calculo (
    id             bigserial PRIMARY KEY,
    cotacao_id     integer NOT NULL REFERENCES app.cotacao(id) ON DELETE CASCADE,
    seguradora_id  integer NOT NULL REFERENCES app.seguradora(id) ON DELETE RESTRICT,
    integracao_id  integer NOT NULL REFERENCES integracao.integracao(id) ON DELETE RESTRICT,
    usuario_id     text,
    -- cotada = trouxe preço; recusada = a seguradora recusou o risco; erro = falha técnica/dado faltando
    situacao       text NOT NULL,
    protocolo      text,
    mensagem       text,
    -- ofertas devolvidas (nome, prêmio total, líquido, franquia, parcelas) e a escolhida
    ofertas        jsonb NOT NULL DEFAULT '[]'::jsonb,
    oferta_escolhida text,
    duracao_ms     integer,
    data_hora      timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT cotacao_calculo_situacao_ck CHECK (situacao IN ('cotada', 'recusada', 'erro'))
);
CREATE INDEX cotacao_calculo_cotacao_ix ON integracao.cotacao_calculo (cotacao_id, seguradora_id, data_hora DESC);
CREATE INDEX cotacao_calculo_data_hora_ix ON integracao.cotacao_calculo (data_hora);
COMMENT ON TABLE integracao.cotacao_calculo IS 'Cada cálculo feito pela API da seguradora (botão Calcular da cotação): ofertas devolvidas, protocolo da seguradora e erro. O prêmio escolhido vai para app.cotacao_seguradora (auditada)';

-- Permissões (as tabelas novas do schema integracao já recebem DML pelo DEFAULT PRIVILEGES; reforço explícito)
GRANT SELECT, INSERT, UPDATE, DELETE ON integracao.cotacao_calculo TO minhacorretora_app;
GRANT USAGE, SELECT ON SEQUENCE integracao.cotacao_calculo_id_seq TO minhacorretora_app;

COMMIT;
