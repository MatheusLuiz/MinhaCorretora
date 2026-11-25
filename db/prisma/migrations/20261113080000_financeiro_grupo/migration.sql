-- Financeiro vira grupo do menu (usuário, 13/11/2026: "não tem que ter uma opção de parcelas pendentes
-- dentro, justamente para que caso eu tenha outras opções de financeiro eu coloque"). A tela
-- "financeiro" passa a ser a opção Parcelas pendentes; cada opção futura do Financeiro terá a sua tela.
-- As permissões (por tela_id) continuam valendo.
UPDATE acesso.tela
SET codigo = 'parcelas_pendentes', nome = 'Financeiro › Parcelas pendentes', rota = '/financeiro/parcelas-pendentes'
WHERE codigo = 'financeiro';
