import type { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../config/prisma';
import { ErroCotador, type ContextoCotador } from './tipos';

/**
 * HTTP das APIs de seguradora: tempo limite da integração, registro em integracao.integracao_log
 * (sem segredos e sem dados pessoais) e leitura de segredos do .env pelo prefixo.
 */

/** Segredo do .env: prefixo da integração + nome (ex.: HDI + CLIENT_ID → HDI_CLIENT_ID). */
export function segredo(ctx: ContextoCotador, nome: string): string | undefined {
  const prefixo = ctx.integ.variavel_ambiente;
  const v = prefixo ? process.env[`${prefixo}_${nome}`] : undefined;
  return v && v.trim() ? v.trim() : undefined;
}

/** Segredos que faltam no .env (nomes completos, para a mensagem). */
export function segredosFaltando(ctx: ContextoCotador, nomes: string[]): string[] {
  const prefixo = ctx.integ.variavel_ambiente ?? '?';
  return nomes.filter((n) => !segredo(ctx, n)).map((n) => `${prefixo}_${n}`);
}

export function exigirSegredo(ctx: ContextoCotador, nome: string): string {
  const v = segredo(ctx, nome);
  if (!v) throw new ErroCotador(`Falta ${ctx.integ.variavel_ambiente ?? '?'}_${nome} no .env do servidor (credencial da ${ctx.integ.nome}).`);
  return v;
}

/** Parâmetro sem segredo: integracao.configuracao sobrepõe o padrão do código. */
export function parametro<T>(ctx: ContextoCotador, nome: string, padrao: T): T {
  const v = ctx.integ.configuracao?.[nome];
  return v === undefined || v === null ? padrao : (v as T);
}

export function urlBase(ctx: ContextoCotador): string {
  const base = (ctx.integ.base_url ?? '').trim().replace(/\/+$/, '');
  if (!base) throw new ErroCotador(`A ${ctx.integ.nome} está sem URL base (Configurações › Integrações).`);
  return base;
}

export interface Resposta {
  status: number;
  texto: string;
  json: unknown;
}

/**
 * Requisição com tempo limite; registra no log. Lança ErroCotador em falha de rede/tempo.
 * `logExtra` vai para o log: NUNCA passar token, senha, CPF completo.
 */
export async function requisitar(
  ctx: ContextoCotador,
  opcoes: { metodo: 'GET' | 'POST' | 'PUT'; url: string; headers?: Record<string, string>; corpo?: string; logExtra?: Record<string, unknown> },
): Promise<Resposta> {
  const inicio = Date.now();
  let status: number | null = null;
  let erro: string | null = null;
  let texto = '';
  try {
    const r = await fetch(opcoes.url, {
      method: opcoes.metodo,
      headers: { 'user-agent': 'Seguros/1.0', ...opcoes.headers },
      body: opcoes.corpo,
      signal: AbortSignal.timeout(ctx.integ.timeout_ms),
    });
    status = r.status;
    texto = await r.text();
    if (!r.ok) erro = `HTTP ${r.status}`;
  } catch (e) {
    erro = e instanceof Error ? (e.name === 'TimeoutError' ? `tempo limite (${ctx.integ.timeout_ms} ms)` : e.message) : String(e);
  }
  const duracaoMs = Date.now() - inicio;
  // URL sem query string (a HDI manda a chave em ?key=)
  const caminho = opcoes.url.replace(/\?.*$/, '');
  await prisma.integracao_log
    .create({
      data: {
        integracao_id: ctx.integ.id,
        usuario_id: ctx.usuarioId,
        requisicao: { metodo: opcoes.metodo, url: caminho, ...opcoes.logExtra } as Prisma.InputJsonValue,
        status_http: status,
        sucesso: erro === null,
        duracao_ms: duracaoMs,
        erro: erro && texto ? `${erro}: ${texto.slice(0, 500)}` : erro,
      },
    })
    .catch(() => {});

  if (status === null) throw new ErroCotador(`A ${ctx.integ.nome} não respondeu (${erro}).`);
  let json: unknown = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    /* XML ou texto */
  }
  return { status, texto, json };
}

/** Número de texto da seguradora: "1,670.18" (en) / "1.670,18" (pt) / 1670.18 → 1670.18 */
export function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v)
    .trim()
    .replace(/[^\d.,-]/g, '');
  if (!s) return null;
  const ultVirg = s.lastIndexOf(',');
  const ultPonto = s.lastIndexOf('.');
  if (ultVirg > ultPonto) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}
