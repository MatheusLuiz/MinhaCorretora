-- Status de cliente sai do banco e de Configurações (usuário, 06/11/2026):
-- a regra (apólice vigente = Ativo; já teve e nenhuma vigente = Inativo;
-- só cotação = ainda não é cliente) fica no backend (lib/situacao-cliente.ts).
-- A view passa a trazer só os FATOS (contagens); quem decide é o código.
BEGIN;

DROP VIEW app.vw_pessoa_situacao;

CREATE VIEW app.vw_pessoa_situacao AS
SELECT p.id AS pessoa_id,
       p.nome AS pessoa,
       p.tipo_pessoa,
       p.cpf_cnpj,
       g.nome::text AS grupo,
       EXISTS (SELECT 1 FROM app.pessoa_ocorrencia o WHERE o.pessoa_id = p.id AND o.ativo) AS especial,
       (SELECT count(*) FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
         WHERE a.pessoa_id = p.id AND s.efeito = 'vigente') AS apolices_vigentes,
       (SELECT count(*) FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
         WHERE a.pessoa_id = p.id AND s.efeito = 'encerrada') AS apolices_encerradas,
       (SELECT count(*) FROM app.cotacao c WHERE c.pessoa_id = p.id AND c.status = 'Em andamento') AS cotacoes_em_andamento
FROM app.pessoa p
JOIN app.grupo_cliente g ON g.id = p.grupo_cliente_id;

GRANT SELECT ON app.vw_pessoa_situacao TO minhacorretora_app;

DROP TABLE app.status_cliente;

-- Tela de permissão do cadastro removido (as permissões saem junto: ON DELETE CASCADE)
DELETE FROM acesso.tela WHERE codigo = 'status_cliente';

COMMIT;