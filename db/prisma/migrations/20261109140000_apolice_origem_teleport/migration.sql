-- Apólices carregadas do relatório do sistema TELEPORT (Volkswagen Corretora),
-- usuário, 09/11/2026: nova origem 'teleport' (id_origem = Certificado TELEPORT).
BEGIN;

ALTER TABLE app.apolice DROP CONSTRAINT apolice_origem_ck;
ALTER TABLE app.apolice ADD CONSTRAINT apolice_origem_ck CHECK (origem IN ('sistema', 'quiver', 'teleport'));
COMMENT ON COLUMN app.apolice.origem IS 'sistema = criada aqui; quiver = carregada do sistema antigo/Quiver; teleport = carregada do relatório do Teleport';
COMMENT ON COLUMN app.apolice.id_origem IS 'Id na origem: apólice do sistema antigo (quiver) ou Certificado TELEPORT (teleport)';

-- Renovação vinda de carga (quiver ou teleport) pode vir sem a apólice anterior.
CREATE OR REPLACE FUNCTION app.apolice_valida_tipo_seguro()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_exige boolean;
  v_nome  text;
BEGIN
  SELECT exige_apolice_anterior, nome INTO v_exige, v_nome
    FROM app.tipo_seguro WHERE id = NEW.tipo_seguro_id;

  IF v_exige AND NEW.apolice_anterior_id IS NULL AND NEW.origem = 'sistema' THEN
    RAISE EXCEPTION 'Apólice do tipo "%" precisa informar a apólice anterior.', v_nome;
  ELSIF NOT v_exige AND NEW.apolice_anterior_id IS NOT NULL THEN
    RAISE EXCEPTION 'Apólice do tipo "%" não pode ter apólice anterior.', v_nome;
  END IF;
  RETURN NEW;
END;
$function$;

COMMIT;
