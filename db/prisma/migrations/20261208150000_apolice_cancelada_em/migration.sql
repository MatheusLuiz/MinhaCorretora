-- Data do CANCELAMENTO da apólice (usuário, 08/12/2026: "produzi em dezembro de 2025 e ele conta lá; cancelei em março:
-- dezembro não deve alterar, mas quando eu filtrar março deve aparecer essa cancelada"). Quiver: "Data Cancelamento";
-- Teleport: "Cancelamento" (só quando a situação é Cancelada). A produção do mês conta a proposta mesmo se cancelada
-- depois; o card "Canceladas" conta pelo mês do cancelamento.
ALTER TABLE app.apolice ADD COLUMN cancelada_em date;
COMMENT ON COLUMN app.apolice.cancelada_em IS 'Data do cancelamento (Quiver: Data Cancelamento; Teleport: Cancelamento).';
CREATE INDEX apolice_cancelada_em_idx ON app.apolice (cancelada_em);
