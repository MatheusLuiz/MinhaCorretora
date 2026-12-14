import type { Prisma } from '../../generated/prisma/client';
import { comUsuario, type ContextoAuditoria } from '../../util/auditoria';
import { prisma } from '../../config/prisma';
import { segredosFaltando } from './http';
import { hdi } from './hdi';
import { bradesco, porto, tokio } from './pendentes';
import { sancor } from './sancor';
import { suhai } from './suhai';
import { ErroCotador, type Cotador, type DadosCotacao, type DadosPessoa, type IntegracaoCotador, type ResultadoCotacao } from './tipos';

/** Cotadores conhecidos, pelo código da integração (integracao.integracao.codigo). */
export const COTADORES: Record<string, Cotador> = Object.fromEntries([hdi, suhai, sancor, porto, bradesco, tokio].map((c) => [c.codigo, c]));

const CAMPOS_INTEG = {
  id: true,
  codigo: true,
  nome: true,
  base_url: true,
  timeout_ms: true,
  variavel_ambiente: true,
  configuracao: true,
  ativo: true,
} as const;

type LinhaInteg = Prisma.integracaoGetPayload<{ select: typeof CAMPOS_INTEG }>;

const paraCtxInteg = (i: LinhaInteg): IntegracaoCotador => ({
  ...i,
  configuracao: i.configuracao && typeof i.configuracao === 'object' && !Array.isArray(i.configuracao) ? (i.configuracao as Record<string, unknown>) : {},
});

export interface SituacaoIntegracao {
  integracaoId: number;
  nome: string;
  /** pronta para calcular: ligada, com URL, segredos e cotador implementado */
  pronta: boolean;
  /** por que não está pronta (desligada, sem URL, faltam segredos, aguardando API) */
  motivo: string | null;
}

/** Situação da integração de uma seguradora (para a tela mostrar o botão / o motivo). */
export function situacaoIntegracao(i: LinhaInteg | null, ramo: string): SituacaoIntegracao | null {
  if (!i) return null;
  const cot = COTADORES[i.codigo];
  const base = { integracaoId: i.id, nome: i.nome };
  if (!cot) return { ...base, pronta: false, motivo: 'Integração sem cotador no sistema.' };
  if (!cot.ramos.includes(ramo.toLowerCase())) return { ...base, pronta: false, motivo: `Cálculo pela API ainda não feito para ${ramo}.` };
  if (cot.pendente) return { ...base, pronta: false, motivo: cot.pendente };
  if (!i.ativo) return { ...base, pronta: false, motivo: 'Integração desligada (Configurações › Integrações).' };
  if (!i.base_url) return { ...base, pronta: false, motivo: 'Sem URL base (Configurações › Integrações).' };
  const faltam = segredosFaltando({ integ: paraCtxInteg(i), usuarioId: null }, cot.segredos);
  if (faltam.length) return { ...base, pronta: false, motivo: `Faltam no .env do servidor: ${faltam.join(', ')}.` };
  return { ...base, pronta: true, motivo: null };
}

export async function situacoesPorSeguradora(seguradoraIds: number[], ramo: string) {
  const segs = await prisma.seguradora.findMany({ where: { id: { in: seguradoraIds } }, select: { id: true, integracao: { select: CAMPOS_INTEG } } });
  return new Map(segs.map((s) => [s.id, situacaoIntegracao(s.integracao, ramo)]));
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const umAnoDepois = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
};
const sexo = (s: string | null | undefined): 'M' | 'F' | null => (s === 'M' || s === 'F' ? s : null);

/** Monta os dados que os cotadores usam a partir da cotação gravada. */
export async function dadosDaCotacao(cotacaoId: number): Promise<{
  dados: Omit<DadosCotacao, 'comissao' | 'importanciaSegurada'>;
  comissoes: Map<number, number | null>;
  importancias: Map<number, number | null>;
  seguradoraAtual: number | null;
  status: string;
}> {
  const c = await prisma.cotacao.findUnique({
    where: { id: cotacaoId },
    include: {
      ramo: { select: { nome: true } },
      tipo_seguro: { select: { nome: true } },
      auto: { include: { condutores: { orderBy: { ordem: 'asc' } } } },
      seguradoras: { select: { seguradora_id: true, comissao_percentual: true, importancia_segurada: true } },
      apolice_renovada: { select: { numero: true, seguradora_id: true, fim_vigencia: true, seguradora: { select: { nome: true } } } },
      pessoa: {
        include: {
          pessoa_email: { orderBy: [{ principal: 'desc' }, { id: 'asc' }], take: 1 },
          pessoa_telefone: { orderBy: [{ principal: 'desc' }, { id: 'asc' }] },
          pessoa_endereco: {
            where: { principal: true },
            take: 1,
            include: { logradouro: { include: { municipio: { include: { estado: true } } } } },
          },
        },
      },
    },
  });
  if (!c) throw new ErroCotador('Cotação não encontrada.');
  const p = c.pessoa;
  const end = p.pessoa_endereco[0];
  const celular = p.pessoa_telefone.find((t) => t.tipo === 'celular')?.numero ?? null;
  const fixo = p.pessoa_telefone.find((t) => t.tipo !== 'celular')?.numero ?? null;
  const segurado: DadosPessoa = {
    nome: p.nome,
    documento: p.cpf_cnpj.replace(/\D/g, ''),
    tipo: p.tipo_pessoa === 'PJ' ? 'PJ' : 'PF',
    nascimento: iso(p.data_nascimento),
    sexo: sexo(p.sexo),
    estadoCivil: p.estado_civil,
    email: p.pessoa_email[0]?.email ?? null,
    celular,
    telefone: fixo,
    endereco: end
      ? {
          cep: end.cep ?? end.logradouro.cep,
          logradouro: `${end.logradouro.tipo} ${end.logradouro.nome}`.trim(),
          numero: end.numero,
          complemento: end.complemento,
          bairro: end.logradouro.bairro,
          cidade: end.logradouro.municipio.nome,
          uf: end.logradouro.municipio.estado.sigla,
        }
      : null,
  };
  const a = c.auto;
  const ar = c.apolice_renovada;
  const hoje = new Date().toISOString().slice(0, 10);
  // Renovação: a nova vigência começa no fim da atual (se ainda não passou); senão, hoje.
  const inicio = ar && iso(ar.fim_vigencia)! > hoje ? iso(ar.fim_vigencia)! : hoje;
  return {
    status: c.status,
    seguradoraAtual: ar?.seguradora_id ?? null,
    comissoes: new Map(c.seguradoras.map((s) => [s.seguradora_id, s.comissao_percentual === null ? null : Number(s.comissao_percentual)])),
    importancias: new Map(c.seguradoras.map((s) => [s.seguradora_id, s.importancia_segurada === null ? null : Number(s.importancia_segurada)])),
    dados: {
      cotacaoId,
      ramo: c.ramo.nome,
      tipoSeguro: c.tipo_seguro.nome,
      renovacao: ar ? { mesmaSeguradora: false, seguradora: ar.seguradora.nome, numero: ar.numero ?? '', fimVigencia: iso(ar.fim_vigencia)! } : null,
      inicioVigencia: inicio,
      fimVigencia: umAnoDepois(inicio),
      segurado,
      auto: a
        ? {
            placa: a.placa,
            chassi: a.chassi,
            fipeTipo: (['carros', 'motos', 'caminhoes'].includes(a.fipe_tipo) ? a.fipe_tipo : 'carros') as 'carros' | 'motos' | 'caminhoes',
            fipeCodigo: a.fipe_codigo,
            fipeValor: a.fipe_valor === null ? null : Number(a.fipe_valor),
            marca: a.marca,
            modelo: a.modelo,
            anoFabricacao: a.ano_fabricacao,
            anoModelo: a.ano_modelo,
            combustivel: a.combustivel,
            zeroKm: a.zero_km,
            blindado: a.blindado,
            kitGas: a.kit_gas,
            cepPernoite: a.cep_pernoite,
            uso: a.uso,
            condutor: a.condutor_e_segurado
              ? segurado.tipo === 'PF'
                ? { nome: segurado.nome, cpf: segurado.documento, nascimento: segurado.nascimento, sexo: segurado.sexo, estadoCivil: segurado.estadoCivil }
                : null
              : a.condutor_nome
                ? {
                    nome: a.condutor_nome,
                    cpf: a.condutor_cpf,
                    nascimento: iso(a.condutor_nascimento),
                    sexo: sexo(a.condutor_sexo),
                    estadoCivil: a.condutor_estado_civil,
                  }
                : null,
            garagemCasa: a.garagem_casa,
            garagemTrabalho: a.garagem_trabalho,
            jovemCondutor: a.jovem_condutor,
            condutoresAdicionais: a.condutores.map((x) => ({
              nome: x.nome,
              cpf: x.cpf,
              nascimento: iso(x.nascimento),
              sexo: sexo(x.sexo),
              estadoCivil: x.estado_civil,
              relacao: x.relacao,
            })),
          }
        : null,
    },
  };
}

export interface ResultadoSeguradora extends ResultadoCotacao {
  seguradoraId: number;
  seguradora: string;
}

/**
 * Calcula a cotação nas seguradoras pedidas (ou em todas as prontas) e grava o resultado:
 *  - integracao.cotacao_calculo: sempre (ofertas, protocolo, erro);
 *  - app.cotacao_seguradora (auditada): prêmio total/líquido e franquia da oferta escolhida,
 *    situação Cotada/Recusada e o nome da oferta na observação. Em erro técnico, não mexe.
 * As seguradoras são chamadas em paralelo (cada uma tem seu tempo limite).
 */
export async function calcularCotacao(cotacaoId: number, seguradoraIds: number[] | null, auditoria: ContextoAuditoria): Promise<ResultadoSeguradora[]> {
  const { dados, comissoes, importancias, seguradoraAtual } = await dadosDaCotacao(cotacaoId);
  const ids = seguradoraIds ?? [...comissoes.keys()];
  const segs = await prisma.seguradora.findMany({
    where: { id: { in: ids.filter((x) => comissoes.has(x)) } },
    select: { id: true, nome: true, integracao: { select: CAMPOS_INTEG } },
    orderBy: { nome: 'asc' },
  });
  const usuarioId = auditoria.usuarioId;

  const resultados = await Promise.all(
    segs.map(async (s): Promise<ResultadoSeguradora | null> => {
      const sit = situacaoIntegracao(s.integracao, dados.ramo);
      // Sem integração nenhuma: só entra se foi pedida explicitamente
      if (!sit)
        return seguradoraIds
          ? { seguradoraId: s.id, seguradora: s.nome, situacao: 'erro', protocolo: null, mensagem: 'Seguradora sem integração.', ofertas: [], escolhida: null }
          : null;
      if (!sit.pronta)
        return seguradoraIds
          ? { seguradoraId: s.id, seguradora: s.nome, situacao: 'erro', protocolo: null, mensagem: sit.motivo, ofertas: [], escolhida: null }
          : null;
      const integ = paraCtxInteg(s.integracao!);
      const cot = COTADORES[integ.codigo];
      const inicio = Date.now();
      let r: ResultadoCotacao;
      try {
        r = await cot.cotar(
          { integ, usuarioId },
          {
            ...dados,
            renovacao: dados.renovacao && { ...dados.renovacao, mesmaSeguradora: seguradoraAtual === s.id },
            comissao: comissoes.get(s.id) ?? null,
            importanciaSegurada: importancias.get(s.id) ?? null,
          },
        );
      } catch (e) {
        const msg = e instanceof ErroCotador ? e.message : `Falha inesperada: ${e instanceof Error ? e.message : String(e)}`;
        r = { situacao: e instanceof ErroCotador ? e.situacao : 'erro', protocolo: null, mensagem: msg, ofertas: [], escolhida: null };
      }
      await prisma.cotacao_calculo
        .create({
          data: {
            cotacao_id: cotacaoId,
            seguradora_id: s.id,
            integracao_id: integ.id,
            usuario_id: usuarioId,
            situacao: r.situacao,
            protocolo: r.protocolo,
            mensagem: r.mensagem?.slice(0, 2000) ?? null,
            ofertas: r.ofertas as unknown as Prisma.InputJsonValue,
            oferta_escolhida: r.escolhida,
            duracao_ms: Date.now() - inicio,
          },
        })
        .catch(() => {});
      return { seguradoraId: s.id, seguradora: s.nome, ...r };
    }),
  );
  const feitos = resultados.filter((x): x is ResultadoSeguradora => x !== null);

  // Grava os valores (só cotada/recusada; erro técnico não apaga o que o usuário digitou).
  await comUsuario(auditoria, async (tx) => {
    for (const r of feitos) {
      if (r.situacao === 'erro') continue;
      const o = r.ofertas.find((x) => x.codigo === r.escolhida);
      const where = { cotacao_id_seguradora_id: { cotacao_id: cotacaoId, seguradora_id: r.seguradoraId } };
      if (r.situacao === 'cotada' && o) {
        await tx.cotacao_seguradora.update({
          where,
          data: {
            premio: o.premioTotal,
            premio_liquido: o.premioLiquido,
            ...(dados.auto ? { franquia: o.franquia } : {}),
            status: 'Cotada',
            observacao: `${o.nome} (API${r.protocolo ? ` nº ${r.protocolo}` : ''})`.slice(0, 2000),
          },
        });
      } else if (r.situacao === 'recusada') {
        await tx.cotacao_seguradora.update({
          where,
          data: { status: 'Recusada', observacao: (r.mensagem ?? 'Recusada pela seguradora (API)').slice(0, 2000) },
        });
      }
    }
  });
  return feitos;
}

/** Último cálculo de cada seguradora da cotação (para a tela). */
export async function ultimosCalculos(cotacaoId: number) {
  const linhas = await prisma.cotacao_calculo.findMany({
    where: { cotacao_id: cotacaoId },
    orderBy: { data_hora: 'desc' },
    select: { seguradora_id: true, situacao: true, mensagem: true, protocolo: true, ofertas: true, oferta_escolhida: true, data_hora: true },
    take: 200,
  });
  const m = new Map<number, (typeof linhas)[number]>();
  for (const l of linhas) if (!m.has(l.seguradora_id)) m.set(l.seguradora_id, l);
  return m;
}

/** Testa a integração (credenciais/URL) sem cotar. */
export async function testarIntegracao(integracaoId: number, usuarioId: string | null): Promise<{ ok: boolean; mensagem: string }> {
  const i = await prisma.integracao.findUnique({ where: { id: integracaoId }, select: CAMPOS_INTEG });
  if (!i) return { ok: false, mensagem: 'Integração não encontrada.' };
  const cot = COTADORES[i.codigo];
  if (!cot?.testar) return { ok: false, mensagem: cot?.pendente ?? 'Esta integração não tem teste de conexão.' };
  const ctx = { integ: paraCtxInteg(i), usuarioId };
  const faltam = segredosFaltando(ctx, cot.segredos);
  if (faltam.length) return { ok: false, mensagem: `Faltam no .env do servidor: ${faltam.join(', ')}.` };
  try {
    return { ok: true, mensagem: await cot.testar(ctx) };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}
