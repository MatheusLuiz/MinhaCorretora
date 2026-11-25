-- Modelos de importação voltam para Configurações › Importação (usuário, 13/11/2026: "o modelo de
-- importação continua na tela de configurações... somente a opção de importar e o kanban aparecem
-- naquela listagem"). No menu Administrativo ficam Pendências e Importar dados.
UPDATE acesso.tela SET rota = NULL WHERE codigo = 'importacao_modelo';
