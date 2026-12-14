/** Extrato de comissão da AXA ("Minhas comissões" do portal, exportado em PDF). */
import { type LinhaExtrato, dia, numBr, paginasPdfFontes, texto } from './comum';

/**
 * Extrato da AXA (usuário, 02/12/2026; pasta "14 - Axa\comissoes"): a tela "Minhas comissões" do portal exporta .xlsx e
 * .pdf com o mesmo conteúdo, mas o PDF traz também a PARCELA ("2/4") — o usuário escolheu o PDF. Uma linha por crédito:
 * APÓLICE ("02852.2026.0041.0196.0008911": o Quiver grava só o último bloco, "0008911", ou os dígitos todos) e, embaixo,
 * "Endosso N" (sem ele = endosso 0); INÍCIO / FIM de vigência; PRODUTO ("RiscosNomeados", "RCivilGeral"…); CORRETOR;
 * SEGURADO (quebrado em várias linhas); COMISSÃO LÍQUIDA; COMISSÃO BRUTA; IMPOSTOS (IR na linha da apólice, ISS
 * embaixo); "Parcela 2/4"; %; DATA DE CRÉDITO; STATUS ("Paga"). Não há total nem nº de pagamento: cada linha confere
 * líquida + IR + ISS = bruta, e o rodapé "n / N" confere que nenhuma página falta. Só entra o que está "Paga".
 */
export function lerAxa(conteudo: Buffer, nome: string): LinhaExtrato[] {
  if (!conteudo.subarray(0, 4).toString('latin1').startsWith('%PDF'))
    throw new Error(`${nome}: da AXA, envie o PDF de "Minhas comissões" (o .xlsx não traz a parcela).`);
  const paginas = paginasPdfFontes(conteudo, nome);
  const rodapes = paginas.map((p) => p.flatMap((l) => l.itens.map((i) => i.s.match(/^(\d+) \/ (\d+)$/))).find((m) => m));
  if (!/AXA Seguros/.test(paginas[0]?.flatMap((l) => l.itens.map((i) => i.s)).join(' ') ?? '') || rodapes.some((r) => !r))
    throw new Error(`${nome}: não é o PDF de "Minhas comissões" da AXA.`);
  if (Number(rodapes[0]![2]) !== paginas.length) throw new Error(`${nome}: PDF incompleto (${paginas.length} de ${rodapes[0]![2]} páginas).`);

  // colunas pelo x do cabeçalho (com folga para a esquerda)
  const col = (x: number) =>
    x < 160
      ? 'apolice'
      : x < 230
        ? 'vigencia'
        : x < 300
          ? 'produto'
          : x < 370
            ? 'corretor'
            : x < 445
              ? 'segurado'
              : x < 515
                ? 'liquida'
                : x < 585
                  ? 'bruta'
                  : x < 655
                    ? 'impostos'
                    : x < 695
                      ? 'pct'
                      : x < 750
                        ? 'credito'
                        : 'status';
  const campos = (itens: { x: number; s: string }[]) => {
    const c: Record<string, string[]> = {};
    for (const i of itens) (c[col(i.x)] ??= []).push(i.s);
    return c;
  };
  const saida: LinhaExtrato[] = [];
  for (const [p, linhas] of paginas.entries()) {
    const principais = linhas.filter((l) => /^\d{5}\.\d{4}\.\d{4}\.\d{4}\.\d{7}$/.test(l.itens[0]?.s ?? ''));
    for (const [k, l] of principais.entries()) {
      // linhas de baixo do lançamento: entre a linha da apólice e a do lançamento anterior (o PDF desenha de baixo para cima)
      const antes = principais[k - 1]?.y ?? -Infinity;
      const baixo = linhas.filter((o) => o.y < l.y && o.y > antes && !/^(CEP:|Av\.|AXA Seguros)/.test(o.itens[0]?.s ?? '')).sort((a, b) => b.y - a.y);
      const c = campos(l.itens);
      const extra = baixo.map((o) => campos(o.itens));
      const tudo = (k2: string) => [c, ...extra].flatMap((x) => x[k2] ?? []);
      const valores = (k2: string) => (c[k2] ?? []).filter((s) => s !== 'R$');
      const liquida = numBr(valores('liquida')[0]);
      const bruta = numBr(valores('bruta')[0]);
      const ir = numBr(valores('impostos')[0]) ?? 0;
      const iss = numBr(extra.flatMap((x) => x.impostos ?? []).find((s) => s !== 'R$')) ?? 0;
      const credito = dia(c.credito?.[0]);
      const ref = `${nome}, página ${p + 1}, apólice ${l.itens[0]!.s}`;
      if (liquida === null || bruta === null || !credito) throw new Error(`${ref}: valores ou data de crédito ilegíveis.`);
      if (Math.abs(liquida + ir + iss - bruta) > 0.02)
        throw new Error(`${ref}: líquida ${liquida.toFixed(2)} + impostos ${(ir + iss).toFixed(2)} não dá a bruta ${bruta.toFixed(2)}.`);
      const status = (c.status ?? []).join(' ');
      if (!/^Paga$/i.test(status)) continue;
      const apoliceTxt = tudo('apolice');
      const endosso = apoliceTxt[apoliceTxt.indexOf('Endosso') + 1];
      const parcela = tudo('liquida')
        .join(' ')
        .match(/Parcela (\d+)\/(\d+)/);
      const produto = texto(c.produto?.join(' '));
      const vig = tudo('vigencia');
      saida.push({
        data_recebimento: credito,
        cliente: texto(tudo('segurado').join(' ').replace(/\s+/g, ' ')),
        apolice: l.itens[0]!.s,
        endosso: apoliceTxt.includes('Endosso') ? (endosso ?? '0') : '0',
        parcela: parcela?.[1] ?? null,
        ramo: produto,
        produto,
        tipo_parcela: 'Comissão',
        tipo_documento: [
          parcela ? `Parcela ${parcela[1]}/${parcela[2]}` : null,
          `vigência ${vig[0] ?? '?'} a ${vig[1] ?? '?'}`,
          `IR R$ ${ir.toFixed(2)}`,
          `ISS R$ ${iss.toFixed(2)}`,
        ]
          .filter(Boolean)
          .join(' · '),
        percentual: numBr((c.pct?.[0] ?? '').replace('%', '')),
        valor: bruta,
        valor_liquido: liquida,
        ramoCadastro: null,
        assinatura: [l.itens.map((i) => i.s).join(' '), ...baixo.map((o) => o.itens.map((i) => i.s).join(' '))].join('\u0001'),
      });
    }
  }
  if (!saida.length) throw new Error(`${nome}: nenhum lançamento "Paga" no PDF.`);
  return saida;
}
