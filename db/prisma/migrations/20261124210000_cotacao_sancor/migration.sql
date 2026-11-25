-- Sancor na cotação integrada (usuário, 24/11/2026: "tenho a da sancor também" — docs.sancorsegurosbrasil.com.br).
-- A Sancor não publica cotação Auto: a integração cota o Residencial Flexível (REST, cabeçalho x-api-key).
-- Desligada até chegarem SANCOR_API_KEY e SANCOR_USER_ID (.env).
BEGIN;

INSERT INTO integracao.integracao (codigo, nome, tipo, base_url, ativo, prioridade, timeout_ms, variavel_ambiente, observacao)
VALUES ('sancor_cotacao', 'Sancor - Cotação', 'SEGURADORA', 'https://api.sancorsegurosbrasil.com.br', false, 1, 60000, 'SANCOR',
        'REST/JSON (docs.sancorsegurosbrasil.com.br). Cota Residencial (produtos 127, 149, 275); não há API de Auto. .env: SANCOR_API_KEY, SANCOR_USER_ID (código SUSEP da corretora na Sancor)')
ON CONFLICT (codigo) DO NOTHING;

UPDATE app.seguradora s SET integracao_id = i.id
  FROM integracao.integracao i
 WHERE i.codigo = 'sancor_cotacao' AND s.nome = 'Sancor' AND s.integracao_id IS NULL;

COMMIT;
