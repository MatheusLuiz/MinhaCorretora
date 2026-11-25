-- Apólices carregadas do relatório de produção do Quiver (RptAnaliseProducao.CSV),
-- usuário, 09/11/2026: nova origem 'quiver_relatorio' (id_origem = "Código do Documento"
-- do Quiver), para não misturar com os ids do sistema antigo (origem 'quiver').
BEGIN;
ALTER TABLE app.apolice DROP CONSTRAINT apolice_origem_ck;
ALTER TABLE app.apolice ADD CONSTRAINT apolice_origem_ck CHECK (origem IN ('sistema', 'quiver', 'teleport', 'quiver_relatorio'));
COMMENT ON COLUMN app.apolice.origem IS 'sistema = criada aqui; quiver = sistema antigo; teleport = relatório do Teleport; quiver_relatorio = relatório de produção do Quiver';
COMMENT ON COLUMN app.apolice.id_origem IS 'Id na origem: apólice do sistema antigo (quiver), Certificado TELEPORT (teleport) ou Código do Documento do Quiver (quiver_relatorio)';
COMMIT;
