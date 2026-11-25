-- Usuário, 11/11/2026: "crie a integração que nem estava antes" da BrasilAPI (CNPJ, CEP e CPF).
-- As integrações (integracao.integracao) continuam cadastradas, mas as variáveis de controle que as
-- ligam sumiram quando os bancos foram zerados em 10/11 — sem elas o sistema não chama a API.
-- Volta as três, ligadas (mesmo texto das migrations 20261106212609 e 20261106213721).
INSERT INTO app.variavel_controle (chave, nome, descricao, tipo, valor) VALUES
  ('cep_api_habilitada',
   'Consulta de CEP por API',
   'Ligada: o CEP é procurado primeiro no banco do sistema e, se não estiver lá, nas APIs de CEP (Integrações), e o endereço encontrado é cadastrado na base; o município é preenchido pelo código IBGE; o código IBGE de estados e municípios é obrigatório. Desligada: a busca de CEP usa só o que está cadastrado no banco e o cadastro de município é manual.',
   'booleano', 'true'),
  ('cpf_api_habilitada',
   'Consulta de CPF por API',
   'Ligada: o CPF tem os dígitos conferidos no sistema e, se válido, é consultado nas APIs de CPF (Integrações); o resultado fica guardado e é reaproveitado até vencer. Desligada: só a conferência dos dígitos, sem chamada externa.',
   'booleano', 'true'),
  ('cnpj_api_habilitada',
   'Consulta de CNPJ por API',
   'Ligada: o CNPJ tem os dígitos conferidos no sistema e, se válido, é consultado nas APIs de CNPJ (Integrações) — razão social, situação cadastral, endereço; o resultado fica guardado e é reaproveitado até vencer. Desligada: só a conferência dos dígitos, sem chamada externa.',
   'booleano', 'true')
ON CONFLICT (chave) DO NOTHING;
