-- Modelo de comissão da PORTO configurado (usuário, 24/11/2026: "faça o modelo de comissões da porto"):
-- "Relatório Analítico Comissões" do portal (HTML com extensão .do), um arquivo por ordem de pagamento.
-- O leitor é lib/importacao-comissao.ts (lerPorto); aqui só a chave/data que a tela usa para dizer "configurado".
UPDATE app.importacao_modelo m
   SET coluna_chave = 'Ordem de Pagamento', coluna_data = 'Data de Pagamento',
       descricao = 'Relatório Analítico Comissões do portal da Porto (arquivos .do, um por ordem de pagamento, SUSEPs JM314J e W1542J). Porto, Azul, Itaú, Porto Vida e Mitsui vêm juntos. Pode enviar o mês inteiro de uma vez (até 100 arquivos).'
  FROM app.importacao_sistema s JOIN app.seguradora g ON g.id = s.seguradora_id
 WHERE m.sistema = s.codigo AND m.tipo = 'comissao' AND g.nome = 'Porto Seguro';
