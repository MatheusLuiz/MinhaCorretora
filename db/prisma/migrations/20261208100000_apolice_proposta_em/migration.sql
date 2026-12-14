-- Data em que a PROPOSTA foi gerada (usuário, 08/12/2026: "a data de emissão quer dizer quando foi gerado a proposta";
-- a seguradora pode levar ~15 dias para mandar o nº da apólice). Quiver: coluna "Data Proposta"; só Teleport: "Data de
-- Emissão" do Teleport. O dashboard de produção conta por ela no filtro "Proposta: Emissão". emitida_em continua sendo a
-- data de emissão da apólice pela seguradora.
ALTER TABLE app.apolice ADD COLUMN proposta_em date;
COMMENT ON COLUMN app.apolice.proposta_em IS 'Data em que a proposta foi gerada (Quiver: Data Proposta; Teleport: Data de Emissão).';
CREATE INDEX apolice_proposta_em_idx ON app.apolice (proposta_em);
