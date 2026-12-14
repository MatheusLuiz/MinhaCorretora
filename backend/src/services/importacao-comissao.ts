/**
 * Importação dos EXTRATOS DE COMISSÃO das seguradoras (app.comissao_arquivo → app.comissao_recebida, origem 'extrato').
 * Usuário, 24/11/2026: o Prestamista da Sancor não foi baixado no Quiver em 2026; o extrato do portal da
 * seguradora passa a ser a fonte da comissão recebida dela no período que ele cobre.
 *
 * Cada seguradora tem o seu leitor (services/extratos-comissao/<seguradora>.ts). Uma importação:
 *  - descarta arquivo repetido (mesmo conteúdo de outro já importado/enviado junto);
 *  - ignora linha idêntica que já veio em outro arquivo do mesmo lote (relatórios com períodos sobrepostos);
 *  - substitui as linhas de extrato da seguradora nas datas de pagamento cobertas (pode reimportar);
 *  - tira as baixas/ocorrências do Quiver da seguradora nesse período (fn_comissao_remover_cobertas_por_extrato).
 */
import { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { lerArquivos } from './arquivos';
import { chave } from '../util/planilhas';
import { leitorDe, type LinhaExtrato } from './extratos-comissao';
import { iso } from './extratos-comissao/comum';

export { formatoDe, leitorDe, temLeitor, type LinhaExtrato } from './extratos-comissao';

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

/**
 * Importa os arquivos (mesma seguradora). Arquivos já importados entram de novo (reimportação):
 * as linhas antigas do período são substituídas.
 */
export async function importarExtratos(arquivoIds: number[]): Promise<ResultadoExtrato> {
  const arquivos = await prisma.comissao_arquivo.findMany({
    where: { id: { in: arquivoIds } },
    orderBy: { id: 'asc' },
    select: { id: true, nome: true, arquivo: { select: { id: true, sha256: true } }, seguradora_id: true, seguradora: { select: { nome: true } } },
  });
  if (!arquivos.length) throw new Error('Nenhum arquivo para importar.');
  const conteudos = await lerArquivos(arquivos.map((a) => a.arquivo.id));
  const segs = new Set(arquivos.map((a) => a.seguradora_id));
  if (segs.size > 1) throw new Error('Importe os arquivos de uma seguradora por vez.');
  const seguradoraId = arquivos[0]!.seguradora_id;
  const nomeSeg = arquivos[0]!.seguradora.nome;
  const leitor = leitorDe(nomeSeg);
  if (!leitor) throw new Error(`O modelo de comissão da ${nomeSeg} ainda não foi configurado.`);
  const seguradoraTexto = chave(nomeSeg); // mesmo texto do Quiver (ex.: SANCOR)

  const idDoRamo = new Map((await prisma.ramo.findMany({ select: { id: true, nome: true } })).map((r) => [chave(r.nome), r.id]));

  // conteúdo já visto (outros arquivos da seguradora já importados e os deste lote), pelo hash SHA-256
  const anteriores = await prisma.comissao_arquivo.findMany({
    where: { seguradora_id: seguradoraId, situacao: 'importado', id: { notIn: arquivoIds } },
    select: { id: true, arquivo: { select: { sha256: true } } },
  });
  const vistos = new Map<string, number>(anteriores.map((a) => [a.arquivo.sha256, a.id]));

  const resumo: ResultadoExtrato['arquivos'] = [];
  const gravar: { arquivoId: number; l: LinhaExtrato }[] = [];
  const periodos = new Map<number, { de: Date; ate: Date }>();
  const assinaturas = new Map<string, number>(); // assinatura → quantas vezes já entrou no lote
  let repetidas = 0;
  for (const a of arquivos) {
    const conteudo = conteudos.get(a.arquivo.id)!;
    const hash = a.arquivo.sha256;
    const igual = vistos.get(hash);
    if (igual !== undefined) {
      resumo.push({
        id: a.id,
        nome: a.nome,
        situacao: 'descartado',
        linhas: 0,
        observacao: `Já importado antes (arquivo igual ao #${igual}): não conta de novo.`,
      });
      continue;
    }
    vistos.set(hash, a.id);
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
      resumo.push({
        id: a.id,
        nome: a.nome,
        situacao: 'descartado',
        linhas: 0,
        observacao: `Já importado antes: as ${linhas.length} linhas já vieram em outro arquivo.`,
      });
      continue;
    }
    const datas = linhas.map((l) => l.data_recebimento.getTime());
    periodos.set(a.id, { de: new Date(Math.min(...datas)), ate: new Date(Math.max(...datas)) });
    resumo.push({
      id: a.id,
      nome: a.nome,
      situacao: 'importado',
      linhas: novas,
      observacao: `${novas} linhas, pagamentos de ${iso(periodos.get(a.id)!.de).split('-').reverse().join('/')} a ${iso(periodos.get(a.id)!.ate).split('-').reverse().join('/')}.`,
    });
  }

  const todos = [...periodos.values()];
  const de = todos.length ? new Date(Math.min(...todos.map((p) => p.de.getTime()))) : null;
  const ate = todos.length ? new Date(Math.max(...todos.map((p) => p.ate.getTime()))) : null;
  const semRamo = [...new Set(gravar.filter((g) => g.l.ramoCadastro && !idDoRamo.has(chave(g.l.ramoCadastro))).map((g) => g.l.ramoCadastro))];
  if (semRamo.length) throw new Error(`Ramo do cadastro não encontrado: ${semRamo.join(', ')}.`);

  // Lotes de pagamento (Porto: ordens): reimportar substitui só as ordens que vieram de novo.
  const lotes = [...new Set(gravar.map((g) => g.l.lote).filter((x): x is string => !!x))];
  const ids = [...periodos.keys()];

  const r = await prisma.$transaction(
    async (tx) => {
      let substituidas = 0;
      if (lotes.length) {
        // Lote "0" = extrato ainda não fechado (HDI, 02/12/2026: o CSV de 26/11 trouxe 23/11 com extrato 0; o de 02/12,
        // as mesmas linhas com extrato 4908 e as do "0" ficavam duplicadas). O "0" não é um lote de verdade: sai pelo
        // PERÍODO dos arquivos novos, nunca o "0" da seguradora inteira.
        const reais = lotes.filter((l) => l !== '0');
        substituidas = (
          await tx.comissao_recebida.deleteMany({
            where: {
              origem: 'extrato',
              arquivo: { seguradora_id: seguradoraId },
              OR: [...(reais.length ? [{ recibo: { in: reais } }] : []), ...(de && ate ? [{ recibo: '0', data_recebimento: { gte: de, lte: ate } }] : [])],
            },
          })
        ).count;
      } else if (de && ate) {
        substituidas = (
          await tx.comissao_recebida.deleteMany({
            where: { origem: 'extrato', arquivo: { seguradora_id: seguradoraId }, data_recebimento: { gte: de, lte: ate } },
          })
        ).count;
      }
      const dados: Prisma.comissao_recebidaCreateManyInput[] = gravar.map(({ arquivoId, l }) => {
        const { ramoCadastro, assinatura: _a, seguradoraLinha, lote: _l, seguradoraPelaApolice: _p, ...campos } = l;
        return {
          ...campos,
          seguradora: seguradoraLinha ?? seguradoraTexto,
          origem: 'extrato',
          arquivo_id: arquivoId,
          ramo_id: ramoCadastro ? (idDoRamo.get(chave(ramoCadastro)) ?? null) : null,
        };
      });
      for (let i = 0; i < dados.length; i += 2000) await tx.comissao_recebida.createMany({ data: dados.slice(i, i + 2000) });

      if (ids.length) {
        await ligarApolices(tx, seguradoraId, ids, false);
        // Marca pela apólice (planilha do chamado da Porto: tudo vem como EMPRESA 1). Mesmo texto dos .do:
        // nome da seguradora em maiúsculas e sem acento (AZUL, ITAU, MITSUI SUMITOMO, PORTO VIDA).
        const pelaApolice = [...new Set(gravar.filter((g) => g.l.seguradoraPelaApolice).map((g) => g.arquivoId))];
        if (pelaApolice.length)
          await tx.$executeRaw`
            UPDATE app.comissao_recebida c
               SET seguradora = x.marca
              FROM (SELECT c2.id, (SELECT translate(upper(s.nome::text), 'ÁÀÃÂÉÊÍÓÔÕÚÇ', 'AAAAEEIOOOUC')
                                     FROM app.apolice a JOIN app.seguradora s ON s.id = a.seguradora_id
                                    WHERE a.id = c2.apolice_id) AS marca
                      FROM app.comissao_recebida c2 WHERE c2.arquivo_id = ANY(${pelaApolice})) x
             WHERE c.id = x.id AND x.marca IS NOT NULL AND c.seguradora IS DISTINCT FROM x.marca`;
      }
      for (const a of resumo) {
        const p = periodos.get(a.id);
        await tx.comissao_arquivo.update({
          where: { id: a.id },
          data: { situacao: a.situacao, observacao: a.observacao, periodo_de: p?.de ?? null, periodo_ate: p?.ate ?? null },
        });
      }
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT app.fn_comissao_remover_cobertas_por_extrato() AS n`;
      const apolicesComissao = await comissaoDasApolices(tx, seguradoraId);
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

// Apólice do extrato no sistema: pelo nº, ou no formato do Quiver "sucursal/ramo/apólice-N" (Porto
// Imobiliária: 007/114/3009232-2 = apólice 3009232 do ramo 114).
// Zeros à esquerda não contam (Tokio: Quiver "0003608821", extrato "3608821").
// HDI: o Quiver tem "878599" ou "01109431878599" (cia+sucursal+RAMO+apólice); o extrato traz ramo 431 e apólice
// 878599 — casa também quando o nº do sistema TERMINA em ramo+apólice.
// Suhai (30/11/2026): o extrato traz "1003112077838" e o Quiver, nas apólices novas, só o final ("12077838" ou
// "112377174") — casa quando o nº do EXTRATO termina no do sistema (≥ 8 dígitos, para não casar número curto à toa).
const casa = (a: string, c: string) => Prisma.sql`(ltrim(${Prisma.raw(a)}.numero, '0') = ltrim(${Prisma.raw(c)}.apolice, '0')
  OR (length(${Prisma.raw(a)}.numero) > length(${Prisma.raw(c)}.apolice) + 2
      AND ${Prisma.raw(a)}.numero LIKE '%' || ${Prisma.raw(c)}.ramo || ${Prisma.raw(c)}.apolice)
  OR (length(${Prisma.raw(a)}.numero) >= 8 AND length(${Prisma.raw(c)}.apolice) > length(${Prisma.raw(a)}.numero)
      AND ${Prisma.raw(c)}.apolice LIKE '%' || ${Prisma.raw(a)}.numero)
  OR (split_part(${Prisma.raw(a)}.numero, '/', 2) = ${Prisma.raw(c)}.ramo
      AND regexp_replace(split_part(${Prisma.raw(a)}.numero, '/', 3), '-\\d+$', '') = ${Prisma.raw(c)}.apolice)
  OR (${Prisma.raw(a)}.numero LIKE '% %'
      AND ltrim(regexp_replace(trim(${Prisma.raw(a)}.numero), '^.* ', ''), '0') = ltrim(${Prisma.raw(c)}.apolice, '0'))
  OR (length(${Prisma.raw(c)}.apolice) = 24
      AND ${Prisma.raw(a)}.numero = substr(${Prisma.raw(c)}.apolice, 6, 4) || right(${Prisma.raw(c)}.apolice, 9))
  OR (${Prisma.raw(c)}.apolice ~ '^[0-9]{5}[.][0-9]{4}[.][0-9]{4}[.][0-9]{4}[.][0-9]{7}$'
      AND (ltrim(${Prisma.raw(a)}.numero, '0') = ltrim(split_part(${Prisma.raw(c)}.apolice, '.', 5), '0')
           OR ${Prisma.raw(a)}.numero = replace(${Prisma.raw(c)}.apolice, '.', '')))
  OR (length(${Prisma.raw(c)}.apolice) >= 7 AND ${Prisma.raw(a)}.numero ~ '^[0-9]+$'
      AND length(${Prisma.raw(a)}.numero) - length(${Prisma.raw(c)}.apolice) BETWEEN 1 AND 7
      AND right(${Prisma.raw(a)}.numero, length(${Prisma.raw(c)}.apolice)) = ${Prisma.raw(c)}.apolice)
  OR (${Prisma.raw(a)}.numero LIKE '%.%' AND ${Prisma.raw(c)}.apolice !~ '[.]'
      AND ltrim(regexp_replace(${Prisma.raw(a)}.numero, '^.*[.]', ''), '0') = ltrim(${Prisma.raw(c)}.apolice, '0')))`;
// HDI (03/12/2026): o Quiver grava "01.109.431.928924" (com pontos); o extrato traz só o último bloco ("928924").
// Porto/Mitsui/Itaú (02/12/2026): o Quiver grava o nº com prefixo colado ("05310720363219" = 0531 07 20363219;
// Itaú "721481185"); o extrato traz só o final (≥ 7 dígitos, prefixo de até 7).
// Sancor (02/12/2026): extrato "0295 0 2025 0111 05 310237915" (24 dígitos); o Quiver grava ano + últimos 9
// ("2025310237915").
// Porto (02/12/2026): Porto Atendimento/Teleport gravam o nº com prefixos separados por espaço
// ("0531 07 19406724", "07 26 0531 19541389", "114 07 4394451"); o extrato traz só o último bloco.
// AXA (02/12/2026): extrato "02852.2026.0041.0196.0008911"; o Quiver grava o último bloco ("0008911") ou os dígitos todos.

/** Seguradora e as que ela paga no extrato (grupo Porto: Azul, Itaú, Mitsui, Porto Vida). */
const grupoDe = (seguradoraId: number) => Prisma.sql`(SELECT id FROM app.seguradora WHERE id = ${seguradoraId} OR comissao_por_id = ${seguradoraId})`;

type Tx = Prisma.TransactionClient;

/**
 * Liga as linhas dos arquivos à apólice do sistema (pelo nº; senão a apólice sem nº do segurado; senão só o CPF/CNPJ
 * pelo nome) e completa o ramo. soSemApolice: mexe só nas linhas ainda sem apólice (religar, sem desfazer o que já casou).
 */
async function ligarApolices(tx: Tx, seguradoraId: number, ids: number[], soSemApolice: boolean) {
  const doGrupo = grupoDe(seguradoraId);
  // Apólice do sistema com que a linha casou (a mais recente): base do filtro por grupo e da aba do cliente.
  await tx.$executeRaw`
    UPDATE app.comissao_recebida c
       SET apolice_id = (SELECT a.id FROM app.apolice a
                          WHERE a.seguradora_id IN ${doGrupo} AND ${casa('a', 'c')}
                            -- apólice criada pelo extrato é de UMA empresa: só liga a linha com o mesmo CPF/CNPJ (10/12/2026)
                            -- Linha SEM CPF/CNPJ só liga se o nº tem uma apólice só: com uma por pessoa (Zurich 9186275,
                            -- Bradesco ABS 2578: um certificado por segurado) não dá para saber de quem é.
                            AND (a.origem IS DISTINCT FROM 'extrato'
                                 OR (nullif(c.cliente_documento, '') IS NULL
                                     AND NOT EXISTS (SELECT 1 FROM app.apolice a3 WHERE a3.seguradora_id = a.seguradora_id
                                                        AND a3.numero = a.numero AND a3.id <> a.id))
                                 OR EXISTS (SELECT 1 FROM app.pessoa p WHERE p.id = a.pessoa_id AND p.cpf_cnpj = c.cliente_documento))
                          -- Nº de várias empresas (10/12/2026, Zurich 9186275): uma apólice por empresa; vale a do CNPJ da linha.
                          ORDER BY EXISTS (SELECT 1 FROM app.pessoa p WHERE p.id = a.pessoa_id AND p.cpf_cnpj = c.cliente_documento) DESC,
                                   a.inicio_vigencia DESC LIMIT 1)
     WHERE c.arquivo_id = ANY(${ids}) AND c.apolice IS NOT NULL ${soSemApolice ? Prisma.sql`AND c.apolice_id IS NULL` : Prisma.empty}`;
  // Nº com vários segurados e linha SEM CPF (usuário, 10/12/2026: "se na mesma e outras seguradoras tiverem isso no
  // futuro"): o CERTIFICADO (coluna endosso do extrato; Bradesco ABS 2578) já ligado antes, no mesmo nº e na mesma
  // seguradora, diz de quem é. Só quando os meses anteriores apontam para UMA apólice só; certificado novo fica sem
  // vínculo até alguém informar o CPF uma vez.
  await tx.$executeRaw`
    UPDATE app.comissao_recebida c
       SET apolice_id = x.apolice_id, cliente_documento = coalesce(nullif(c.cliente_documento, ''), x.doc)
      FROM (SELECT l.id, min(l2.apolice_id) AS apolice_id, min(p.cpf_cnpj) AS doc
              FROM app.comissao_recebida l
              JOIN app.comissao_recebida l2 ON l2.id <> l.id AND l2.apolice_id IS NOT NULL
                   AND ltrim(l2.apolice, '0') = ltrim(l.apolice, '0') AND l2.endosso = l.endosso
              JOIN app.comissao_arquivo f2 ON f2.id = l2.arquivo_id AND f2.seguradora_id = ${seguradoraId}
              JOIN app.apolice a ON a.id = l2.apolice_id
              JOIN app.pessoa p ON p.id = a.pessoa_id
             WHERE l.arquivo_id = ANY(${ids}) AND l.apolice_id IS NULL AND l.apolice IS NOT NULL
               AND nullif(trim(l.endosso), '') IS NOT NULL
               AND (nullif(l.cliente_documento, '') IS NULL OR l.cliente_documento = p.cpf_cnpj)
             GROUP BY l.id HAVING count(DISTINCT l2.apolice_id) = 1) x
     WHERE c.id = x.id`;
  // Não casou pelo número: o CPF/CNPJ do cliente pelo nome, para a linha aparecer na aba Financeiro da ficha
  // (03/12/2026, migrations 20261203130000_comissao_cliente_pelo_nome — filiais → CNPJ da matriz — e
  // 20261203190000_comissao_nome_cortado — nome cortado no extrato). Vem ANTES da regra seguinte, que casa também
  // pelo documento.
  await tx.$queryRaw`SELECT app.fn_comissao_documento_pelo_nome(${ids}::int[])`;
  // A apólice SEM número do mesmo segurado (03/12/2026, migration 20261203120000_comissao_casar_pelo_cliente: o
  // Quiver às vezes traz a apólice sem número).
  await tx.$queryRaw`SELECT app.fn_comissao_casar_pelo_cliente(${ids}::int[])`;
  // Ramo da linha sem ramo: o da apólice no sistema; senão, o mais comum do mesmo código de ramo da seguradora.
  await tx.$executeRaw`
    UPDATE app.comissao_recebida c
       SET ramo_id = a.ramo_id FROM app.apolice a
     WHERE c.arquivo_id = ANY(${ids}) AND c.ramo_id IS NULL AND a.id = c.apolice_id`;
  await tx.$executeRaw`
    UPDATE app.comissao_recebida c SET ramo_id = m.rid
      FROM (SELECT c2.ramo, mode() WITHIN GROUP (ORDER BY c2.ramo_id) AS rid
              FROM app.comissao_recebida c2 JOIN app.comissao_arquivo f ON f.id = c2.arquivo_id
             WHERE f.seguradora_id = ${seguradoraId} AND c2.ramo_id IS NOT NULL AND c2.ramo IS NOT NULL
             GROUP BY 1) m
     WHERE c.arquivo_id = ANY(${ids}) AND c.ramo_id IS NULL AND c.ramo = m.ramo`;
  // Nº que a seguradora pagou e não existe no sistema: cria a apólice (origem 'extrato') quando o CPF/CNPJ é de uma
  // pessoa só (usuário, 04/12/2026: "desde que tenha certeza que seja a pessoa").
  await tx.$queryRaw`SELECT app.fn_comissao_criar_apolice_do_extrato(${ids})`;
}

/**
 * Comissão da APÓLICE (a "prevista") pelo % do extrato da seguradora. Devolve quantas apólices mudaram.
 */
async function comissaoDasApolices(tx: Tx, seguradoraId: number, religar?: { apolices: number[] | null }): Promise<number> {
  const doGrupo = grupoDe(seguradoraId);
  // Religar (14/12/2026: a importação de produção levava 1–2 min por mês só aqui, quase tudo na Yelum): só as apólices
  // que a importação mexeu ou que acabaram de ganhar linha ligada (o resto daria o mesmo valor; null = todas), e só
  // grava o que muda (antes regravava ~7.700 apólices a cada importação, cada uma com linha de auditoria).
  const soEstas = religar?.apolices ? Prisma.sql`AND a.id = ANY(${religar.apolices}::int[])` : Prisma.empty;
  if (religar?.apolices && religar.apolices.length === 0) return 0;
  // Comissão da APÓLICE (a "prevista") pelo % do extrato (usuário, 24/11/2026: o Quiver não é confiável;
  // a comissão vem seguradora por seguradora): prêmio líquido × o % mais frequente da apólice no extrato.
  // Casa pelo nº da apólice, na seguradora e nas que vêm no extrato dela (grupo Porto), do ciclo atual.
  // Apólice que casa com MAIS de um grupo (nº + ramo) do extrato (14/12/2026, Chubb 1180129629: ramos 18 e 51 a 10%):
  // antes o banco escolhia um ao acaso; agora o de mais parcelas (empate: o menor ramo). Só grava o que muda.
  const pct = await tx.$executeRaw`
    UPDATE app.apolice a
       SET comissao = z.comissao, comissao_quiver = NULL, comissao_correcao = z.correcao
      FROM (SELECT DISTINCT ON (a.id) a.id, round(a.premio_liquido * x.pct / 100, 2) AS comissao,
                   'extrato da seguradora (' || replace(trim_scale(x.pct)::text, '.', ',') || '%)' AS correcao
              FROM app.apolice a
              JOIN (SELECT c.apolice, c.ramo, mode() WITHIN GROUP (ORDER BY c.percentual) AS pct, count(*) AS n
                      FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
                     -- % de comissão de verdade: sem estorno (valor negativo) nem lançamento a 100% (agenciamento/recuperação)
                     WHERE c.origem = 'extrato' AND f.seguradora_id = ${seguradoraId} AND c.percentual > 0 AND c.percentual < 100
                       AND c.valor > 0 AND c.apolice IS NOT NULL
                       -- nem agenciamento / bônus (Tokio: AGENCIAMENTO, GANHO EXTRA, GANHE MAIS, CAMPANHA)
                       AND coalesce(c.tipo_parcela, '') !~* 'agenciamento|ganho|ganhe|campanha'
                     GROUP BY 1, 2) x ON ${casa('a', 'x')}
             WHERE a.premio_liquido > 0 AND a.inicio_vigencia >= '2025-12-01' AND a.seguradora_id IN ${doGrupo} ${soEstas}
             ORDER BY a.id, x.n DESC, x.ramo) z
     WHERE a.id = z.id
       AND (a.comissao, a.comissao_quiver, a.comissao_correcao) IS DISTINCT FROM (z.comissao, NULL::numeric, z.correcao)`;
  // Extrato SEM a taxa (HDI: o % é da parcela, a comissão vem adiantada): a comissão da apólice é a SOMA
  // recebida dela no extrato (corretagem − recuperações). Só onde nenhuma linha da apólice traz o %.
  // A mesma apólice em vários ramos do extrato (14/12/2026, Bradesco Auto: 00120, 00460 e 00519 = casco, RCF e APP)
  // soma todos; antes ficava um só, ao acaso (ex.: 258426 com R$ 3,00 do APP em vez de R$ 256,60).
  const soma = await tx.$executeRaw`
    UPDATE app.apolice a
       SET comissao = z.comissao, comissao_quiver = NULL, comissao_correcao = 'extrato da seguradora (soma recebida)'
      FROM (SELECT a.id, round(sum(y.total), 2) AS comissao, max(a.premio_liquido) AS premio
              FROM app.apolice a
              JOIN (SELECT c.apolice, c.ramo, sum(c.valor) AS total
                      FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
                     WHERE c.origem = 'extrato' AND f.seguradora_id = ${seguradoraId} AND c.apolice IS NOT NULL
                     GROUP BY 1, 2
                    HAVING bool_and(c.percentual IS NULL) AND sum(c.valor) > 0) y ON ${casa('a', 'y')}
             WHERE a.premio_liquido > 0 AND a.inicio_vigencia >= '2025-12-01' AND a.seguradora_id IN ${doGrupo} ${soEstas}
             GROUP BY a.id) z
     WHERE a.id = z.id AND z.comissao <= z.premio
       AND (a.comissao, a.comissao_quiver, a.comissao_correcao) IS DISTINCT FROM
           (z.comissao, NULL::numeric, 'extrato da seguradora (soma recebida)')`;
  return pct + soma;
}

/**
 * RELIGAR (usuário, 03/12/2026: "no cadastro dele tem a apólice sim"): a comissão só procurava a apólice na hora em
 * que o extrato era importado; a apólice que chegava DEPOIS pelo Quiver/Teleport ficava sem vínculo para sempre.
 * Passa de novo em todas as linhas de extrato ainda sem apólice, seguradora por seguradora, e refaz a comissão
 * prevista das apólices. Roda no fim de cada importação de produção e pode rodar por script.
 */
export async function religarComissoes(desde?: Date): Promise<{ antes: number; depois: number }> {
  const contar = async () =>
    (await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM app.comissao_recebida WHERE origem = 'extrato' AND apolice_id IS NULL`)[0]!.n;
  const antes = await contar();
  const porSeguradora = await prisma.comissao_arquivo.groupBy({ by: ['seguradora_id'], where: { situacao: 'importado' } });
  for (const { seguradora_id } of porSeguradora) {
    const ids = (await prisma.comissao_arquivo.findMany({ where: { seguradora_id, situacao: 'importado' }, select: { id: true } })).map((a) => a.id);
    await prisma.$transaction(
      async (tx) => {
        // Com `desde` (importação de produção): as linhas ainda sem apólice ANTES de ligar, para saber depois quais ligaram.
        const semApolice = desde
          ? (
              await tx.$queryRaw<{ id: number }[]>`
              SELECT id FROM app.comissao_recebida WHERE arquivo_id = ANY(${ids}::int[]) AND apolice_id IS NULL`
            ).map((l) => l.id)
          : [];
        await ligarApolices(tx, seguradora_id, ids, true);
        // Sem `desde` (script): todas as apólices, como antes. Com: as criadas/alteradas desde o início da importação
        // (inclui as criadas pelo extrato agora) + as que acabaram de ganhar linha ligada.
        const apolices = desde
          ? (
              await tx.$queryRaw<{ id: number }[]>`
                SELECT a.id FROM app.apolice a
                 WHERE a.seguradora_id IN ${grupoDe(seguradora_id)} AND (a.atualizado_em >= ${desde} OR a.criado_em >= ${desde})
                UNION
                SELECT c.apolice_id FROM app.comissao_recebida c WHERE c.id = ANY(${semApolice}::int[]) AND c.apolice_id IS NOT NULL`
            ).map((a) => a.id)
          : null;
        await comissaoDasApolices(tx, seguradora_id, { apolices });
      },
      { timeout: 600_000 },
    );
  }
  return { antes, depois: await contar() };
}
