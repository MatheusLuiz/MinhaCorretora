/**
 * Chamadas à API a partir do NAVEGADOR (componentes 'use client').
 * Vai para /api/* na mesma origem (o Next repassa ao backend) e leva o
 * cookie de sessão sozinho. Erros viram ErroApi com a mensagem do backend,
 * já em português, pronta para mostrar.
 */
export class ErroApi extends Error {
  constructor(
    public status: number,
    mensagem: string,
    public codigo?: string,
  ) {
    super(mensagem);
  }
}

/**
 * Sessão expirada ou encerrada (401): vai para o login e volta para esta tela depois de entrar
 * (01/12/2026). Uma vez só, mesmo com várias chamadas falhando ao mesmo tempo. O erro ainda é lançado
 * para quem chamou parar o que estava fazendo.
 */
let indoParaLogin = false;
function irParaLogin() {
  if (typeof window === 'undefined' || indoParaLogin || window.location.pathname.startsWith('/login')) return;
  indoParaLogin = true;
  const voltar = window.location.pathname + window.location.search;
  // Recarga completa de propósito (não router.push): descarta o estado em memória da sessão que acabou.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?voltar=${encodeURIComponent(voltar)}`);
}

export async function api<T = unknown>(caminho: string, opcoes: { metodo?: string; corpo?: unknown } = {}): Promise<T> {
  const { metodo = 'GET', corpo } = opcoes;
  let resposta: Response;
  try {
    resposta = await fetch(caminho, {
      method: metodo,
      headers: corpo === undefined ? undefined : { 'content-type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      cache: 'no-store',
    });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Verifique a rede e tente de novo.');
  }

  if (resposta.status === 204) return undefined as T;
  const texto = await resposta.text();
  let dados: unknown = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = null;
  }

  if (!resposta.ok) {
    const d = (dados ?? {}) as { mensagem?: string; message?: string; erro?: string };
    if (resposta.status === 401) irParaLogin();
    // Senha provisória (04/12/2026): o backend só libera o resto depois da troca.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa, como no 401
    if (resposta.status === 403 && d.erro === 'trocar_senha' && !window.location.pathname.startsWith('/trocar-senha')) window.location.assign('/trocar-senha');
    const padrao =
      resposta.status === 401
        ? 'Sua sessão expirou. Entre novamente.'
        : resposta.status === 403
          ? 'Seu perfil não tem permissão para esta ação.'
          : 'Não foi possível concluir. Tente novamente.';
    throw new ErroApi(resposta.status, d.mensagem ?? d.message ?? padrao, d.erro);
  }
  return dados as T;
}

/** Mensagem amigável de qualquer erro. */
export function mensagemDeErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'Não foi possível concluir. Tente novamente.';
}
