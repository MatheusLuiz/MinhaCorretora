-- Chassi e placa do veículo segurado na apólice (usuário, 26/11/2026: ligar a venda do carro ao seguro
-- pelo VEÍCULO, não só pelo CPF do comprador — carro comprado no nome do cônjuge/empresa e seguro no motorista).
ALTER TABLE "app"."apolice" ADD COLUMN "chassi" VARCHAR(20);
ALTER TABLE "app"."apolice" ADD COLUMN "placa" VARCHAR(8);

CREATE INDEX "apolice_chassi_ix" ON "app"."apolice"("chassi");

COMMENT ON COLUMN app.apolice.chassi IS 'Chassi do veículo segurado (relatório do Teleport), maiúsculo e sem espaços. Liga a apólice a app.venda_veiculo.chassi.';
COMMENT ON COLUMN app.apolice.placa IS 'Placa do veículo segurado (Teleport), só letras e números; NULL quando a placa ainda não existe (A/C).';
