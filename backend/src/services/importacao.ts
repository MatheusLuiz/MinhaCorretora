/**
 * Importação de dados pela tela (Configurações › Importação): regra de negócio. As rotas ficam em
 * routes/importacao.ts.
 *
 *  - Sistemas e modelos de importação (Quiver, Teleport, seguradoras).
 *  - Extratos de COMISSÃO das seguradoras: guarda o arquivo e importa na hora se a seguradora tem leitor.
 *  - Produção (Quiver/Teleport): análise dos arquivos (não grava) e importação em SEGUNDO PLANO, uma por
 *    vez (pode levar minutos; o proxy do Next corta requisições longas). A lógica da importação é a mesma
 *    do script (services/importacao-producao.ts). O cadastro de clientes do Quiver e a planilha de
 *    funcionários continuam vindo das pastas (RELATORIOS_DIR).
 */
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';
import { comCabecalho, dataBr, lerCsv } from '../util/planilhas';
import { idPositivo } from '../util/validacao';
import { guardarArquivos, lerPorHash } from './arquivos';
import { formatoDe, importarExtratos, religarComissoes, temLeitor } from './importacao-comissao';
import { fontesFixas, importarProducao, type ProgressoImportacao, type ResultadoImportacao } from './importacao-producao';
import { codigosDeOutrosMeses } from './importacao-producao/outros-meses';

interface ArquivoEnviado {
  nome: string;
  conteudo: string;
}

interface Analise {
  nome: string;
  tamanho: number;
  modeloId: number | null;
  modelo: string | null;
  sistema: string | null;
  linhas: number;
  meses: { mes: string; linhas: number }[];
  faltam: string[];
  erro: string | null;
}

/** Onde a importação em segundo plano registra as falhas (o log do Fastify serve). */
export interface Registro {
  error(objeto: unknown, mensagem: string): void;
}

/** `maximo`: 10 na produção; 100 nos extratos de comissão (a Porto manda um arquivo por dia de pagamento e SUSEP). */
function decodificar(arquivos: unknown, maximo = 10): { nome: string; bytes: Buffer }[] {
  if (!Array.isArray(arquivos) || !arquivos.length) throw new ErroNegocio('Envie pelo menos um arquivo.');
  if (arquivos.length > maximo) throw new ErroNegocio(`No máximo ${maximo} arquivos por vez.`);
  return (arquivos as ArquivoEnviado[]).map((a) => {
    if (!a || typeof a.nome !== 'string' || typeof a.conteudo !== 'string') throw new ErroNegocio('Arquivo inválido.');
    return { nome: a.nome.slice(0, 200), bytes: Buffer.from(a.conteudo, 'base64') };
  });
}

/** Id do modelo escolhido na tela (obrigatório na importação). */
const lerModeloId = (v: unknown) => idPositivo(v) ?? undefined;

/** Modelos que a importação da produção usa: tipo produção, do Quiver ou do Teleport. */
const MODELO_PRODUCAO = { tipo: 'producao', sistema: { in: ['quiver', 'teleport'] } };

/** Reconhece o modelo de cada arquivo e o que ele traz. */
async function analisar(arquivos: { nome: string; bytes: Buffer }[], modeloId?: number): Promise<Analise[]> {
  // Modelo escolhido na tela (usuário, 16/11/2026: "eu tenho que escolher qual modelo estou usando"):
  // o arquivo tem de ser DESSE modelo. Sem modelo (chamada antiga), reconhece entre os ativos.
  // Só modelos de PRODUÇÃO (Quiver/Teleport): os de comissão das seguradoras têm importação própria (24/11/2026).
  const modelos = (
    await prisma.importacao_modelo.findMany({ where: { ativo: true, ...MODELO_PRODUCAO, ...(modeloId ? { id: modeloId } : {}) }, orderBy: { id: 'asc' } })
  ).map((m) => ({ ...m, coluna_chave: m.coluna_chave ?? '', coluna_data: m.coluna_data ?? '' }));
  if (modeloId && !modelos.length) throw new ErroNegocio('Modelo de importação não encontrado ou desativado.');
  return arquivos.map((a) => {
    const base: Analise = { nome: a.nome, tamanho: a.bytes.length, modeloId: null, modelo: null, sistema: null, linhas: 0, meses: [], faltam: [], erro: null };
    if (!/\.csv$/i.test(a.nome)) return { ...base, erro: 'Envie o relatório em CSV.' };
    let matriz: string[][];
    try {
      matriz = lerCsv(a.bytes);
    } catch {
      return { ...base, erro: 'Não foi possível ler o arquivo.' };
    }
    const cabecalhos = matriz.slice(0, 50).map((l) => l.map((c) => c.trim()));
    const modelo = modelos.find((m) => cabecalhos.some((l) => l.includes(m.coluna_chave)));
    if (!modelo)
      return {
        ...base,
        erro: modeloId
          ? `Este arquivo não é do modelo "${modelos[0]!.nome}" (não tem a coluna "${modelos[0]!.coluna_chave}"). Confira o sistema e o modelo escolhidos.`
          : 'Nenhum modelo de importação reconhece este arquivo (veja Modelos de importação).',
      };
    const cab = cabecalhos.find((l) => l.includes(modelo.coluna_chave))!;
    const obrig = (modelo.colunas_obrigatorias ?? '')
      .split(/\r?\n/)
      .map((c) => c.trim())
      .filter(Boolean);
    const linhas = comCabecalho(matriz, modelo.coluna_chave).filter((r) => r[modelo.coluna_chave]);
    const meses = new Map<string, number>();
    for (const r of linhas) {
      const m = dataBr(r[modelo.coluna_data])?.slice(0, 7);
      if (m) meses.set(m, (meses.get(m) ?? 0) + 1);
    }
    return {
      ...base,
      modeloId: modelo.id,
      modelo: modelo.nome,
      sistema: modelo.sistema,
      linhas: linhas.length,
      meses: [...meses].sort((x, y) => y[1] - x[1]).map(([mes, n]) => ({ mes, linhas: n })),
      faltam: obrig.filter((c) => !cab.includes(c)),
    };
  });
}

/** Arquivo como aparece no andamento e no histórico (modelo e sistema: quiver | teleport). */
// type (não interface): o Prisma só aceita tipo sem index signature como Json se for type alias.
type ArquivoRegistro = {
  nome: string;
  modelo: string | null;
  sistema: string | null;
  linhas: number;
  tamanho: number;
  /** Não veio nesta importação: é o último guardado do mês (importação anterior). */
  reaproveitado?: boolean;
  importado_em?: string;
};

/** Importação em andamento (uma por vez) e o último resultado de cada usuário (em memória). */
let atual: {
  usuarioId: string;
  mes: string;
  simular: boolean;
  inicio: number;
  arquivos: ArquivoRegistro[];
  progresso: ProgressoImportacao | null;
} | null = null;
const ultimos = new Map<
  string,
  {
    id: number | null;
    mes: string;
    simular: boolean;
    arquivos: ArquivoRegistro[];
    segundos: number;
    resultado: ResultadoImportacao | null;
    erro: string | null;
  }
>();

const SISTEMAS = ['quiver', 'teleport'] as const;
type Sistema = (typeof SISTEMAS)[number];
const dataMes = (mes: string) => new Date(`${mes}-01T00:00:00Z`);
const mesesDe = (analise: Analise[]) => [...new Set(analise.flatMap((a) => a.meses.map((m) => m.mes)))];

/**
 * Arquivos guardados do mês (importação gravada mais recente de cada sistema), para completar uma
 * importação feita só com o outro relatório (usuário, 16/11/2026: "quero poder fazer separadamente").
 * Com `conteudo`, traz os bytes; sem, só o resumo para a tela.
 */
async function guardadosDoMes(mes: string, conteudo = false) {
  const r: Partial<Record<Sistema, { nome: string; linhas: number; tamanho: number; criado_em: Date; usuario: string; bytes: Buffer[] }>> = {};
  for (const sistema of SISTEMAS) {
    const ultimo = await prisma.importacao_arquivo.findFirst({
      where: { mes: dataMes(mes), sistema },
      orderBy: { criado_em: 'desc' },
      select: { importacao_id: true },
    });
    if (!ultimo) continue;
    // todos os arquivos desse sistema naquela importação (o Teleport pode vir em mais de um CSV)
    const linhas = await prisma.importacao_arquivo.findMany({
      where: { importacao_id: ultimo.importacao_id, sistema },
      orderBy: { id: 'asc' },
      select: {
        nome: true,
        linhas: true,
        criado_em: true,
        arquivo: { select: { id: true, sha256: true } },
        importacao: { select: { usuario: { select: { name: true } } } },
      },
    });
    const bytes: Buffer[] = [];
    if (conteudo) {
      for (const l of linhas) bytes.push(await lerPorHash(l.arquivo.sha256, l.arquivo.id));
    }
    r[sistema] = {
      nome: linhas.map((l) => l.nome).join(', '),
      linhas: linhas.reduce((s, l) => s + l.linhas, 0),
      tamanho: 0,
      criado_em: linhas[0]!.criado_em,
      usuario: linhas[0]!.importacao.usuario.name,
      bytes,
    };
  }
  return r;
}

// ── Sistemas e modelos (Configurações › Importação › Modelos de importação; 16/11/2026) ──

/** Sistemas (Quiver, Teleport, seguradoras) com quantos modelos cada um tem. */
export async function listarSistemas() {
  const sistemas = await prisma.importacao_sistema.findMany({
    // Quiver e Teleport primeiro; depois as seguradoras em ordem alfabética (24/11/2026).
    orderBy: [{ seguradora_id: { sort: 'asc', nulls: 'first' } }, { nome: 'asc' }],
    select: { id: true, codigo: true, nome: true, descricao: true, ativo: true, seguradora_id: true, _count: { select: { modelos: true } } },
  });
  return { sistemas: sistemas.map(({ _count, ...s }) => ({ ...s, modelos: _count.modelos })) };
}

/** Só se editam nome e descrição: o código é o que o importador conhece. */
export async function alterarSistema(idTexto: string, corpo: { nome?: unknown; descricao?: unknown }, contexto: ContextoAuditoria) {
  const id = idPositivo(idTexto);
  const nome = typeof corpo.nome === 'string' ? corpo.nome.trim() : '';
  const descricao = typeof corpo.descricao === 'string' ? corpo.descricao.trim() : '';
  if (!id) throw new ErroNegocio('Sistema não encontrado.', 404);
  if (!nome) throw new ErroNegocio('Preencha o "Nome".');
  if (nome.length > 60) throw new ErroNegocio('O "Nome" pode ter no máximo 60 caracteres.');
  if (descricao.length > 2000) throw new ErroNegocio('A "Descrição" pode ter no máximo 2000 caracteres.');
  try {
    return await comUsuario(contexto, (tx) =>
      tx.importacao_sistema.update({
        where: { id },
        data: { nome, descricao: descricao || null },
        select: { id: true, codigo: true, nome: true, descricao: true },
      }),
    );
  } catch (e) {
    const codigo = (e as { code?: string }).code;
    if (codigo === 'P2025') throw new ErroNegocio('Sistema não encontrado.', 404);
    if (codigo === 'P2002') throw new ErroNegocio('Já existe um sistema com esse nome.', 409, 'duplicado');
    throw e;
  }
}

/**
 * Modelos ativos para a tela escolher: sistema → modelo (16/11/2026). Com os de COMISSÃO das seguradoras
 * (24/11/2026: "para o meu usuário não está aparecendo"): `tipo` e o nome do sistema vão junto. A seguradora paga no
 * extrato de outra (Bradesco Auto/RE, Vida e Saúde → Bradesco Seguros; Azul/Itaú/Mitsui → Porto; Aliro/Indiana →
 * Yelum) não aparece na comissão: o extrato dela entra pela pagadora (usuário, 10/12/2026).
 */
export async function modelosParaTela() {
  const modelos = await prisma.importacao_modelo.findMany({
    where: {
      ativo: true,
      sistema_ref: { ativo: true },
      OR: [MODELO_PRODUCAO, { tipo: 'comissao', sistema_ref: { seguradora: { is: { comissao_por_id: null } } } }],
    },
    orderBy: [{ sistema_ref: { nome: 'asc' } }, { nome: 'asc' }],
    select: { id: true, nome: true, sistema: true, tipo: true, descricao: true, instrucoes: true, coluna_chave: true, sistema_ref: { select: { nome: true } } },
  });
  // formato: extensões aceitas (03/12/2026). Produção (Quiver/Teleport) é sempre CSV; comissão sem leitor = null.
  return {
    modelos: modelos.map(({ sistema_ref, coluna_chave, ...m }) => ({
      ...m,
      sistemaNome: sistema_ref.nome,
      configurado: !!coluna_chave,
      formato: m.tipo === 'producao' ? ['.csv'] : formatoDe(sistema_ref.nome),
    })),
  };
}

// ── Extratos de COMISSÃO das seguradoras (24/11/2026) ──

/** Guarda os arquivos (aguardando o modelo da seguradora); se a seguradora tem leitor pronto, importa na hora. */
export async function enviarExtratosComissao(corpo: { arquivos?: unknown; modeloId?: unknown }, usuarioId: string) {
  const id = lerModeloId(corpo.modeloId);
  const modelo = id
    ? await prisma.importacao_modelo.findFirst({
        where: { id, ativo: true, tipo: 'comissao' },
        select: { id: true, sistema_ref: { select: { seguradora_id: true, seguradora: { select: { nome: true } } } } },
      })
    : null;
  const seguradoraId = modelo?.sistema_ref.seguradora_id;
  if (!modelo || !seguradoraId) throw new ErroNegocio('Escolha a seguradora e o modelo de comissão.');
  const lista = decodificar(corpo.arquivos, 100);
  if (lista.some((a) => !a.bytes.length)) throw new ErroNegocio('Arquivo vazio.');
  // Formato errado nem é guardado (03/12/2026): diz qual a seguradora pede.
  const formato = formatoDe(modelo.sistema_ref.seguradora?.nome ?? '');
  const errados = formato ? lista.filter((a) => !formato.some((ext) => a.nome.toLowerCase().endsWith(ext))) : [];
  if (errados.length)
    throw new ErroNegocio(
      `${errados.map((a) => a.nome).join(', ')}: formato errado. Da ${modelo.sistema_ref.seguradora?.nome}, envie ${formato!.map((e) => e.slice(1).toUpperCase()).join(' ou ')}.`,
    );
  const guardados = await guardarArquivos(lista.map((a) => ({ nome: a.nome, bytes: a.bytes, origem: 'comissao_extrato', usuarioId })));
  const criados = await prisma.comissao_arquivo.createManyAndReturn({
    data: guardados.map((g) => ({
      seguradora_id: seguradoraId,
      modelo_id: modelo.id,
      nome: g.nome,
      tamanho: g.tamanho,
      arquivo_id: g.id,
      usuario_id: usuarioId,
    })),
    select: { id: true },
  });
  // Seguradora com leitor pronto (ex.: Sancor, 24/11/2026): importa na hora; senão o arquivo fica aguardando.
  if (!temLeitor(modelo.sistema_ref.seguradora?.nome ?? '')) return { enviados: lista.length, importacao: null };
  try {
    return { enviados: lista.length, importacao: await importarExtratos(criados.map((c) => c.id)) };
  } catch (e) {
    const mensagem = e instanceof Error ? e.message : String(e);
    await prisma.comissao_arquivo.updateMany({ where: { id: { in: criados.map((c) => c.id) } }, data: { observacao: `Não importado: ${mensagem}` } });
    throw new ErroNegocio(`Arquivo guardado, mas não importado: ${mensagem}`);
  }
}

export async function listarExtratosComissao() {
  const enviados = await prisma.comissao_arquivo.findMany({
    orderBy: { enviado_em: 'desc' },
    // A tela pagina e filtra (01/12/2026); antes cortava nos 100 mais recentes.
    take: 5000,
    select: {
      id: true,
      arquivo_id: true,
      nome: true,
      tamanho: true,
      situacao: true,
      observacao: true,
      enviado_em: true,
      seguradora: { select: { nome: true } },
      usuario: { select: { name: true } },
    },
  });
  return {
    enviados: enviados.map(({ seguradora, usuario, ...e }) => ({ ...e, seguradora: seguradora.nome, usuario: usuario.name })),
  };
}

// ── Produção (Quiver / Teleport) ──

/** Análise dos arquivos para a tela, sem gravar: modelo, colunas, meses e o que já foi importado de cada mês. */
export async function analisarParaTela(corpo: { arquivos?: unknown; modeloId?: unknown }) {
  const analise = await analisar(decodificar(corpo.arquivos), lerModeloId(corpo.modeloId));
  // para cada mês dos arquivos: o que já foi importado de cada sistema (a tela avisa com o que vai casar)
  const meses = mesesDe(analise);
  const guardados: Record<string, Partial<Record<Sistema, { nome: string; linhas: number; criado_em: Date; usuario: string }>>> = {};
  for (const mes of meses) {
    const g = await guardadosDoMes(mes);
    guardados[mes] = Object.fromEntries(Object.entries(g).map(([s, v]) => [s, { nome: v.nome, linhas: v.linhas, criado_em: v.criado_em, usuario: v.usuario }]));
  }
  // Apólices do mês JÁ GRAVADAS por sistema (usuário, 26/11/2026: "quero que não apareça essa mensagem"):
  // dez/2025–out/2026 foram carregados por script, sem arquivo guardado; com dados no banco a tela não avisa.
  const noBanco: Record<string, { quiver: number; teleport: number }> = {};
  if (meses.length) {
    const contagem = await prisma.$queryRaw<{ mes: string; quiver: number; teleport: number }[]>`
      SELECT to_char(inicio_vigencia, 'YYYY-MM') AS mes,
             count(*) FILTER (WHERE origem = 'quiver_relatorio')::int AS quiver,
             count(*) FILTER (WHERE origem = 'teleport' OR via_teleport)::int AS teleport
        FROM app.apolice
       WHERE to_char(inicio_vigencia, 'YYYY-MM') = ANY(${meses})
       GROUP BY 1`;
    for (const c of contagem) noBanco[c.mes] = { quiver: c.quiver, teleport: c.teleport };
  }
  return { arquivos: analise, guardados, noBanco };
}

/**
 * Confere os arquivos e começa a importação em SEGUNDO PLANO (a tela acompanha em andamento()).
 * mes = "todos": todos os meses que os arquivos trazem, um depois do outro (usuário, 26/11/2026: "aquele
 * arquivo traz a produção de dezembro de 2025 até novembro de 2026" — não precisa importar mês a mês).
 */
export async function iniciarImportacao(corpo: { mes?: unknown; simular?: unknown; arquivos?: unknown; modeloId?: unknown }, usuarioId: string, log: Registro) {
  const mes = String(corpo.mes ?? '');
  const modeloId = lerModeloId(corpo.modeloId);
  if (!modeloId) throw new ErroNegocio('Escolha o sistema e o modelo do arquivo.');
  if (mes !== 'todos' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new ErroNegocio('Informe o mês (AAAA-MM).');
  if (atual) throw new ErroNegocio(`Já há uma importação em andamento (${atual.mes}). Aguarde terminar.`, 409, 'em_andamento');

  const arquivos = decodificar(corpo.arquivos);
  const analise = await analisar(arquivos, modeloId);
  const ruim = analise.find((a) => a.erro || a.faltam.length);
  if (ruim) throw new ErroNegocio(`${ruim.nome}: ${ruim.erro ?? `faltam as colunas ${ruim.faltam.join(', ')}`}`);
  const quiver = arquivos.filter((_, i) => analise[i]!.sistema === 'quiver');
  const teleport = arquivos.filter((_, i) => analise[i]!.sistema === 'teleport');
  // Quiver e Teleport juntos OU um de cada vez (usuário, 16/11/2026).
  if (quiver.length > 1) throw new ErroNegocio('Envie só um relatório do Quiver por vez.');
  const mesesDosArquivos = mesesDe(analise).sort();
  const meses = mes === 'todos' ? mesesDosArquivos : [mes];
  if (!meses.length || !meses.every((m) => mesesDosArquivos.includes(m))) throw new ErroNegocio(`Nenhum dos arquivos tem apólices de ${mes}.`);

  // A tela não simula mais (16/11/2026): só simula se pedirem explicitamente.
  const simular = corpo.simular === true;
  const nomesModelo = new Map(
    (await prisma.importacao_modelo.findMany({ where: { ativo: true, ...MODELO_PRODUCAO }, orderBy: { id: 'asc' } })).map((m) => [m.sistema, m.nome]),
  );
  const emAndamento = {
    usuarioId,
    mes: meses[0]!,
    simular,
    inicio: Date.now(),
    arquivos: [] as ArquivoRegistro[],
    progresso: null as ProgressoImportacao | null,
  };
  atual = emAndamento;
  ultimos.delete(usuarioId);

  // segundo plano: a resposta sai já
  void (async () => {
    // Início da importação (com folga para relógio): o religar no fim só refaz a comissão das apólices mexidas desde aqui.
    const inicioGeral = new Date(Date.now() - 60_000);
    let gravouAlgum = false;
    try {
      for (const mes of meses) {
        const registroArquivos: ArquivoRegistro[] = analise.map((a) => ({
          nome: a.nome,
          modelo: a.modelo,
          sistema: a.sistema,
          linhas: a.linhas,
          tamanho: a.tamanho,
        }));
        // O relatório que não veio: o último guardado do mês (importação gravada), se houver.
        const guardados = await guardadosDoMes(mes, true);
        const reaproveitar = (sistema: Sistema): Buffer[] => {
          const g = guardados[sistema];
          if (!g) return [];
          registroArquivos.push({
            nome: g.nome,
            modelo: nomesModelo.get(sistema) ?? sistema,
            sistema,
            linhas: g.linhas,
            tamanho: g.bytes.reduce((s, b) => s + b.length, 0),
            reaproveitado: true,
            importado_em: g.criado_em.toISOString(),
          });
          return g.bytes;
        };
        const fonteQuiver: Buffer | null = quiver[0]?.bytes ?? reaproveitar('quiver')[0] ?? null;
        // Junta nos dois sentidos, em silêncio (usuário, 01/12/2026: escolheu "juntar sem avisar"; a tela não
        // mostra mais com o que vai casar). Sem isso a venda do Teleport não se liga à apólice do Quiver:
        // duplica (uma "só Teleport" + a do Quiver) e o vendedor não é preenchido.
        const fontesTeleport: Buffer[] = teleport.length ? teleport.map((t) => t.bytes) : reaproveitar('teleport');
        emAndamento.mes = mes;
        emAndamento.arquivos = registroArquivos;
        emAndamento.progresso = null;
        const inicio = Date.now();
        let resultado: ResultadoImportacao | null = null;
        let erro: string | null = null;
        try {
          resultado = await importarProducao({
            mes,
            simular,
            usuarioId,
            fontes: { quiver: fonteQuiver, teleport: fontesTeleport, ...fontesFixas() },
            quiverEnviado: quiver.length > 0,
            aoProgredir: (p) => {
              // Só o Teleport enviado (usuário, 07/12/2026): o Quiver do mês é usado para casar, mas a tela não mostra o nome.
              emAndamento.progresso = !quiver.length && p.etapa === 'Lendo o relatório do Quiver' ? { ...p, etapa: 'Lendo a produção já importada do mês' } : p;
            },
          });
          // Apólices de OUTROS meses que vieram no Quiver enviado e não estão no sistema: cada uma no mês dela
          // (08/12/2026). Uma vez só, na 1ª volta; "todos" já importa cada mês do arquivo.
          if (quiver[0] && mes === meses[0]) {
            try {
              const faltam = await codigosDeOutrosMeses(quiver[0].bytes, meses);
              for (const [outro, codigos] of faltam) {
                emAndamento.progresso = { etapa: `Apólices de ${outro} que vieram neste arquivo` };
                const r = await importarProducao({
                  mes: outro,
                  simular,
                  usuarioId,
                  fontes: { quiver: quiver[0].bytes, teleport: [], ...fontesFixas() },
                  somenteCodigos: codigos,
                });
                resultado.relatorio.push(`\nDe ${outro}, que vieram neste arquivo e não estavam no sistema: ${r.numeros.apolices} (${codigos.join(', ')})`);
                resultado.docInvalido.push(...r.docInvalido);
              }
            } catch (e) {
              log.error(e, 'não importou as apólices de outros meses');
              resultado.relatorio.push(`\nApólices de outros meses não importadas: ${e instanceof Error ? e.message : String(e)}`);
            }
          }
        } catch (e) {
          erro = e instanceof Error ? e.message : String(e);
          log.error(e, 'importação falhou');
        }
        // Apólices novas: liga a comissão dos extratos que já estavam no sistema esperando por elas (03/12/2026:
        // antes só casava na hora de importar o extrato). Falhar aqui não desfaz a importação.
        // (14/12/2026: uma vez só, no fim de todos os meses; antes rodava a cada mês e levava 1–2 min cada.)
        if (resultado && !simular) gravouAlgum = true;
        let id: number | null = null;
        try {
          id = (
            await prisma.importacao.create({
              data: {
                mes: dataMes(mes),
                simulacao: simular,
                situacao: erro ? 'erro' : 'concluida',
                arquivos: registroArquivos,
                numeros: resultado?.numeros ?? undefined,
                gravado: resultado?.gravado ?? undefined,
                relatorio: resultado?.relatorio.join('\n') ?? null,
                erro,
                duracao_ms: Date.now() - inicio,
                usuario_id: usuarioId,
              },
              select: { id: true },
            })
          ).id;
        } catch (e) {
          log.error(e, 'não gravou o histórico da importação');
        }
        // Guarda os relatórios ENVIADOS em disco (app.arquivo), também os da simulação e os de importação com
        // erro, para poder baixar depois. Só os da importação GRAVADA com sucesso entram em importacao_arquivo
        // (completam a próxima feita só com o outro relatório).
        if (id) {
          try {
            const origem = simular ? 'importacao_simulacao' : 'importacao_producao';
            const guardados = await guardarArquivos(arquivos.map((a) => ({ nome: a.nome, bytes: a.bytes, origem, usuarioId, importacaoId: id })));
            if (!simular && !erro) {
              await prisma.importacao_arquivo.createMany({
                data: guardados.map((g, i) => ({
                  importacao_id: id!,
                  mes: dataMes(mes),
                  sistema: analise[i]!.sistema!,
                  nome: g.nome,
                  arquivo_id: g.id,
                  linhas: analise[i]!.linhas,
                })),
              });
            }
          } catch (e) {
            log.error(e, 'não guardou os arquivos da importação');
          }
        }
        ultimos.set(usuarioId, { id, mes, simular, arquivos: registroArquivos, segundos: Math.round((Date.now() - inicio) / 1000), resultado, erro });
        if (erro) break; // um mês com erro para a fila; os anteriores ficam gravados
      }
      if (gravouAlgum) {
        try {
          emAndamento.progresso = { etapa: 'Ligando as comissões dos extratos às apólices novas' };
          await religarComissoes(inicioGeral);
        } catch (e) {
          log.error(e, 'não religou as comissões dos extratos');
        }
      }
    } finally {
      atual = null;
    }
  })();

  return { andamento: true, mes: meses[0], meses, simular };
}

/** A importação em andamento (de qualquer usuário) ou o último resultado deste usuário. */
export function andamento(usuarioId: string) {
  if (atual)
    return {
      andamento: true,
      mes: atual.mes,
      simular: atual.simular,
      segundos: Math.round((Date.now() - atual.inicio) / 1000),
      meu: atual.usuarioId === usuarioId,
      arquivos: atual.arquivos,
      progresso: atual.progresso,
    };
  return { andamento: false, ultimo: ultimos.get(usuarioId) ?? null };
}

export async function historico() {
  const linhas = await prisma.importacao.findMany({
    // Sem as simulações (usuário, 16/11/2026: a tela não simula mais; as antigas ficam no banco, só não aparecem).
    where: { simulacao: false },
    orderBy: { criado_em: 'desc' },
    take: 1000,
    select: {
      id: true,
      mes: true,
      simulacao: true,
      situacao: true,
      arquivos: true,
      numeros: true,
      gravado: true,
      erro: true,
      duracao_ms: true,
      criado_em: true,
      usuario: { select: { name: true } },
    },
  });
  return {
    importacoes: linhas.map((l) => ({ ...l, mes: l.mes.toISOString().slice(0, 7), usuario: l.usuario.name })),
  };
}

/** Uma importação do histórico, com o relatório e os arquivos enviados (baixar por /api/arquivos/:id/download). */
export async function importacaoPorId(idTexto: string) {
  const id = idPositivo(idTexto);
  const l = id
    ? await prisma.importacao.findUnique({
        where: { id },
        include: {
          usuario: { select: { name: true } },
          arquivos_enviados: { orderBy: { id: 'asc' }, select: { id: true, nome: true, tamanho: true } },
        },
      })
    : null;
  if (!l) throw new ErroNegocio('Importação não encontrada.', 404);
  return { ...l, mes: l.mes.toISOString().slice(0, 7), usuario: l.usuario.name };
}
