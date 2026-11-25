-- Menu ADMINISTRATIVO (usuário, 13/11/2026: "crie na sidebar a opção de administrativo. e ali coloque o
-- novo kanban que criou. e as opções de importação de arquivos"). As telas viram páginas do menu:
-- Pendências de importação (saiu de Clientes), Importar dados e Modelos de importação (saíram de
-- Configurações › Importação). Permissões não mudam (mesmos códigos de tela).
BEGIN;

UPDATE acesso.tela SET rota = '/administrativo/pendencias' WHERE codigo = 'importacao_pendente';
UPDATE acesso.tela SET rota = '/administrativo/importacao' WHERE codigo = 'importacao';
UPDATE acesso.tela SET rota = '/administrativo/modelos-importacao' WHERE codigo = 'importacao_modelo';

COMMIT;
