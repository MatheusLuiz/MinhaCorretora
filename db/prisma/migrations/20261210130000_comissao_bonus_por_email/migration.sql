-- Bônus da Sancor informado só por e-mail (usuário, 10/12/2026): a Sancor paga um adicional/bônus todo mês e não manda
-- arquivo, só o valor no e-mail. Nova origem 'bonus' em comissao_recebida (sem arquivo, sem apólice): entra na comissão
-- recebida e no card "Bônus de comissão" do Comparativo; não aparece no "Comissão sem vínculo" (que é só 'extrato').
-- Data: o último dia do mês do crédito (o e-mail não traz o dia). Jul–out/2026 entraram juntos em novembro/2026.
ALTER TABLE app.comissao_recebida DROP CONSTRAINT comissao_recebida_origem_ck;
ALTER TABLE app.comissao_recebida ADD CONSTRAINT comissao_recebida_origem_ck
  CHECK (origem = ANY (ARRAY['baixa'::text, 'ocorrencia'::text, 'extrato'::text, 'bonus'::text]));

-- Os bônus informados por e-mail são lançados pela tela (origem 'bonus').
