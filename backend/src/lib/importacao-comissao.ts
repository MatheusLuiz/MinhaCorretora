/**
 * Importação dos EXTRATOS DE COMISSÃO das seguradoras (app.comissao_arquivo → app.comissao_recebida, origem 'extrato').
 * Usuário, 24/11/2026: o Prestamista da Sancor não foi baixado no Quiver em 2026; o extrato do portal da
 * seguradora passa a ser a fonte da comissão recebida dela no período que ele cobre.
 *
 * Cada seguradora tem o seu leitor (LEITORES). Uma importação:
 *  - descarta arquivo repetido (mesmo conteúdo de outro já importado/enviado junto);
 *  - ignora linha idêntica que já veio em outro arquivo do mesmo lote (relatórios com períodos sobrepostos);
 *  - substitui as linhas de extrato da seguradora nas datas de pagamento cobertas (pode reimportar);
 *  - tira as baixas/ocorrências do Quiver da seguradora nesse período (fn_comissao_remover_cobertas_por_extrato).
 */
import { Prisma } from "../generated/prisma/client";
import { prisma } from "./prisma";
import { chave, lerXlsx } from "./planilhas";

export type LinhaExtrato = Omit<Prisma.comissao_recebidaCreateManyInput, "origem" | "arquivo_id" | "seguradora" | "ramo_id"> & {
  data_recebimento: Date;
  valor: number;
  /** nome do ramo do cadastro (app.ramo.nome); null = pelo nº da apólice / código do ramo depois de gravar */
  ramoCadastro: string | null;
  /** chave para descartar a mesma linha vinda em dois arquivos */
  assinatura: string;
  /** texto da seguradora da linha (grupo Porto: PORTO SEGURO / AZUL / ITAU); senão, a do arquivo */
  seguradoraLinha?: string;
  /**
   * Lote de pagamento (Porto: nº da ordem de pagamento, gravado em `recibo`). Com lote, reimportar substitui
   * só as linhas daquele lote; sem lote, as do período (datas de pagamento) do arquivo.
   */
  lote?: string;
};

type Leitor = (conteudo: Buffer, nome: string) => LinhaExtrato[];

const dia = (s: string | undefined) => {
  const m = (s ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00Z`) : null;
};
/** Número do xlsx (ponto decimal, "138.77"). */
const num = (s: string | undefined) => {
  const t = (s ?? "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const texto = (s: string | undefined) => (s && s.trim() ? s.trim() : null);

/** Sub-ramo do extrato da Sancor → ramo do cadastro. */
const RAMO_SANCOR: Record<string, string> = {
  AUTOMOVEL: "Auto",
  "CARTA VERDE": "Carta Verde",
  "COMPREENSIVO EMPRESARIAL": "Empresarial",
  PRESTAMISTA: "Prestamista (Exceto Habitacional e Rural)",
  "VIDA EM GRUPO": "Vida em grupo",
  "VIDA INDIVIDUAL": "Vida",
  GARANTIA: "Garantia",
  "RD EQUIPAMENTOS": "Riscos diversos",
  "SEGURO GARANTIA - SETOR PUBLICO": "Garantia Segurado - Setor Público",
};

/** Extrato do portal da Sancor: .xlsx, aba "Commissions", uma linha por pagamento. */
function lerSancor(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const linhas = lerXlsx(conteudo);
  const i = linhas.findIndex((l) => l.includes("Data de Pagamento") && l.includes("Valor Bruto (R$)"));
  if (i < 0) throw new Error(`${nome}: não é o extrato de comissões da Sancor (sem "Data de Pagamento" / "Valor Bruto (R$)").`);
  const cab = linhas[i]!;
  const col = (r: string[], c: string) => r[cab.indexOf(c)];
  const saida: LinhaExtrato[] = [];
  for (const r of linhas.slice(i + 1)) {
    if (r.every((v) => !v.trim())) continue;
    // linha de TOTAIS no fim do extrato: só os valores, sem apólice nem data
    if (!texto(col(r, "Apólice")) && !texto(col(r, "Data de Pagamento"))) continue;
    const pagamento = dia(col(r, "Data de Pagamento"));
    const valor = num(col(r, "Valor Bruto (R$)"));
    if (!pagamento || valor === null) throw new Error(`${nome}: linha sem data de pagamento ou valor bruto (${r.join(" | ").slice(0, 120)}).`);
    const doc = (col(r, "CPF/CNPJ Segurado") ?? "").replace(/\D/g, "");
    const subRamo = texto(col(r, "Sub-Ramo"));
    saida.push({
      data_recebimento: pagamento,
      data_recibo: dia(col(r, "Criado em")),
      cliente: texto(col(r, "Segurado")),
      cliente_documento: doc.length === 11 || doc.length === 14 ? doc : null,
      apolice: texto(col(r, "Apólice")),
      endosso: texto(col(r, "Endosso")),
      parcela: texto(col(r, "Parcela")),
      produto: subRamo,
      ramo: texto(col(r, "Ramo")),
      tipo_parcela: texto(col(r, "Tipo de Pagamento")),
      premio: num(col(r, "Prêmio Tarifário (R$)")),
      percentual: num(col(r, "Comissão (%)")),
      valor,
      valor_liquido: num(col(r, "Valor Líquido (R$)")),
      ramoCadastro: RAMO_SANCOR[chave(subRamo ?? "")] ?? null,
      assinatura: r.join("\u0001"),
    });
  }
  return saida;
}

/** "1.234,56" / "-43,32" → número */
const numBr = (s: string | undefined) => {
  const t = (s ?? "").replace(/&nbsp;/g, "").trim();
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const semTags = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Extrato da PORTO (usuário, 24/11/2026: pasta "7 - Porto Seguro\comissoes\...\JM314J"): o portal baixa o
 * "Relatório Analítico Comissões" como HTML com extensão .do — um arquivo por ORDEM DE PAGAMENTO (dia × SUSEP
 * favorecida JM314J / W1542J). Cabeçalho: ordem, data de pagamento, empresa, SUSEP favorecida; depois um bloco
 * por SUSEP de produção com uma linha por parcela: Histórico (cliente), Marca (Porto / Azul / Itaú — o grupo
 * Porto vem junto), Sucursal, Ramo (código Porto: 531 Auto, 114 Residencial/Imobiliária, 1391 Vida…), Apl/Prop,
 * Fat/Eds, Parcela, Carne, Data, Prêmio líq., Taxa, Comissão, Tipo (45 fracionada, 69/70 total, 72
 * cancelamento, 46 restituição, 44 agenciamento, cartões…). Rodapé: comissão bruta, INSS, IRRF, ISS, líquido.
 * Confere: a soma das linhas tem de bater com a comissão bruta do rodapé.
 */
function lerPorto(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const html = conteudo.toString("latin1").replace(/<!--[\s\S]*?-->/g, "");
  const campo = (rotulo: string) => {
    const m = html.match(new RegExp(`${rotulo}\\s*</td>\\s*<td[^>]*>([\\s\\S]*?)</td>`, "i"));
    return m ? semTags(m[1]!) : "";
  };
  const ordem = campo("Ordem de Pagamento:").replace(/\D/g, "");
  const pagamento = dia(campo("Data de Pagamento:"));
  const favorecida = campo("Susep Favorecida:").split(" ")[0] ?? "";
  if (!/Analítico dos Pagamentos de Comissões|Analitico dos Pagamentos de Comissoes/i.test(html) || !ordem || !pagamento)
    throw new Error(`${nome}: não é o "Relatório Analítico Comissões" da Porto (sem ordem ou data de pagamento).`);

  // Rodapé: Comissão Bruta | INSS | IRRF | ISS | Líquido | Débito/Crédito | A pagar
  const rodape = html.match(/A pagar<\/td>\s*<\/tr>\s*<tr>((?:\s*<td[^>]*>[^<]*<\/td>){7})/i);
  const totais = rodape ? [...rodape[1]!.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((x) => numBr(x[1])) : [];
  const bruto = totais[0] ?? null;
  const liquido = totais[4] ?? null;
  if (bruto === null) throw new Error(`${nome}: rodapé com a comissão bruta não encontrado.`);

  const saida: LinhaExtrato[] = [];
  // Blocos por SUSEP de produção; dentro, linhas de 13 colunas.
  const blocos = html.split(/Susep de Produção:/i).slice(1);
  for (const bloco of blocos) {
    const susep = semTags(bloco.slice(0, bloco.indexOf("</td>"))).split(" ")[0] ?? "";
    for (const tr of bloco.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const tds = [...tr[1]!.matchAll(/<td(?:\s[^>]*)?>([\s\S]*?)<\/td>/g)].map((x) => semTags(x[1]!));
      if (tds.length !== 13 || !/^\d{4}-\d{2}-\d{2}$/.test(tds[8]!)) continue; // cabeçalhos e separadores
      const [historico, marca, sucursal, ramo, apolice, endosso, parcela, carne, data, premio, taxa, comissao, tipo] = tds as [
        string, string, string, string, string, string, string, string, string, string, string, string, string,
      ];
      const valor = numBr(comissao);
      if (valor === null) throw new Error(`${nome}: comissão inválida na linha de ${historico}.`);
      const marcaSeg = chave(marca) === "PORTO" ? "PORTO SEGURO" : chave(marca);
      saida.push({
        data_recebimento: pagamento,
        data_recibo: new Date(`${data}T00:00:00Z`),
        cliente: historico || null,
        apolice: apolice || null,
        endosso: endosso || null,
        parcela: parcela || null,
        ramo: ramo || null,
        produto: marca || null,
        tipo_parcela: tipo || null,
        tipo_documento: `SUSEP ${favorecida} / ${susep} · sucursal ${sucursal}${carne && carne !== "0" ? ` · carnê ${carne}` : ""}`,
        recibo: ordem,
        premio: numBr(premio),
        percentual: numBr(taxa),
        valor,
        valor_liquido: liquido !== null && bruto ? Math.round(((valor * liquido) / bruto) * 100) / 100 : null,
        ramoCadastro: null,
        seguradoraLinha: marcaSeg,
        lote: ordem,
        assinatura: [ordem, susep, ...tds].join("\u0001"),
      });
    }
  }
  const soma = Math.round(saida.reduce((s, l) => s + l.valor, 0) * 100) / 100;
  if (Math.abs(soma - bruto) > 0.05)
    throw new Error(`${nome}: a soma das linhas (${soma.toFixed(2)}) não bate com a comissão bruta do rodapé (${bruto.toFixed(2)}).`);
  return saida;
}

/** Leitor por seguradora (chave do nome). Seguradora sem leitor: o arquivo fica "aguardando". */
const LEITORES: Record<string, Leitor> = { SANCOR: lerSancor, "PORTO SEGURO": lerPorto };

export const temLeitor = (seguradora: string) => !!LEITORES[chave(seguradora)];

export type ResultadoExtrato = {
  seguradora: string;
  arquivos: { id: number; nome: string; situacao: string; linhas: number; observacao: string }[];
  linhas: number;
  repetidas: number;
  valor: number;
  periodo: { de: string; ate: string } | null;
  substituidas: number;
  quiverRemovidas: number;
  /** Apólices do ciclo que receberam a comissão pelo % do extrato. */
  apolicesComissao: number;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Importa os arquivos (mesma seguradora). Arquivos já importados entram de novo (reimportação):
 * as linhas antigas do período são substituídas.
 */
export async function importarExtratos(arquivoIds: number[]): Promise<ResultadoExtrato> {
  const arquivos = await prisma.comissao_arquivo.findMany({
    where: { id: { in: arquivoIds } },
    orderBy: { id: "asc" },
    select: { id: true, nome: true, conteudo: true, seguradora_id: true, seguradora: { select: { nome: true } } },
  });
  if (!arquivos.length) throw new Error("Nenhum arquivo para importar.");
  const segs = new Set(arquivos.map((a) => a.seguradora_id));
  if (segs.size > 1) throw new Error("Importe os arquivos de uma seguradora por vez.");
  const seguradoraId = arquivos[0]!.seguradora_id;
  const nomeSeg = arquivos[0]!.seguradora.nome;
  const leitor = LEITORES[chave(nomeSeg)];
  if (!leitor) throw new Error(`O modelo de comissão da ${nomeSeg} ainda não foi configurado.`);
  const seguradoraTexto = chave(nomeSeg); // mesmo texto do Quiver (ex.: SANCOR)

  const idDoRamo = new Map((await prisma.ramo.findMany({ select: { id: true, nome: true } })).map((r) => [chave(r.nome), r.id]));

  // conteúdo já visto (outros arquivos da seguradora já importados e os deste lote)
  const anteriores = await prisma.comissao_arquivo.findMany({
    where: { seguradora_id: seguradoraId, situacao: "importado", id: { notIn: arquivoIds } },
    select: { id: true, conteudo: true },
  });
  const vistos = new Map<string, number>(anteriores.map((a) => [Buffer.from(a.conteudo).toString("base64"), a.id]));

  const resumo: ResultadoExtrato["arquivos"] = [];
  const gravar: { arquivoId: number; l: LinhaExtrato }[] = [];
  const periodos = new Map<number, { de: Date; ate: Date }>();
  const assinaturas = new Map<string, number>(); // assinatura → quantas vezes já entrou no lote
  let repetidas = 0;
  for (const a of arquivos) {
    const conteudo = Buffer.from(a.conteudo);
    const b64 = conteudo.toString("base64");
    const igual = vistos.get(b64);
    if (igual !== undefined) {
      resumo.push({ id: a.id, nome: a.nome, situacao: "descartado", linhas: 0, observacao: `Já importado antes (arquivo igual ao #${igual}): não conta de novo.` });
      continue;
    }
    vistos.set(b64, a.id);
    const linhas = leitor(conteudo, a.nome);
    if (!linhas.length) throw new Error(`${a.nome}: nenhuma linha de comissão.`);
    // A mesma linha pode vir em dois arquivos com períodos sobrepostos. Dentro de um arquivo tudo vale
    // (duas linhas iguais = dois pagamentos); de outro arquivo, só o que passar da quantidade já trazida.
    const noArquivo = new Map<string, number>();
    let novas = 0;
    for (const l of linhas) {
      const n = (noArquivo.get(l.assinatura) ?? 0) + 1;
      noArquivo.set(l.assinatura, n);
      if (n <= (assinaturas.get(l.assinatura) ?? 0)) {
        repetidas++;
        continue;
      }
      gravar.push({ arquivoId: a.id, l });
      novas++;
    }
    for (const [s, n] of noArquivo) assinaturas.set(s, Math.max(n, assinaturas.get(s) ?? 0));
    if (!novas) {
      // mesmo relatório baixado de novo (bytes diferentes, linhas iguais)
      resumo.push({ id: a.id, nome: a.nome, situacao: "descartado", linhas: 0, observacao: `Já importado antes: as ${linhas.length} linhas já vieram em outro arquivo.` });
      continue;
    }
    const datas = linhas.map((l) => l.data_recebimento.getTime());
    periodos.set(a.id, { de: new Date(Math.min(...datas)), ate: new Date(Math.max(...datas)) });
    resumo.push({
      id: a.id,
      nome: a.nome,
      situacao: "importado",
      linhas: novas,
      observacao: `${novas} linhas, pagamentos de ${iso(periodos.get(a.id)!.de).split("-").reverse().join("/")} a ${iso(periodos.get(a.id)!.ate).split("-").reverse().join("/")}.`,
    });
  }

  const todos = [...periodos.values()];
  const de = todos.length ? new Date(Math.min(...todos.map((p) => p.de.getTime()))) : null;
  const ate = todos.length ? new Date(Math.max(...todos.map((p) => p.ate.getTime()))) : null;
  const semRamo = [...new Set(gravar.filter((g) => g.l.ramoCadastro && !idDoRamo.has(chave(g.l.ramoCadastro))).map((g) => g.l.ramoCadastro))];
  if (semRamo.length) throw new Error(`Ramo do cadastro não encontrado: ${semRamo.join(", ")}.`);

  // Lotes de pagamento (Porto: ordens): reimportar substitui só as ordens que vieram de novo.
  const lotes = [...new Set(gravar.map((g) => g.l.lote).filter((x): x is string => !!x))];
  const ids = [...periodos.keys()];

  const r = await prisma.$transaction(
    async (tx) => {
      let substituidas = 0;
      if (lotes.length) {
        substituidas = (
          await tx.comissao_recebida.deleteMany({ where: { origem: "extrato", arquivo: { seguradora_id: seguradoraId }, recibo: { in: lotes } } })
        ).count;
      } else if (de && ate) {
        substituidas = (
          await tx.comissao_recebida.deleteMany({
            where: { origem: "extrato", arquivo: { seguradora_id: seguradoraId }, data_recebimento: { gte: de, lte: ate } },
          })
        ).count;
      }
      const dados: Prisma.comissao_recebidaCreateManyInput[] = gravar.map(({ arquivoId, l }) => {
        const { ramoCadastro, assinatura: _a, seguradoraLinha, lote: _l, ...campos } = l;
        return {
          ...campos,
          seguradora: seguradoraLinha ?? seguradoraTexto,
          origem: "extrato",
          arquivo_id: arquivoId,
          ramo_id: ramoCadastro ? (idDoRamo.get(chave(ramoCadastro)) ?? null) : null,
        };
      });
      for (let i = 0; i < dados.length; i += 2000) await tx.comissao_recebida.createMany({ data: dados.slice(i, i + 2000) });

      // Apólice do extrato no sistema: pelo nº, ou no formato do Quiver "sucursal/ramo/apólice-N" (Porto
      // Imobiliária: 007/114/3009232-2 = apólice 3009232 do ramo 114).
      const casa = (a: string, c: string) => Prisma.sql`(${Prisma.raw(a)}.numero = ${Prisma.raw(c)}.apolice
        OR (split_part(${Prisma.raw(a)}.numero, '/', 2) = ${Prisma.raw(c)}.ramo
            AND regexp_replace(split_part(${Prisma.raw(a)}.numero, '/', 3), '-\\d+$', '') = ${Prisma.raw(c)}.apolice))`;
      const doGrupo = Prisma.sql`(SELECT id FROM app.seguradora WHERE id = ${seguradoraId} OR comissao_por_id = ${seguradoraId})`;
      if (ids.length) {
        // Ramo da linha sem ramo: o da apólice no sistema; senão, o mais comum do mesmo código de ramo da seguradora.
        await tx.$executeRaw`
          UPDATE app.comissao_recebida c
             SET ramo_id = (SELECT a.ramo_id FROM app.apolice a
                             WHERE a.seguradora_id IN ${doGrupo} AND ${casa("a", "c")}
                             ORDER BY a.inicio_vigencia DESC LIMIT 1)
           WHERE c.arquivo_id = ANY(${ids}) AND c.ramo_id IS NULL AND c.apolice IS NOT NULL`;
        await tx.$executeRaw`
          UPDATE app.comissao_recebida c SET ramo_id = m.rid
            FROM (SELECT c2.ramo, mode() WITHIN GROUP (ORDER BY c2.ramo_id) AS rid
                    FROM app.comissao_recebida c2 JOIN app.comissao_arquivo f ON f.id = c2.arquivo_id
                   WHERE f.seguradora_id = ${seguradoraId} AND c2.ramo_id IS NOT NULL AND c2.ramo IS NOT NULL
                   GROUP BY 1) m
           WHERE c.arquivo_id = ANY(${ids}) AND c.ramo_id IS NULL AND c.ramo = m.ramo`;
      }
      for (const a of resumo) {
        const p = periodos.get(a.id);
        await tx.comissao_arquivo.update({
          where: { id: a.id },
          data: { situacao: a.situacao, observacao: a.observacao, periodo_de: p?.de ?? null, periodo_ate: p?.ate ?? null },
        });
      }
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT app.fn_comissao_remover_cobertas_por_extrato() AS n`;
      // Comissão da APÓLICE (a "prevista") pelo % do extrato (usuário, 24/11/2026: o Quiver não é confiável;
      // a comissão vem seguradora por seguradora): prêmio líquido × o % mais frequente da apólice no extrato.
      // Casa pelo nº da apólice, na seguradora e nas que vêm no extrato dela (grupo Porto), do ciclo atual.
      const apolicesComissao = await tx.$executeRaw`
        UPDATE app.apolice a
           SET comissao = round(a.premio_liquido * x.pct / 100, 2),
               comissao_quiver = NULL,
               comissao_correcao = 'extrato da seguradora (' || replace(trim_scale(x.pct)::text, '.', ',') || '%)'
          FROM (SELECT c.apolice, c.ramo, mode() WITHIN GROUP (ORDER BY c.percentual) AS pct
                  FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
                 -- % de comissão de verdade: sem estorno (valor negativo) nem lançamento a 100% (agenciamento/recuperação)
                 WHERE c.origem = 'extrato' AND f.seguradora_id = ${seguradoraId} AND c.percentual > 0 AND c.percentual < 100
                   AND c.valor > 0 AND c.apolice IS NOT NULL
                 GROUP BY 1, 2) x
         WHERE ${casa("a", "x")} AND a.premio_liquido > 0 AND a.inicio_vigencia >= '2025-12-01'
           AND a.seguradora_id IN ${doGrupo}`;
      return { substituidas, quiverRemovidas: Number(n), apolicesComissao };
    },
    { timeout: 600_000 },
  );

  return {
    seguradora: nomeSeg,
    arquivos: resumo,
    linhas: gravar.length,
    repetidas,
    valor: Math.round(gravar.reduce((s, g) => s + g.l.valor, 0) * 100) / 100,
    periodo: de && ate ? { de: iso(de), ate: iso(ate) } : null,
    ...r,
  };
}
