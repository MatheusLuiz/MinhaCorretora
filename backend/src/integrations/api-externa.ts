import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';

/**
 * Chamadas às APIs externas cadastradas em integracao.integracao.
 *
 * - Ordem: prioridade (1 = principal; as seguintes são reserva).
 * - Chave: o banco guarda só o NOME da variável de ambiente
 *   (variavel_ambiente, ex. BRASILAPI_TOKEN). Se ela estiver preenchida no
 *   .env, vai como "Authorization: Bearer <valor>"; vazia = API aberta, sem
 *   chave. A chave nunca é gravada em log nem devolvida para a tela.
 *   (Mudou o .env? Reinicie o backend: as variáveis são lidas ao subir.)
 * - Toda chamada vai para integracao.integracao_log (sem dados sensíveis).
 */

export type TipoIntegracao = 'CEP' | 'CPF' | 'CNPJ' | 'IBGE' | 'SEGURADORA' | 'VEICULO' | 'FIPE';

export interface Integracao {
  id: number;
  codigo: string;
  tipo: string;
  base_url: string | null;
  timeout_ms: number;
  variavel_ambiente: string | null;
}

const CAMPOS = { id: true, codigo: true, tipo: true, base_url: true, timeout_ms: true, variavel_ambiente: true } as const;

export async function integracoesAtivas(tipo: TipoIntegracao): Promise<Integracao[]> {
  return prisma.integracao.findMany({
    where: { tipo, ativo: true, base_url: { not: null } },
    orderBy: { prioridade: 'asc' },
    select: CAMPOS,
  });
}

export async function integracaoPorId(id: number): Promise<Integracao | null> {
  return prisma.integracao.findUnique({ where: { id }, select: CAMPOS });
}

/** URL de consulta conforme a API (cada uma tem seu formato). */
export function urlConsulta(integ: Integracao, valor: string): string {
  const base = (integ.base_url ?? '').replace(/\/+$/, '');
  if (integ.codigo.includes('viacep')) return `${base}/${valor}/json/`;
  if (integ.tipo === 'IBGE') return `${base}/municipios/${valor}`;
  return `${base}/${encodeURIComponent(valor)}`;
}

/** A variável de ambiente da chave está preenchida? (não revela o valor) */
export function chaveConfigurada(integ: Integracao): boolean {
  return !!(integ.variavel_ambiente && process.env[integ.variavel_ambiente]);
}

/** CPF/CNPJ para log: 529.***.***-25 (o log de integrações não guarda documento completo). */
export function mascarar(documento: string): string {
  return documento.length <= 5 ? '***' : `${documento.slice(0, 3)}***${documento.slice(-2)}`;
}

export interface RespostaIntegracao {
  /** null = nem chegou a responder (rede, tempo limite) */
  status: number | null;
  corpo: unknown;
  erro: string | null;
  duracaoMs: number;
  chaveEnviada: boolean;
}

/** GET com tempo limite da integração; registra em integracao_log. Nunca lança. */
export async function chamarIntegracao(
  integ: Integracao,
  url: string,
  requisicaoParaLog: Record<string, unknown>,
  usuarioId?: string | null,
): Promise<RespostaIntegracao> {
  const inicio = Date.now();
  // Identificação do sistema nas APIs externas (definida pelo usuário em 06/11/2026).
  const headers: Record<string, string> = { accept: 'application/json', 'user-agent': 'Seguros/1.0' };
  const chave = integ.variavel_ambiente ? process.env[integ.variavel_ambiente] : undefined;
  if (chave) headers.authorization = `Bearer ${chave}`;

  let status: number | null = null;
  let erro: string | null = null;
  let corpo: unknown = null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(integ.timeout_ms), headers });
    status = r.status;
    const texto = await r.text();
    try {
      corpo = texto ? JSON.parse(texto) : null;
    } catch {
      corpo = texto.slice(0, 500);
    }
    // 400/404 são respostas válidas (documento inválido / não encontrado); o resto é falha.
    if (!r.ok && ![400, 404].includes(r.status)) erro = `HTTP ${r.status}`;
  } catch (e) {
    erro = e instanceof Error ? (e.name === 'TimeoutError' ? `tempo limite (${integ.timeout_ms} ms)` : e.message) : String(e);
  }
  const duracaoMs = Date.now() - inicio;

  await prisma.integracao_log
    .create({
      data: {
        integracao_id: integ.id,
        usuario_id: usuarioId ?? null,
        requisicao: requisicaoParaLog as Prisma.InputJsonValue,
        status_http: status,
        sucesso: erro === null && status !== null && status < 400,
        duracao_ms: duracaoMs,
        erro,
      },
    })
    .catch(() => {}); // log não pode derrubar a consulta

  return { status, corpo, erro, duracaoMs, chaveEnviada: !!chave };
}
