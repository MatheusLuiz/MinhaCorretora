-- Teleport Loja pela LOJA de origem (usuário, 08/12/2026: "tudo o que for loja é para entrar como loja mesmo").
-- Antes: Teleport Loja só quando o vendedor era produtor da loja; venda vinda de uma loja (grupo do Quiver com a
-- concessionária, ex.: FULANA/NOVOS.CWB.AUDI.N/TELEPORT) fechada por funcionário da corretora caía em
-- Teleport - Escritório. Agora: passou pelo Teleport e tem loja => Teleport - Loja, mesmo com funcionário da corretora.
-- Não muda comissão (as do Teleport não entram para a corretora).
CREATE OR REPLACE FUNCTION app.apolice_grupo_producao()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.produtor_loja_id IS NOT NULL THEN
    NEW.via_teleport := true;  -- produtor de loja só vende pelo Teleport
  END IF;
  NEW.grupo_producao_id := app.fn_grupo_producao(NEW.canal_venda_id, NEW.produtor_loja_id, NEW.via_teleport);
  IF NEW.via_teleport AND NEW.loja_id IS NOT NULL
     AND NEW.grupo_producao_id = (SELECT g.id FROM app.grupo_producao g WHERE g.codigo = 'TELEPORT_ESCRITORIO') THEN
    NEW.grupo_producao_id := (SELECT g.id FROM app.grupo_producao g WHERE g.codigo = 'TELEPORT_LOJA');
  END IF;
  RETURN NEW;
END;
$function$;

-- A loja agora também decide o grupo: o gatilho roda quando ela muda.
DROP TRIGGER trg_grupo_producao ON app.apolice;
CREATE TRIGGER trg_grupo_producao BEFORE INSERT OR UPDATE OF canal_venda_id, produtor_loja_id, via_teleport, grupo_producao_id, loja_id
  ON app.apolice FOR EACH ROW EXECUTE FUNCTION app.apolice_grupo_producao();
