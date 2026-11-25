-- Cotação de Auto (usuário, 09/11/2026): dados do veículo e perfil de risco,
-- para depois cotar automaticamente nas seguradoras.
--  * ramo.dados_veiculo: o ramo pede os dados do veículo na cotação (Auto).
--  * app.cotacao_auto (1:1 com a cotação): veículo (placa, chassi, FIPE...) e
--    perfil (CEP de pernoite, uso, condutor principal, garagem...).
--  * Integrações novas: VEICULO (consulta por placa/chassi — provedor pago,
--    fica desligado até ter URL e chave) e FIPE (tabela FIPE, API aberta).
--  * integracao.veiculo_cache: resposta da consulta por placa/chassi.
BEGIN;

-- 1) Ramo que pede dados do veículo
ALTER TABLE app.ramo ADD COLUMN dados_veiculo boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN app.ramo.dados_veiculo IS 'true = a cotação deste ramo pede dados do veículo e perfil (aba Veículo e perfil)';
UPDATE app.ramo SET dados_veiculo = true WHERE nome ILIKE 'auto%';

-- 2) Dados de Auto da cotação
CREATE TABLE app.cotacao_auto (
    cotacao_id          integer PRIMARY KEY REFERENCES app.cotacao(id) ON DELETE CASCADE,
    -- veículo
    placa               text,
    chassi              text,
    renavam             text,
    fipe_tipo           text NOT NULL DEFAULT 'carros',
    fipe_codigo         text,
    fipe_valor          numeric(14,2),
    fipe_referencia     text,
    marca               text,
    modelo              text,
    ano_fabricacao      smallint,
    ano_modelo          smallint,
    combustivel         text,
    cor                 text,
    zero_km             boolean NOT NULL DEFAULT false,
    blindado            boolean NOT NULL DEFAULT false,
    kit_gas             boolean NOT NULL DEFAULT false,
    -- perfil de risco
    cep_pernoite        text,
    uso                 text NOT NULL DEFAULT 'particular',
    condutor_e_segurado boolean NOT NULL DEFAULT true,
    condutor_nome       text,
    condutor_cpf        text,
    condutor_nascimento date,
    condutor_sexo       text,
    condutor_estado_civil text,
    garagem_casa        text,
    garagem_trabalho    text,
    jovem_condutor      boolean,
    -- origem dos dados do veículo
    fonte               text NOT NULL DEFAULT 'manual',
    consultado_em       timestamptz(6),
    criado_em           timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em       timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT cotacao_auto_placa_ck CHECK (placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
    CONSTRAINT cotacao_auto_chassi_ck CHECK (chassi ~ '^[A-HJ-NPR-Z0-9]{17}$'),
    CONSTRAINT cotacao_auto_fipe_tipo_ck CHECK (fipe_tipo IN ('carros', 'motos', 'caminhoes')),
    CONSTRAINT cotacao_auto_fipe_valor_ck CHECK (fipe_valor >= 0),
    CONSTRAINT cotacao_auto_anos_ck CHECK (ano_fabricacao BETWEEN 1900 AND 2100 AND ano_modelo BETWEEN 1900 AND 2100),
    CONSTRAINT cotacao_auto_cep_ck CHECK (cep_pernoite ~ '^[0-9]{8}$'),
    CONSTRAINT cotacao_auto_uso_ck CHECK (uso IN ('particular', 'aplicativo', 'comercial')),
    CONSTRAINT cotacao_auto_condutor_cpf_ck CHECK (condutor_cpf ~ '^[0-9]{11}$'),
    CONSTRAINT cotacao_auto_garagem_casa_ck CHECK (garagem_casa IN ('sim', 'nao')),
    CONSTRAINT cotacao_auto_garagem_trabalho_ck CHECK (garagem_trabalho IN ('sim', 'nao', 'nao_usa')),
    CONSTRAINT cotacao_auto_fonte_ck CHECK (fonte IN ('manual', 'fipe', 'consulta'))
);
CREATE INDEX cotacao_auto_placa_ix ON app.cotacao_auto (placa);
CREATE INDEX cotacao_auto_chassi_ix ON app.cotacao_auto (chassi);
CREATE TRIGGER trg_atualizado_em BEFORE UPDATE ON app.cotacao_auto FOR EACH ROW EXECUTE FUNCTION app.set_atualizado_em();
SELECT auditoria.fn_habilitar_auditoria('app.cotacao_auto');
COMMENT ON TABLE app.cotacao_auto IS 'Cotação de Auto: veículo (placa, chassi, FIPE) e perfil de risco (pernoite, uso, condutor, garagem). 1:1 com app.cotacao.';
COMMENT ON COLUMN app.cotacao_auto.uso IS 'particular / aplicativo (Uber, 99...) / comercial';
COMMENT ON COLUMN app.cotacao_auto.garagem_trabalho IS 'sim / nao / nao_usa (não usa o carro para ir ao trabalho)';
COMMENT ON COLUMN app.cotacao_auto.jovem_condutor IS 'Reside com alguém de 18 a 25 anos que dirige o veículo';
COMMENT ON COLUMN app.cotacao_auto.fonte IS 'manual = digitado; fipe = escolhido na tabela FIPE; consulta = veio da consulta por placa/chassi';

-- 3) Integrações: tipos VEICULO e FIPE
ALTER TABLE integracao.integracao DROP CONSTRAINT integracao_tipo_ck;
ALTER TABLE integracao.integracao ADD CONSTRAINT integracao_tipo_ck CHECK (tipo IN ('CEP', 'CPF', 'CNPJ', 'SEGURADORA', 'IBGE', 'VEICULO', 'FIPE'));
INSERT INTO integracao.integracao (codigo, nome, tipo, base_url, ativo, prioridade, timeout_ms, variavel_ambiente, observacao)
VALUES
  ('fipe_parallelum', 'Tabela FIPE (Parallelum)', 'FIPE', 'https://parallelum.com.br/fipe/api/v1', true, 1, 8000, NULL,
   'API aberta da tabela FIPE: marcas, modelos, anos e valor.'),
  ('veiculo_placa', 'Consulta de veículo por placa/chassi', 'VEICULO', NULL, false, 1, 10000, 'VEICULO_API_TOKEN',
   'Provedor pago a contratar. Preencha a URL base, ponha a chave na variável VEICULO_API_TOKEN do .env e ative.')
ON CONFLICT (codigo) DO NOTHING;

-- 4) Cache da consulta por placa/chassi
CREATE TABLE integracao.veiculo_cache (
    chave         text PRIMARY KEY,
    tipo          text NOT NULL,
    dados         jsonb NOT NULL,
    integracao_id integer REFERENCES integracao.integracao(id) ON DELETE RESTRICT,
    consultado_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT veiculo_cache_tipo_ck CHECK (tipo IN ('placa', 'chassi'))
);
CREATE INDEX veiculo_cache_consultado_em_ix ON integracao.veiculo_cache (consultado_em);
COMMENT ON TABLE integracao.veiculo_cache IS 'Resposta da consulta de veículo por placa/chassi (evita pagar a mesma consulta de novo).';

COMMIT;
