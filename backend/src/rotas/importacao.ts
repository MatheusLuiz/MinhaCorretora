/**
 * Importação de dados pela tela (usuário, 11/11/2026): Configurações › Importação › Importar dados.
 *
 *   POST /api/importacao/analisar  { arquivos: [{ nome, conteudo (base64) }] }
 *        → reconhece o MODELO de cada arquivo (app.importacao_modelo: coluna do cabeçalho), confere as
 *          colunas obrigatórias, conta as linhas e diz os meses (coluna da data). Não grava nada.
 *   POST /api/importacao           { mes: "AAAA-MM", simular, arquivos }
 *        → começa a simulação/importação em SEGUNDO PLANO (pode levar minutos; o proxy do Next corta
 *          requisições longas) e responde na hora. Uma por vez.
 *   GET  /api/importacao/andamento → { andamento, mes, simular, inicio } ou o último resultado desta sessão
 *   GET  /api/importacao           → histórico (últimas 50)
 *   GET  /api/importacao/:id       → uma do histórico, com o relatório
 *
 * A lógica é a mesma do script (src/lib/importacao-producao.ts). O cadastro de clientes do Quiver e a
 * planilha de funcionários continuam vindo das pastas (RELATORIOS_DIR).
 */
import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma";
import { contextoDaRequisicao, exigirPermissao } from "../lib/permissao";
import { comUsuario } from "../lib/auditoria";
import { comCabecalho, dataBr, lerCsv } from "../lib/planilhas";
import { importarExtratos, temLeitor } from "../lib/importacao-comissao";
import { fontesFixas, importarProducao, type ProgressoImportacao, type ResultadoImportacao } from "../lib/importacao-producao";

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

/** Corpo: até ~40 MB (arquivos em base64). */
const LIMITE = 40 * 1024 * 1024;

/** `maximo`: 10 na produção; 100 nos extratos de comissão (a Porto manda um arquivo por dia de pagamento e SUSEP). */
function decodificar(arquivos: unknown, maximo = 10): { nome: string; bytes: Buffer }[] {
  if (!Array.isArray(arquivos) || !arquivos.length) throw Object.assign(new Error("Envie pelo menos um arquivo."), { statusCode: 400 });
  if (arquivos.length > maximo) throw Object.assign(new Error(`No máximo ${maximo} arquivos por vez.`), { statusCode: 400 });
  return (arquivos as ArquivoEnviado[]).map((a) => {
    if (!a || typeof a.nome !== "string" || typeof a.conteudo !== "string") throw Object.assign(new Error("Arquivo inválido."), { statusCode: 400 });
    return { nome: a.nome.slice(0, 200), bytes: Buffer.from(a.conteudo, "base64") };
  });
}

/** Modelos que a importação da produção usa: tipo produção, do Quiver ou do Teleport. */
const MODELO_PRODUCAO = { tipo: "producao", sistema: { in: ["quiver", "teleport"] } };

/** Reconhece o modelo de cada arquivo e o que ele traz. */
async function analisar(arquivos: { nome: string; bytes: Buffer }[], modeloId?: number): Promise<Analise[]> {
  // Modelo escolhido na tela (usuário, 16/11/2026: "eu tenho que escolher qual modelo estou usando"):
  // o arquivo tem de ser DESSE modelo. Sem modelo (chamada antiga), reconhece entre os ativos.
  // Só modelos de PRODUÇÃO (Quiver/Teleport): os de comissão das seguradoras têm importação própria (24/11/2026).
  const modelos = (await prisma.importacao_modelo.findMany({ where: { ativo: true, ...MODELO_PRODUCAO, ...(modeloId ? { id: modeloId } : {}) }, orderBy: { id: "asc" } })).map(
    (m) => ({ ...m, coluna_chave: m.coluna_chave ?? "", coluna_data: m.coluna_data ?? "" }),
  );
  if (modeloId && !modelos.length) throw Object.assign(new Error("Modelo de importação não encontrado ou desativado."), { statusCode: 400 });
  return arquivos.map((a) => {
    const base: Analise = { nome: a.nome, tamanho: a.bytes.length, modeloId: null, modelo: null, sistema: null, linhas: 0, meses: [], faltam: [], erro: null };
    if (!/\.csv$/i.test(a.nome)) return { ...base, erro: "Envie o relatório em CSV." };
    let matriz: string[][];
    try {
      matriz = lerCsv(a.bytes);
    } catch {
      return { ...base, erro: "Não foi possível ler o arquivo." };
    }
    const cabecalhos = matriz.slice(0, 50).map((l) => l.map((c) => c.trim()));
    const modelo = modelos.find((m) => cabecalhos.some((l) => l.includes(m.coluna_chave)));
    if (!modelo)
      return {
        ...base,
        erro: modeloId
          ? `Este arquivo não é do modelo "${modelos[0]!.nome}" (não tem a coluna "${modelos[0]!.coluna_chave}"). Confira o sistema e o modelo escolhidos.`
          : "Nenhum modelo de importação reconhece este arquivo (veja Modelos de importação).",
      };
    const cab = cabecalhos.find((l) => l.includes(modelo.coluna_chave))!;
    const obrig = (modelo.colunas_obrigatorias ?? "").split(/\r?\n/).map((c) => c.trim()).filter(Boolean);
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

/** Importação em andamento (uma por vez) e o último resultado de cada usuário. */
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
  { id: number | null; mes: string; simular: boolean; arquivos: ArquivoRegistro[]; segundos: number; resultado: ResultadoImportacao | null; erro: string | null }
>();

const SISTEMAS = ["quiver", "teleport"] as const;
type Sistema = (typeof SISTEMAS)[number];
const dataMes = (mes: string) => new Date(`${mes}-01T00:00:00Z`);

/**
 * Arquivos guardados do mês (importação gravada mais recente de cada sistema), para completar uma
 * importação feita só com o outro relatório (usuário, 16/11/2026: "quero poder fazer separadamente").
 * Com `conteudo`, traz os bytes; sem, só o resumo para a tela.
 */
async function guardadosDoMes(mes: string, conteudo = false) {
  const r: Partial<Record<Sistema, { nome: string; linhas: number; tamanho: number; criado_em: Date; usuario: string; bytes: Buffer[] }>> = {};
  for (const sistema of SISTEMAS) {
    const ultimo = await prisma.importacao_arquivo.findFirst({ where: { mes: dataMes(mes), sistema }, orderBy: { criado_em: "desc" }, select: { importacao_id: true } });
    if (!ultimo) continue;
    // todos os arquivos desse sistema naquela importação (o Teleport pode vir em mais de um CSV)
    const linhas = await prisma.importacao_arquivo.findMany({
      where: { importacao_id: ultimo.importacao_id, sistema },
      orderBy: { id: "asc" },
      select: { nome: true, linhas: true, criado_em: true, conteudo: conteudo, importacao: { select: { usuario: { select: { name: true } } } } },
    });
    r[sistema] = {
      nome: linhas.map((l) => l.nome).join(", "),
      linhas: linhas.reduce((s, l) => s + l.linhas, 0),
      tamanho: 0,
      criado_em: linhas[0]!.criado_em,
      usuario: linhas[0]!.importacao.usuario.name,
      bytes: conteudo ? linhas.map((l) => Buffer.from((l as unknown as { conteudo: Uint8Array }).conteudo)) : [],
    };
  }
  return r;
}

/** Id do modelo escolhido na tela (obrigatório na importação). */
function lerModeloId(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export async function rotasImportacao(app: FastifyInstance) {
  // ── Sistemas de importação (Configurações › Importação › Modelos de importação; 16/11/2026) ──
  // Lista os sistemas (Quiver, Teleport) com quantos modelos cada um tem. Só se editam nome e descrição:
  // o código é o que o importador conhece.
  app.get("/api/importacao/sistemas", { preHandler: exigirPermissao("importacao_modelo", "visualizar") }, async () => {
    const sistemas = await prisma.importacao_sistema.findMany({
      // Quiver e Teleport primeiro; depois as seguradoras em ordem alfabética (24/11/2026).
      orderBy: [{ seguradora_id: { sort: "asc", nulls: "first" } }, { nome: "asc" }],
      select: { id: true, codigo: true, nome: true, descricao: true, ativo: true, seguradora_id: true, _count: { select: { modelos: true } } },
    });
    return { sistemas: sistemas.map(({ _count, ...s }) => ({ ...s, modelos: _count.modelos })) };
  });

  app.put("/api/importacao/sistemas/:id", { preHandler: exigirPermissao("importacao_modelo", "editar") }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const b = (request.body ?? {}) as { nome?: unknown; descricao?: unknown };
    const nome = typeof b.nome === "string" ? b.nome.trim() : "";
    const descricao = typeof b.descricao === "string" ? b.descricao.trim() : "";
    if (!Number.isInteger(id) || id <= 0) return reply.code(404).send({ mensagem: "Sistema não encontrado." });
    if (!nome) return reply.code(400).send({ mensagem: 'Preencha o "Nome".' });
    if (nome.length > 60) return reply.code(400).send({ mensagem: 'O "Nome" pode ter no máximo 60 caracteres.' });
    if (descricao.length > 2000) return reply.code(400).send({ mensagem: 'A "Descrição" pode ter no máximo 2000 caracteres.' });
    try {
      const s = await comUsuario(contextoDaRequisicao(request), (tx) =>
        tx.importacao_sistema.update({ where: { id }, data: { nome, descricao: descricao || null }, select: { id: true, codigo: true, nome: true, descricao: true } }),
      );
      return s;
    } catch (e) {
      const codigo = (e as { code?: string }).code;
      if (codigo === "P2025") return reply.code(404).send({ mensagem: "Sistema não encontrado." });
      if (codigo === "P2002") return reply.code(409).send({ mensagem: "Já existe um sistema com esse nome." });
      throw e;
    }
  });

  // Modelos ativos para a tela escolher: sistema → modelo (16/11/2026). Com os de COMISSÃO das seguradoras
  // (24/11/2026: "para o meu usuário não está aparecendo"): `tipo` e o nome do sistema vão junto.
  app.get("/api/importacao/modelos", { preHandler: exigirPermissao("importacao", "visualizar") }, async () => {
    const modelos = await prisma.importacao_modelo.findMany({
      where: { ativo: true, sistema_ref: { ativo: true }, OR: [MODELO_PRODUCAO, { tipo: "comissao" }] },
      orderBy: [{ sistema_ref: { nome: "asc" } }, { nome: "asc" }],
      select: { id: true, nome: true, sistema: true, tipo: true, descricao: true, instrucoes: true, coluna_chave: true, sistema_ref: { select: { nome: true } } },
    });
    return { modelos: modelos.map(({ sistema_ref, coluna_chave, ...m }) => ({ ...m, sistemaNome: sistema_ref.nome, configurado: !!coluna_chave })) };
  });

  // ── Relatórios de COMISSÃO das seguradoras (24/11/2026) ──
  // O arquivo fica guardado (aguardando) até o modelo da seguradora ser configurado e importado.
  app.post("/api/importacao/comissao", { preHandler: exigirPermissao("importacao", "incluir"), bodyLimit: LIMITE }, async (request, reply) => {
    const { arquivos, modeloId } = (request.body ?? {}) as { arquivos?: unknown; modeloId?: unknown };
    const id = lerModeloId(modeloId);
    const modelo = id
      ? await prisma.importacao_modelo.findFirst({
          where: { id, ativo: true, tipo: "comissao" },
          select: { id: true, sistema_ref: { select: { seguradora_id: true, seguradora: { select: { nome: true } } } } },
        })
      : null;
    const seguradoraId = modelo?.sistema_ref.seguradora_id;
    if (!modelo || !seguradoraId) return reply.code(400).send({ mensagem: "Escolha a seguradora e o modelo de comissão." });
    const lista = decodificar(arquivos, 100);
    if (lista.some((a) => !a.bytes.length)) return reply.code(400).send({ mensagem: "Arquivo vazio." });
    const usuarioId = request.sessao!.user.id;
    const criados = await prisma.comissao_arquivo.createManyAndReturn({
      data: lista.map((a) => ({ seguradora_id: seguradoraId, modelo_id: modelo.id, nome: a.nome, tamanho: a.bytes.length, conteudo: new Uint8Array(a.bytes), usuario_id: usuarioId })),
      select: { id: true },
    });
    // Seguradora com leitor pronto (ex.: Sancor, 24/11/2026): importa na hora; senão o arquivo fica aguardando.
    if (!temLeitor(modelo.sistema_ref.seguradora?.nome ?? "")) return { enviados: lista.length, importacao: null };
    try {
      return { enviados: lista.length, importacao: await importarExtratos(criados.map((c) => c.id)) };
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : String(e);
      await prisma.comissao_arquivo.updateMany({ where: { id: { in: criados.map((c) => c.id) } }, data: { observacao: `Não importado: ${mensagem}` } });
      return reply.code(400).send({ mensagem: `Arquivo guardado, mas não importado: ${mensagem}` });
    }
  });

  app.get("/api/importacao/comissao", { preHandler: exigirPermissao("importacao", "visualizar") }, async () => {
    const enviados = await prisma.comissao_arquivo.findMany({
      orderBy: { enviado_em: "desc" },
      take: 100,
      select: {
        id: true,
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
  });

  app.post("/api/importacao/analisar", { preHandler: exigirPermissao("importacao", "visualizar"), bodyLimit: LIMITE }, async (request) => {
    const { arquivos, modeloId } = (request.body ?? {}) as { arquivos?: unknown; modeloId?: unknown };
    const analise = await analisar(decodificar(arquivos), lerModeloId(modeloId));
    // para cada mês dos arquivos: o que já foi importado de cada sistema (a tela avisa com o que vai casar)
    const meses = [...new Set(analise.flatMap((a) => a.meses.map((m) => m.mes)))];
    const guardados: Record<string, Partial<Record<Sistema, { nome: string; linhas: number; criado_em: Date; usuario: string }>>> = {};
    for (const mes of meses) {
      const g = await guardadosDoMes(mes);
      guardados[mes] = Object.fromEntries(Object.entries(g).map(([s, v]) => [s, { nome: v.nome, linhas: v.linhas, criado_em: v.criado_em, usuario: v.usuario }]));
    }
    return { arquivos: analise, guardados };
  });

  app.post("/api/importacao", { preHandler: exigirPermissao("importacao", "incluir"), bodyLimit: LIMITE }, async (request, reply) => {
    const corpo = (request.body ?? {}) as { mes?: string; simular?: boolean; arquivos?: unknown; modeloId?: unknown };
    const usuarioId = request.sessao!.user.id;
    const mes = String(corpo.mes ?? "");
    const modeloId = lerModeloId(corpo.modeloId);
    if (!modeloId) return reply.code(400).send({ mensagem: "Escolha o sistema e o modelo do arquivo." });
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return reply.code(400).send({ mensagem: "Informe o mês (AAAA-MM)." });
    if (atual) return reply.code(409).send({ mensagem: `Já há uma importação em andamento (${atual.mes}). Aguarde terminar.` });

    const arquivos = decodificar(corpo.arquivos);
    const analise = await analisar(arquivos, modeloId);
    const ruim = analise.find((a) => a.erro || a.faltam.length);
    if (ruim) return reply.code(400).send({ mensagem: `${ruim.nome}: ${ruim.erro ?? `faltam as colunas ${ruim.faltam.join(", ")}`}` });
    const quiver = arquivos.filter((_, i) => analise[i]!.sistema === "quiver");
    const teleport = arquivos.filter((_, i) => analise[i]!.sistema === "teleport");
    // Quiver e Teleport juntos OU um de cada vez (usuário, 16/11/2026).
    if (quiver.length > 1) return reply.code(400).send({ mensagem: "Envie só um relatório do Quiver por vez (um mês)." });
    if (!analise.some((a) => a.meses.some((m) => m.mes === mes))) return reply.code(400).send({ mensagem: `Nenhum dos arquivos tem apólices de ${mes}.` });

    // A tela não simula mais (16/11/2026): só simula se pedirem explicitamente.
    const simular = corpo.simular === true;
    const registroArquivos: ArquivoRegistro[] = analise.map((a) => ({ nome: a.nome, modelo: a.modelo, sistema: a.sistema, linhas: a.linhas, tamanho: a.tamanho }));
    // O relatório que não veio: o último guardado do mês (importação gravada), se houver.
    const guardados = await guardadosDoMes(mes, true);
    const nomesModelo = new Map((await prisma.importacao_modelo.findMany({ where: { ativo: true, ...MODELO_PRODUCAO }, orderBy: { id: "asc" } })).map((m) => [m.sistema, m.nome]));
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
    const fonteQuiver: Buffer | null = quiver[0]?.bytes ?? reaproveitar("quiver")[0] ?? null;
    const fontesTeleport: Buffer[] = teleport.length ? teleport.map((t) => t.bytes) : reaproveitar("teleport");
    const emAndamento = { usuarioId, mes, simular, inicio: Date.now(), arquivos: registroArquivos, progresso: null as ProgressoImportacao | null };
    atual = emAndamento;
    ultimos.delete(usuarioId);

    // segundo plano: a resposta sai já; a tela acompanha em /andamento
    void (async () => {
      const inicio = Date.now();
      let resultado: ResultadoImportacao | null = null;
      let erro: string | null = null;
      try {
        resultado = await importarProducao({
          mes,
          simular,
          usuarioId,
          fontes: { quiver: fonteQuiver, teleport: fontesTeleport, ...fontesFixas() },
          aoProgredir: (p) => {
            emAndamento.progresso = p;
          },
        });
      } catch (e) {
        erro = e instanceof Error ? e.message : String(e);
        request.log.error(e, "importação falhou");
      }
      let id: number | null = null;
      try {
        id = (
          await prisma.importacao.create({
            data: {
              mes: new Date(`${mes}-01T00:00:00Z`),
              simulacao: simular,
              situacao: erro ? "erro" : "concluida",
              arquivos: registroArquivos,
              numeros: resultado?.numeros ?? undefined,
              gravado: resultado?.gravado ?? undefined,
              relatorio: resultado?.relatorio.join("\n") ?? null,
              erro,
              duracao_ms: Date.now() - inicio,
              usuario_id: usuarioId,
            },
            select: { id: true },
          })
        ).id;
      } catch (e) {
        request.log.error(e, "não gravou o histórico da importação");
      }
      // Importação gravada com sucesso: guarda os relatórios ENVIADOS (completam a próxima feita só com o outro).
      if (id && !simular && !erro) {
        try {
          await prisma.importacao_arquivo.createMany({
            data: arquivos.map((a, i) => ({
              importacao_id: id!,
              mes: dataMes(mes),
              sistema: analise[i]!.sistema!,
              nome: a.nome,
              conteudo: new Uint8Array(a.bytes),
              linhas: analise[i]!.linhas,
            })),
          });
        } catch (e) {
          request.log.error(e, "não guardou os arquivos da importação");
        }
      }
      ultimos.set(usuarioId, { id, mes, simular, arquivos: registroArquivos, segundos: Math.round((Date.now() - inicio) / 1000), resultado, erro });
      atual = null;
    })();

    return reply.code(202).send({ andamento: true, mes, simular });
  });

  app.get("/api/importacao/andamento", { preHandler: exigirPermissao("importacao", "visualizar") }, async (request) => {
    const usuarioId = request.sessao!.user.id;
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
    const u = ultimos.get(usuarioId);
    return { andamento: false, ultimo: u ?? null };
  });

  app.get("/api/importacao", { preHandler: exigirPermissao("importacao", "visualizar") }, async () => {
    const linhas = await prisma.importacao.findMany({
      // Sem as simulações (usuário, 16/11/2026: a tela não simula mais; as antigas ficam no banco, só não aparecem).
      where: { simulacao: false },
      orderBy: { criado_em: "desc" },
      take: 50,
      select: { id: true, mes: true, simulacao: true, situacao: true, arquivos: true, numeros: true, gravado: true, erro: true, duracao_ms: true, criado_em: true, usuario: { select: { name: true } } },
    });
    return {
      importacoes: linhas.map((l) => ({ ...l, mes: l.mes.toISOString().slice(0, 7), usuario: l.usuario.name })),
    };
  });

  app.get("/api/importacao/:id", { preHandler: exigirPermissao("importacao", "visualizar") }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(404).send({ mensagem: "Importação não encontrada." });
    const l = await prisma.importacao.findUnique({ where: { id }, include: { usuario: { select: { name: true } } } });
    if (!l) return reply.code(404).send({ mensagem: "Importação não encontrada." });
    return { ...l, mes: l.mes.toISOString().slice(0, 7), usuario: l.usuario.name };
  });
}
