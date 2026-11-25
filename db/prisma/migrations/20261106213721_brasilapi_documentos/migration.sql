-- =====================================================================
-- BrasilAPI (aberta) para CPF, CNPJ e CEP + variáveis de controle de CPF/CNPJ.
-- Só dados (sem mudança de estrutura): o schema.prisma não muda.
-- =====================================================================
BEGIN;

-- CPF da BrasilAPI: valida e devolve a região fiscal (nível 1). Vira a principal;
-- a "CPF - a contratar" (desligada) passa a ser a 2ª.
UPDATE integracao.integracao SET prioridade = 2 WHERE codigo = 'cpf_pendente';

INSERT INTO integracao.integracao (codigo, nome, tipo, base_url, ativo, prioridade, timeout_ms, variavel_ambiente, niveis, observacao) VALUES
  ('brasilapi_cpf', 'BrasilAPI - CPF', 'CPF', 'https://brasilapi.com.br/api/cpf/v1', true, 1, 8000, 'BRASILAPI_TOKEN', ARRAY[1]::smallint[],
   'GET {base_url}/{cpf}. Aberta. Devolve se é válido e as UFs da região fiscal; NÃO traz nome nem situação cadastral.');

-- Todas da BrasilAPI usam o mesmo NOME de variável de ambiente para a chave.
-- A API é aberta: com BRASILAPI_TOKEN vazio no .env, a chamada vai sem chave.
UPDATE integracao.integracao SET variavel_ambiente = 'BRASILAPI_TOKEN' WHERE codigo IN ('brasilapi_cep', 'brasilapi_cnpj');
UPDATE integracao.integracao
   SET observacao = 'GET {base_url}/{cnpj}. Aberta (dados da Minha Receita). Aceita CNPJ alfanumérico. Níveis 2 (situação) e 3 (dados completos).'
 WHERE codigo = 'brasilapi_cnpj';

-- Variáveis de controle, como a de CEP.
INSERT INTO app.variavel_controle (chave, nome, descricao, tipo, valor) VALUES
  ('cpf_api_habilitada',
   'Consulta de CPF por API',
   'Ligada: o CPF tem os dígitos conferidos no sistema e, se válido, é consultado nas APIs de CPF (Integrações); o resultado fica guardado e é reaproveitado até vencer. Desligada: só a conferência dos dígitos, sem chamada externa.',
   'booleano', 'true'),
  ('cnpj_api_habilitada',
   'Consulta de CNPJ por API',
   'Ligada: o CNPJ tem os dígitos conferidos no sistema e, se válido, é consultado nas APIs de CNPJ (Integrações) — razão social, situação cadastral, endereço; o resultado fica guardado e é reaproveitado até vencer. Desligada: só a conferência dos dígitos, sem chamada externa.',
   'booleano', 'true');

COMMIT;